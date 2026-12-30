import * as THREE from 'three';
import { part, box } from '../render/geometry.js';
import { worldMaterial, rimUniforms } from '../render/materials.js';
import { buildRig } from './rig.js';
import { damp, lerp, clamp } from '../config.js';

const COAT = [0.045, 0.2, 0.23];
const COAT_DARK = [0.025, 0.1, 0.13];
const LINEN = [0.62, 0.55, 0.44];
const LEATHER = [0.2, 0.105, 0.05];
const SCARF = [0.95, 0.4, 0.045];
const PORCELAIN = [0.86, 0.84, 0.78];
const LAMP = [1, 0.72, 0.32];

/** The courier: teal coat, porcelain hood, saffron scarf, lamp on the hip. */
export class Runner {
  constructor() {
    this.rim = rimUniforms(0x8fe8ff, 0.55, 3);
    const mat = worldMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.02 }), { rim: this.rim, glow: true });
    const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 8);
    const shade = (lo, hi) => (x, y) => lerp(0.55, 1, clamp((y - lo) / (hi - lo), 0, 1));
    const P = (bone, geo, o) => [bone, part(geo, o)];
    const bones = {
      hips: [null, 0, 0.92, 0],
      spine: ['hips', 0, 0.1, 0],
      head: ['spine', 0, 0.56, 0],
      armL: ['spine', -0.25, 0.44, 0],
      foreL: ['armL', 0, -0.29, 0],
      armR: ['spine', 0.25, 0.44, 0],
      foreR: ['armR', 0, -0.29, 0],
      legL: ['hips', -0.115, -0.03, 0],
      shinL: ['legL', 0, -0.43, 0],
      legR: ['hips', 0.115, -0.03, 0],
      shinR: ['legR', 0, -0.43, 0],
      tailL: ['hips', -0.1, 0.03, 0.12],
      tailR: ['hips', 0.1, 0.03, 0.12],
      scarf1: ['spine', 0.06, 0.52, 0.12],
      scarf2: ['scarf1', 0, 0, 0.26],
      scarf3: ['scarf2', 0, 0, 0.26],
      scarf4: ['scarf3', 0, 0, 0.26],
      scarf5: ['scarf4', 0, 0, 0.26],
    };
    const parts = [
      P('hips', box(0.33, 0.24, 0.23, 0.07), { color: COAT_DARK }),
      P('hips', box(0.36, 0.065, 0.26, 0.02), { at: [0, 0.1, 0], color: LEATHER }),
      P('hips', new THREE.OctahedronGeometry(0.075), { at: [-0.23, -0.04, 0.04], scale: [1, 1.4, 1], color: LAMP, glow: 1.7 }),
      P('spine', box(0.42, 0.5, 0.26, 0.1), { at: [0, 0.27, 0], color: COAT, ao: shade(0, 0.35) }),
      P('spine', box(0.075, 0.62, 0.3, 0.02), { at: [0, 0.26, 0], rot: [0, 0, 0.62], color: LEATHER }),
      P('spine', box(0.27, 0.23, 0.13, 0.04), { at: [0.12, 0.05, 0.17], rot: [0, 0, 0.12], color: LEATHER }),
      P('spine', new THREE.TorusGeometry(0.135, 0.062, 6, 12), { at: [0, 0.51, 0], rot: [Math.PI / 2, 0, 0], color: SCARF, glow: 0.12 }),
      // Hood: smooth shell drawn to a short point at the back, with a dark face slit.
      P('head', new THREE.SphereGeometry(0.17, 14, 10), { at: [0, 0.14, 0], scale: [0.95, 1.12, 1.06], color: PORCELAIN }),
      P('head', new THREE.ConeGeometry(0.115, 0.3, 9), { at: [0, 0.2, 0.17], rot: [1.95, 0, 0], color: PORCELAIN }),
      P('head', box(0.23, 0.05, 0.06, 0.02), { at: [0, 0.14, -0.155], color: [0.02, 0.02, 0.03] }),
      P('head', new THREE.TorusGeometry(0.158, 0.016, 5, 18), { at: [0, 0.225, 0], rot: [Math.PI / 2, 0, 0], color: SCARF, glow: 0.3 }),
    ];
    for (const s of ['L', 'R']) {
      const k = s === 'L' ? -1 : 1;
      parts.push(
        P(`arm${s}`, cap(0.066, 0.2), { at: [0, -0.14, 0], color: COAT }),
        P(`arm${s}`, box(0.17, 0.1, 0.19, 0.04), { at: [k * 0.015, 0.0, 0], rot: [0, 0, -k * 0.25], color: COAT_DARK }),
        P(`fore${s}`, cap(0.052, 0.18), { at: [0, -0.12, 0], color: LINEN }),
        P(`fore${s}`, box(0.09, 0.12, 0.09, 0.035), { at: [0, -0.29, 0], color: LEATHER }),
        P(`leg${s}`, cap(0.088, 0.29), { at: [0, -0.2, 0], color: LINEN, ao: shade(-0.4, 0) }),
        P(`shin${s}`, cap(0.066, 0.24), { at: [0, -0.18, 0], color: LEATHER }),
        P(`shin${s}`, box(0.115, 0.1, 0.27, 0.035), { at: [0, -0.41, -0.055], color: LEATHER }),
        P(`tail${s}`, box(0.19, 0.46, 0.035, 0.015), { at: [0, -0.23, 0], color: COAT, ao: shade(-0.5, -0.1) }),
      );
    }
    for (let i = 1; i <= 5; i++) parts.push(P(`scarf${i}`, box(0.17 - i * 0.012, 0.028, 0.29, 0.012), { at: [0, 0, 0.13], color: SCARF, glow: 0.16 }));

    const rig = buildRig(bones, parts, mat);
    this.mesh = rig.mesh;
    this.b = rig.bones;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.scarf = [null, 1, 2, 3, 4, 5].map((i) => i && this.b[`scarf${i}`]);
    this.phase = 0;
    this.air = 0;
    this.slide = 0;
    this.idle = 1;
    this.fall = 0;
    this.kneel = 0;
    this.lean = 0;
    this.sway = 0;
  }

  poseLeg(thigh, shin, sn, cs, lead) {
    const { run, air, slide, idle, fall, rise } = this;
    thigh.rotation.x = run * (0.18 + sn * 1.02) + air * (lead ? 1.15 + rise * 0.25 : -0.35 + rise * 0.3) + slide * (lead ? 1.5 : 1.12) + fall * sn * 0.7;
    shin.rotation.x = -(run * (0.22 + 1.45 * Math.max(0, cs)) + air * (lead ? 1.25 : 0.75) + slide * (lead ? 0.12 : 0.9) + idle * 0.06);
  }

  poseArm(upper, fore, sn, k) {
    const { run, air, slide, idle, fall, rise, reach } = this;
    upper.rotation.x = run * -sn * 0.95 + air * 0.5 + slide * -0.5 + reach * run * -1.1;
    upper.rotation.z = k * (run * 0.12 + air * (0.95 - rise * 0.25) + slide * 0.55 + idle * 0.1 + fall * (1.8 + Math.sin(this.phase * 2 + k) * 0.5));
    fore.rotation.x = run * (1.35 + sn * 0.25) * (1 - reach * 0.8) + air * 0.6 + slide * 0.35 + idle * 0.18;
  }

  /**
   * s: { speed, airborne, vy, sliding, idle, falling, lateral, boost }
   * clip: Theatre.js values { squash, stretch, crouch, pitch }
   */
  animate(dt, s, clip) {
    const b = this.b;
    this.air = damp(this.air, s.airborne ? 1 : 0, 18, dt);
    this.slide = damp(this.slide, s.sliding ? 1 : 0, 20, dt);
    this.idle = damp(this.idle, s.idle ? 1 : 0, 7, dt);
    this.fall = damp(this.fall, s.falling ? 1 : 0, 8, dt);
    this.kneel = damp(this.kneel, s.beaten ? 1 : 0, 9, dt);
    this.lean = damp(this.lean, clamp(s.lateral * 0.045, -0.5, 0.5), 14, dt);
    this.phase += dt * (s.idle ? 1.6 : 6.2 + s.speed * 0.34);
    const p = this.phase;
    const run = (1 - this.idle) * (1 - this.air) * (1 - this.slide);
    const { air, slide, idle, fall } = this;
    const sin = Math.sin(p);
    const cos = Math.cos(p);
    const rise = clamp(s.vy / 11, -1, 1);

    this.run = run;
    this.rise = rise;
    this.reach = s.boost;

    // Forward is -z: positive x rotation swings a hanging limb forward.
    this.poseLeg(b.legL, b.shinL, sin, cos, true);
    this.poseLeg(b.legR, b.shinR, -sin, -cos, false);

    this.poseArm(b.armL, b.foreL, sin, -1);
    this.poseArm(b.armR, b.foreR, -sin, 1);

    const bob = Math.abs(cos) * 0.075 * run + Math.sin(p) * 0.008 * idle;
    b.hips.position.y = lerp(0.9 + bob, 0.27, slide) - clip.crouch * 0.24;
    b.hips.rotation.set(slide * 0.42, -sin * 0.13 * run, -this.lean * 0.6);
    b.spine.rotation.set(-(run * (0.2 + s.speed * 0.006 + s.boost * 0.32) + air * 0.16) + slide * 0.5 - clip.pitch, sin * 0.24 * run, -this.lean * 0.5);
    b.head.rotation.set(run * 0.16 + s.boost * 0.25 - slide * 0.62 + clip.pitch * 0.6 + idle * Math.sin(p * 0.6) * 0.04, -sin * 0.1 * run + idle * Math.sin(p * 0.37) * 0.35, 0);

    if (this.kneel > 0.01) {
      // Beaten to the knees.
      const k = this.kneel;
      b.hips.position.y = lerp(b.hips.position.y, 0.5, k);
      b.legL.rotation.x = lerp(b.legL.rotation.x, 0.1, k);
      b.shinL.rotation.x = lerp(b.shinL.rotation.x, -1.62, k);
      b.legR.rotation.x = lerp(b.legR.rotation.x, 1.35, k);
      b.shinR.rotation.x = lerp(b.shinR.rotation.x, -1.4, k);
      b.spine.rotation.x -= 0.62 * k;
      b.head.rotation.x += 0.75 * k;
      b.armL.rotation.x += 0.75 * k;
      b.armR.rotation.x += 1.3 * k;
    }

    const flap = run * 0.45 + air * 0.9 + fall * 1.6 + slide * 0.6;
    b.tailL.rotation.x = -(flap + Math.sin(p * 2) * 0.16 * run) - 0.06;
    b.tailR.rotation.x = -(flap + Math.sin(p * 2 + 1) * 0.16 * run) - 0.06;

    // The scarf streams with speed and hangs when idle.
    this.sway = damp(this.sway, this.lean, 5, dt);
    const stream = clamp(s.speed / 14, 0, 1.4) * (1 - idle);
    for (let i = 1; i <= 5; i++) {
      const seg = this.scarf[i];
      const w = Math.sin(p * 1.7 - i * 1.05);
      seg.rotation.x = (i === 1 ? lerp(1.25, 0.12, Math.min(1, stream)) : 0.05 * idle) + w * 0.16 * stream - (air * rise + fall) * 0.17 + slide * (i === 1 ? -0.3 : 0);
      seg.rotation.y = Math.cos(p * 1.2 - i * 0.9) * 0.13 * stream - this.sway * 0.5;
    }

    this.mesh.scale.set(1 + clip.squash, 1 + clip.stretch, 1 + clip.squash);
  }
}
