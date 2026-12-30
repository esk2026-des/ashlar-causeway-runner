import '@fontsource/saira-semi-condensed/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import './ui/style.css';
import * as THREE from 'three';
import { Renderer } from './render/renderer.js';
import { createMaterials } from './render/materials.js';
import { Environment, bakeReflections } from './render/environment.js';
import { Particles } from './render/particles.js';
import { Track } from './world/track.js';
import { Runner } from './actors/runner.js';
import { Guardian } from './actors/guardian.js';
import { Director } from './theatre/director.js';
import { Game } from './game/game.js';
import { CameraRig } from './game/cameraRig.js';
import { Loop } from './core/loop.js';
import { Input } from './core/input.js';
import { Save } from './core/save.js';
import { Sound } from './core/audio.js';
import { Quality } from './core/quality.js';
import { UI } from './ui/ui.js';
import { ABILITIES } from './config.js';

const canvas = document.getElementById('view');
const save = new Save();
const settings = () => save.data.settings;
const renderer = new Renderer(canvas);
const { scene, camera, lens, bloom, dof } = renderer;
const mats = createMaterials(renderer.anisotropy, bakeReflections(renderer.gl));
const env = new Environment(scene);
const particles = new Particles(scene);
const track = new Track(scene, mats);
const runner = new Runner();
const guardian = new Guardian(renderer.anisotropy);
const shield = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mats.shield);
shield.renderOrder = 25;
shield.visible = false;
scene.add(runner.group, guardian.group, shield);
const director = new Director();
const rig = new CameraRig(camera);
const sound = new Sound(settings().muted);
const quality = new Quality((scale, mode) => renderer.setQuality(scale, mode));

const game = new Game({
  track, runner, guardian, particles, env, director, rig, sound, save, shield,
  onEvent(type, v) {
    if (type === 'toast') ui.toast(v);
    else if (type === 'relic') ui.toast(ABILITIES[v].name);
    else if (type === 'over') ui.gameOver(v, game);
  },
});

const play = () => {
  sound.unlock();
  if (game.state !== 'menu') game.reset();
  game.start();
  ui.show('play');
};
const home = () => {
  game.abandon();
  game.reset();
  game.state = 'menu';
  game.paused = false;
  ui.show('menu');
};
const pause = () => {
  if (game.state !== 'run' || director.editing) return;
  game.paused = !game.paused;
  ui.show(game.paused ? 'pause' : 'play');
};
const setting = (key) => {
  const s = settings();
  if (key === 'quality') {
    save.set(key, { auto: 'high', high: 'low', low: 'auto' }[s.quality]);
    quality.setMode(s.quality);
  } else save.set(key, !s[key]);
  if (key === 'muted') sound.setMuted(s.muted);
  ui.refresh();
};

const ui = new UI(save, {
  play, home, pause, setting,
  restart: play,
  ability: () => game.act('ability'),
  buy: (i) => (save.buy(i) ? sound.buy() : sound.deny()),
  reset: () => save.reset(),
});

let studioLoading = false;
async function toggleStudio() {
  if (!__STUDIO__ || studioLoading) return;
  studioLoading = true;
  try {
    // Studio freezes the run, so scrubbing any clip previews it on the live scene.
    if (game.state === 'run' && !game.paused) game.paused = true;
    const editing = await director.toggleStudio();
    if (!editing) {
      if (game.state === 'run' && ui.screen === 'play') game.paused = false;
      director.seekAll();
    }
    document.body.classList.toggle('editing', editing);
  } catch (err) {
    console.error('Theatre.js Studio could not start', err);
    ui.toast('Studio could not start');
    if (ui.screen === 'play') game.paused = false;
  } finally {
    studioLoading = false;
  }
}

new Input(canvas, (action) => {
  if (action === 'studio') toggleStudio();
  else if (action === 'fps') setting('fps');
  else if (action === 'dof') setting('dof');
  else if (action === 'mute') setting('muted');
  else if (action === 'pause') {
    if (ui.screen === 'shop') ui.show(ui.from);
    else pause();
  } else if (ui.screen === 'play' && !game.paused) game.act(action);
  else return false;
  return true;
});

let hudT = 0;
function applyLens() {
  const l = director.lens.v;
  const boost = director.boost.v;
  const lunge = director.lunge.v;
  bloom.strength = l.bloomStrength;
  bloom.radius = l.bloomRadius;
  bloom.threshold = l.bloomThreshold;
  dof.enabled = settings().dof && quality.level === 0 && settings().quality !== 'low';
  dof.uniforms.focus.value = l.dofFocus;
  dof.uniforms.aperture.value = l.dofAperture * 1e-4;
  dof.uniforms.maxblur.value = l.dofMaxBlur * 1e-3;
  lens.uniforms.uAberration.value = (l.aberration + boost.aberration + lunge.aberration * 0.8) * 0.045;
  lens.uniforms.uVignette.value = l.vignette;
  lens.uniforms.uRush.value = boost.rush;
  lens.uniforms.uTime.value = game.time % 100;
  lens.uniforms.uFade.value = director.catch.v.fade;
  const f = director.stumble.v.flash * 0.3;
  lens.uniforms.uFlash.value.setRGB(f, f * 0.16, f * 0.05);
}

function render(dt, alpha) {
  if (director.editing) {
    director.sampleAll();
    env.applyMood(director.mood.v);
    renderer.gl.toneMappingExposure = director.mood.v.exposure;
  } else if (!game.paused && director.tickMood(dt)) {
    env.applyMood(director.mood.v);
    renderer.gl.toneMappingExposure = director.mood.v.exposure;
  }
  game.present(dt, alpha);
  rig.update(game.paused ? 0 : dt, game, director, game.state === 'menu');
  env.follow(game.view, game.forward, camera, dt);
  particles.flush();
  applyLens();
  renderer.render(dt);

  quality.frame(loop.rawMs);
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.1;
    if (!document.getElementById('hud').hidden) ui.hud(game, game.abilities);
    ui.stats(
      settings().fps,
      settings().fps
        ? `${Math.round(quality.fps)} fps  ${quality.ms.toFixed(1)} ms  cpu ${loop.cpuMs.toFixed(1)} ms  ${renderer.sceneCalls} scene + ${renderer.totalCalls - renderer.sceneCalls} post draws  ${(renderer.triangles / 1000).toFixed(0)}k tris  ${Math.round(quality.scale * 100)}% res`
        : '',
    );
  }
}

const loop = new Loop((dt) => game.step(dt), render);

addEventListener('pagehide', () => game.abandon());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'run' && !game.paused) pause();
});

quality.setMode(settings().quality);
director.tickMood(0);
env.applyMood(director.mood.v);
ui.show('menu');
renderer.gl.compile(scene, camera); // build shaders now, not mid-run
document.body.classList.add('ready');
loop.start();

// Handles for profiling and automated play-testing: open the game with ?debug
if (new URLSearchParams(location.search).has('debug')) {
  window.ashlar = { game, track, renderer, director, quality, loop, env, save, scene, particles, render, ui, play };
}
