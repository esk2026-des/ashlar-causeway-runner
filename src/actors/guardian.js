import * as THREE from 'three';
import { part, box, lump } from '../render/geometry.js';
import { worldMaterial, rimUniforms } from '../render/materials.js';
import { stoneMaps } from '../render/textures.js';
import { buildRig } from './rig.js';
import { lerp, clamp } from '../config.js';

const BASALT = [0.2, 0.21, 0.25];
const SLATE = [0.33, 0.33, 0.36];
const EMBER = [1, 0.27, 0.035];
const EYE = [1, 0.55, 0.12];

/** The Warden: a broken gate that got up. Its head is a split stone ring with two coals in it. */
export class Guardian {
  constructor(anisotropy) {
    this.rim = rimUniforms(0xff6a2a, 0.75, 2.6);
    this.glow = { value: 1 };
    const mat = worldMaterial(
      new THREE.MeshStandardMaterial({ ...stoneMaps(anisotropy), vertexColors: true, roughness: 0.95, normalScale: new THREE.Vector2(1.3, 1.3) }),
      { rim: this.rim, glow: true },
    );
    const patched = mat.onBeforeCompile;
    mat.onBeforeCompile = (s) => {
      patched(s);
      s.uniforms.uGlowGain = this.glow; // its embers flare on their own
    };
    mat.customProgramCacheKey = () => 'warden';

    const P = (bone, geo, o) => [bone, part(geo, o)];
    const bones = {
      hips: [null, 0, 1.12, 0],
      chest: ['hips', 0, 0.32, -0.08],
      head: ['chest', 0, 0.98, -0.42],
      jaw: ['head', 0, -0.2, -0.06],
      armL: ['chest', -0.86, 0.72, -0.08],
      foreL: ['armL', -0.05, -0.8, 0],
      armR: ['chest', 0.86, 0.72, -0.08],
      foreR: ['armR', 0.05, -0.8, 0],
      legL: ['hips', -0.34, -0.12, 0.05],
      shinL: ['legL', 0, -0.48, 0],
      legR: ['hips', 0.34, -0.12, 0.05],
      shinR: ['legR', 0, -0.48, 0],
    };
    const parts = [
      P('hips', box(0.86, 0.52, 0.62, 0.1), { color: BASALT }),
      P('hips', box(0.92, 0.07, 0.66, 0.02), { at: [0, 0.27, 0], color: EMBER, glow: 1.9 }),
      P('chest', box(1.12, 0.42, 0.74, 0.1), { at: [0, 0.18, 0], color: SLATE }),
      P('chest', box(1.04, 0.07, 0.7, 0.02), { at: [0, 0.41, 0], color: EMBER, glow: 2.3 }),
      P('chest', box(1.56, 0.56, 0.94, 0.12), { at: [0, 0.71, -0.02], color: BASALT }),
      P('chest', box(0.62, 0.36, 0.5, 0.08), { at: [-0.42, 1.08, 0.16], rot: [0.1, 0.2, 0.3], color: SLATE }),
      P('chest', box(0.52, 0.5, 0.44, 0.08), { at: [0.4, 1.1, 0.18], rot: [0.2, -0.3, -0.24], color: BASALT }),
      // A lintel stone still lodged across its back.
      P('chest', box(1.9, 0.26, 0.36, 0.06), { at: [0, 0.9, 0.5], rot: [0, 0, 0.16], color: SLATE }),
      P('chest', new THREE.OctahedronGeometry(0.2), { at: [0, 0.7, -0.48], scale: [0.8, 1.35, 0.4], color: EMBER, glow: 3.6 }),
      P('head', new THREE.TorusGeometry(0.39, 0.13, 6, 14, Math.PI * 1.62), { at: [0, 0.14, 0], rot: [0, 0, -0.42 + Math.PI * 0.09], color: SLATE }),
      P('head', box(0.56, 0.3, 0.32, 0.07), { at: [0, 0.05, 0.02], color: BASALT }),
      P('head', new THREE.OctahedronGeometry(0.085), { at: [-0.145, 0.07, -0.16], rot: [0, 0, 0.35], scale: [1.55, 0.8, 0.8], color: EYE, glow: 9 }),
      P('head', new THREE.OctahedronGeometry(0.085), { at: [0.145, 0.07, -0.16], rot: [0, 0, -0.35], scale: [1.55, 0.8, 0.8], color: EYE, glow: 9 }),
      P('jaw', box(0.5, 0.17, 0.36, 0.05), { at: [0, -0.06, -0.06], color: SLATE }),
      P('jaw', box(0.36, 0.04, 0.26, 0.01), { at: [0, 0.045, -0.07], color: EMBER, glow: 2.4 }),
    ];
    for (const s of ['L', 'R']) {
      const k = s === 'L' ? -1 : 1;
      parts.push(
        P(`arm${s}`, lump(0.42, 1, 0.3), { at: [k * 0.06, 0.04, 0], color: SLATE }),
        P(`arm${s}`, box(0.4, 0.66, 0.44, 0.09), { at: [k * 0.02, -0.42, 0], color: BASALT }),
        P(`arm${s}`, box(0.31, 0.08, 0.35, 0.02), { at: [k * 0.04, -0.78, 0], color: EMBER, glow: 1.9 }),
        P(`fore${s}`, box(0.5, 0.72, 0.54, 0.1), { at: [0, -0.4, 0], color: SLATE }),
        P(`fore${s}`, box(0.6, 0.42, 0.66, 0.1), { at: [0, -0.88, -0.04], color: BASALT }),
        P(`leg${s}`, box(0.4, 0.52, 0.44, 0.09), { at: [0, -0.22, 0], color: SLATE }),
        P(`shin${s}`, box(0.36, 0.42, 0.4, 0.08), { at: [0, -0.2, 0], color: BASALT }),
        P(`shin${s}`, box(0.48, 0.18, 0.66, 0.06), { at: [0, -0.43, -0.1], color: SLATE }),
      );
      for (let i = 0; i < 3; i++) parts.push(P(`fore${s}`, box(0.15, 0.3, 0.18, 0.04), { at: [(i - 1) * 0.19, -1.09, -0.26], rot: [0.5, 0, 0], color: SLATE }));
    }
    const rig = buildRig(bones, parts, mat);
    this.mesh = rig.mesh;
    this.b = rig.bones;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.phase = 0;
    this.stepped = false; // true on the frame a fist lands
    this.mouth = new THREE.Vector3();
  }

  poseArm(up, fore, sn, cs, k, run, rest, r, reach) {
    up.rotation.x = lerp(run * (0.55 + sn * 0.95) + rest * 0.05, 2.35 - reach * 1.25, r);
    up.rotation.z = k * lerp(0.12, 0.5 - reach * 0.38, r);
    fore.rotation.x = lerp(run * (0.3 + Math.max(0, cs) * 0.85) + rest * 0.12, 0.75 - reach * 0.45, r);
  }

  poseLeg(thigh, shin, sn, cs, run, r) {
    thigh.rotation.x = run * (0.42 - sn * 0.85) * (1 - r * 0.4);
    shin.rotation.x = -run * (0.25 + Math.max(0, -cs) * 1.05);
  }

  /** clip: Theatre.js lunge values { reach, rise, jaw, flare }. `rest` is 1 on the title screen. */
  animate(dt, speed, clip, rest) {
    const b = this.b;
    const was = Math.sin(this.phase);
    this.phase += dt * (rest ? 1.1 : 4.6 + speed * 0.23);
    const p = this.phase;
    const sin = Math.sin(p);
    const cos = Math.cos(p);
    this.stepped = !rest && was * sin < 0;
    const run = 1 - rest;
    const r = clamp(clip.rise, 0, 1);

    b.hips.position.y = lerp(1.0 + Math.abs(cos) * 0.17 * run + sin * 0.02 * rest, 1.24, r);
    b.hips.rotation.set(-0.3 * run + r * 0.4, sin * 0.12 * run, sin * 0.05 * run);
    b.chest.rotation.set(-0.42 * run - 0.12 * rest + r * 0.72 + cos * 0.06 * run, -sin * 0.2 * run, 0);
    b.head.rotation.set(0.62 * run + 0.1 * rest - r * 0.62, sin * 0.1 * run + rest * Math.sin(p * 0.4) * 0.22, 0);
    b.jaw.rotation.x = -(0.1 + clip.jaw * 0.6 + Math.max(0, cos) * 0.12 * run);

    this.poseArm(b.armL, b.foreL, sin, cos, -1, run, rest, r, clip.reach);
    this.poseArm(b.armR, b.foreR, -sin, -cos, 1, run, rest, r, clip.reach);
    this.poseLeg(b.legL, b.shinL, sin, cos, run, r);
    this.poseLeg(b.legR, b.shinR, -sin, -cos, run, r);

    this.glow.value = 0.85 + Math.sin(p * 0.9) * 0.15 + clip.flare * 1.4;
  }

  /** World position of the jaw, for breath sparks. Valid after matrices update. */
  mouthPosition() {
    return this.mouth.set(0, -0.05, -0.3).applyMatrix4(this.b.jaw.matrixWorld);
  }
}
