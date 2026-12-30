import { getProject, types } from '@theatre/core';
import { state, CLIPS, SHEET } from './timeline.js';
import { MOOD_PHASE } from '../config.js';

const num = (v, a, b, step = 0.01) => types.number(v, { range: [a, b], nudgeMultiplier: step });
const col = (r, g, b) => types.rgba({ r, g, b, a: 1 });

/**
 * One Theatre.js object plus a plain copy of its values.
 * While its sequence is parked nothing is read or allocated; the game loop
 * only touches `v`.
 */
class Channel {
  constructor(sheet, key, props) {
    this.sheet = sheet;
    this.object = sheet.object(key, props);
    this.v = { ...this.object.value };
    this.t = 0;
    this.end = 0;
    this.active = false;
    this.hold = null;
  }

  sample() {
    const s = this.object.value;
    for (const k in s) this.v[k] = s[k];
  }

  seek(t) {
    this.t = t;
    this.sheet.sequence.position = t;
    this.sample();
  }

  /** Plays a clip once from its start. */
  play([from, to]) {
    this.end = to;
    this.active = true;
    this.seek(from);
  }

  tick(dt) {
    if (!this.active) return;
    const t = this.t + dt;
    if (t >= this.end) this.active = false;
    this.seek(Math.min(t, this.end));
  }

  park(t) {
    this.active = false;
    this.seek(t);
  }
}

/**
 * Drives the Theatre.js sheet. Each channel is its own sheet instance, so
 * clips can overlap (a corner bank during a boost) while all of them share one
 * set of keyframes and appear on one timeline in Studio.
 *
 * The game clock sets sequence positions directly rather than calling
 * sequence.play(), so choreography pauses, resumes and steps with the game.
 */
export class Director {
  constructor() {
    this.project = getProject('Ashlar', { state });
    const on = (instance) => this.project.sheet(SHEET, instance);

    this.intro = new Channel(on('intro'), 'Intro Camera', {
      side: num(0, -20, 20), height: num(0, -10, 20), back: num(0, -20, 20),
      lookSide: num(0, -10, 10), lookHeight: num(0, -10, 10), lookAhead: num(0, -20, 20), fov: num(0, -40, 40, 0.1),
    });
    this.body = new Channel(on('body'), 'Runner Body', {
      squash: num(0, -0.5, 0.5), stretch: num(0, -0.5, 0.5), crouch: num(0, 0, 1), pitch: num(0, -1, 1.5),
    });
    this.corner = new Channel(on('corner'), 'Corner Bank', { roll: num(0, -30, 30, 0.1), dip: num(0, -2, 2), fov: num(0, -30, 30, 0.1) });
    this.stumble = new Channel(on('stumble'), 'Stumble Shake', { shake: num(0, 0, 3), dip: num(0, -2, 2), flash: num(0, 0, 1) });
    this.lunge = new Channel(on('lunge'), 'Warden Lunge', {
      reach: num(0, 0, 1), rise: num(0, 0, 1), jaw: num(0, 0, 1), flare: num(0, 0, 3), close: num(0, 0, 3), cameraBack: num(0, -5, 5), aberration: num(0, 0, 3),
    });
    this.boost = new Channel(on('boost'), 'Boost Warp', { fov: num(0, 0, 60, 0.1), aberration: num(0, 0, 5), rush: num(0, 0, 1), cameraBack: num(0, -5, 5) });
    this.catch = new Channel(on('catch'), 'Catch Camera', {
      orbit: num(0, -360, 360, 1), distance: num(0, -6, 10), height: num(0, -6, 10), shake: num(0, 0, 3), fade: num(0, 0, 1),
    });
    this.mood = new Channel(on('mood'), 'Mood', {
      sun: col(1, 0.86, 0.68), zenith: col(0.36, 0.58, 0.7), horizon: col(0.91, 0.76, 0.6), haze: col(1, 0.89, 0.69),
      ambientSky: col(0.73, 0.83, 0.87), ambientGround: col(0.6, 0.46, 0.34),
      sunIntensity: num(3.5, 0, 10), ambient: num(1.15, 0, 5), sunElevation: num(31, 5, 85, 0.5), sunAzimuth: num(38, -180, 180, 0.5),
      fogDensity: num(0.0098, 0, 0.05, 0.0001), shafts: num(0.55, 0, 3), torches: num(0.35, 0, 4), stars: num(0, 0, 3), exposure: num(0.92, 0.2, 3),
    });
    // No keyframes: these are the lens settings you tune by hand in Studio.
    this.lens = new Channel(on('lens'), 'Lens', {
      dofFocus: num(8, 1, 80, 0.1), dofAperture: num(0.6, 0, 10, 0.05), dofMaxBlur: num(3.2, 0, 12, 0.05),
      bloomStrength: num(0.62, 0, 3), bloomRadius: num(0.55, 0, 1), bloomThreshold: num(1.25, 0, 5),
      vignette: num(0.95, 0, 2), aberration: num(0.15, 0, 3),
    });

    this.channels = [this.intro, this.body, this.corner, this.stumble, this.lunge, this.boost, this.catch, this.mood, this.lens];
    this.moodClock = 0;
    this.moodWait = 0;
    this.boosting = false;
    this.studio = null;
    this.editing = false;
    this.reset();
  }

  reset() {
    this.intro.park(CLIPS.intro[0]);
    this.body.park(CLIPS.jump[0]);
    this.corner.park(CLIPS.corner[0]);
    this.stumble.park(CLIPS.stumble[0]);
    this.lunge.park(CLIPS.lunge[0]);
    this.boost.park(CLIPS.boostIn[0]);
    this.catch.park(CLIPS.catch[0]);
    this.boosting = false;
  }

  playIntro() { this.intro.play(CLIPS.intro); }
  playJump() { this.body.play(CLIPS.jump); }
  playLand() { this.body.play(CLIPS.land); }
  playCorner() { this.corner.play(CLIPS.corner); }
  playStumble() { this.stumble.play(CLIPS.stumble); this.body.play(CLIPS.stumble); }
  playLunge() { this.lunge.play(CLIPS.lunge); }
  playCatch(withWarden) {
    this.catch.play(CLIPS.catch);
    if (withWarden) this.lunge.play(CLIPS.catch);
  }

  setBoost(on) {
    if (on === this.boosting) return;
    this.boosting = on;
    this.boost.play(on ? CLIPS.boostIn : CLIPS.boostOut);
  }

  tick(dt) {
    for (let i = 0; i < 7; i++) this.channels[i].tick(dt);
  }

  /** Moves the day along. Colour changes are slow, so ten samples a second is plenty. */
  tickMood(dt) {
    this.moodClock = (this.moodClock + dt / MOOD_PHASE) % 3;
    this.moodWait -= dt;
    if (this.moodWait > 0) return false;
    this.moodWait = 0.1;
    // Linger on each preset, then move through the change.
    const phase = Math.floor(this.moodClock);
    const f = this.moodClock - phase;
    const k = Math.min(1, Math.max(0, (f - 0.3) / 0.7));
    this.mood.seek(CLIPS.mood[0] + phase + k);
    return true;
  }

  /** In edit mode Studio owns the playheads, so just mirror whatever it shows. */
  sampleAll() {
    for (const c of this.channels) c.sample();
  }

  /** Puts every playhead back where the game left it after editing. */
  seekAll() {
    for (const c of this.channels) c.seek(c.t);
  }

  /**
   * Shows or hides Theatre.js Studio. The Studio bundle is only fetched the
   * first time, so it costs nothing in normal play.
   */
  async toggleStudio() {
    if (!__STUDIO__) return false;
    if (!this.studio) {
      const mod = await import('@theatre/studio');
      // The package is CommonJS; bundlers differ in how deep the default sits.
      this.studio = mod.default?.initialize ? mod.default : mod.default.default;
      this.studio.initialize();
      this.editing = true;
      return true;
    }
    this.editing = !this.editing;
    if (this.editing) this.studio.ui.restore();
    else this.studio.ui.hide();
    return this.editing;
  }
}
