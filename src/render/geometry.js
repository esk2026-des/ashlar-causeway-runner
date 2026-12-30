import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE, ROW } from '../config.js';

const UV = 1 / 3; // one texture repeat every 3 m
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const one = new THREE.Vector3();

// Small seeded generator so the kit looks the same on every load.
let seed = 7;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

export const PAL = {
  stone: [0.86, 0.83, 0.78],
  pale: [1, 0.96, 0.88],
  dark: [0.4, 0.41, 0.44],
  rust: [0.72, 0.5, 0.4],
  bronze: [0.42, 0.29, 0.16],
  ivy: [0.17, 0.32, 0.17],
  bark: [0.23, 0.17, 0.14],
  leafA: [0.42, 0.13, 0.045],
  leafB: [0.62, 0.25, 0.06],
};

/**
 * Turns any geometry into a kit part: placed, box-mapped in metres, and given
 * baked ambient occlusion through vertex colours.
 * `ao(x, y, z, nx, ny, nz)` returns 0 (sealed crevice) to 1 (open).
 */
export function part(geo, { at = [0, 0, 0], rot = [0, 0, 0], scale = 1, color = PAL.stone, ao = null, glow = 0, shape = null } = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  one.setScalar(1);
  if (Array.isArray(scale)) one.set(...scale);
  else one.setScalar(scale);
  g.applyMatrix4(m4.compose(v.set(...at), q.setFromEuler(e.set(...rot)), one));
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  const gl = new Float32Array(p.count).fill(glow);
  const tint = 0.92 + rnd() * 0.14;
  const ou = rnd();
  const ov = rnd();
  for (let i = 0; i < p.count; i += 3) {
    // One projection axis per triangle keeps the mapping free of seams inside a face.
    const ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2));
    const ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2));
    const az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let k = i; k < i + 3; k++) {
      const x = p.getX(k);
      const y = p.getY(k);
      const z = p.getZ(k);
      const top = ay >= ax && ay >= az;
      uv[k * 2] = (top || az >= ax ? x : z) * UV + ou;
      uv[k * 2 + 1] = (top ? z : y) * UV + ov;
      const a = (ao ? Math.min(1, Math.max(0.08, ao(x, y, z, n.getX(k), n.getY(k), n.getZ(k)))) : 1) * tint;
      col[k * 3] = color[0] * a;
      col[k * 3 + 1] = color[1] * a;
      col[k * 3 + 2] = color[2] * a;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1));
  if (shape !== null) g.setAttribute('aShape', new THREE.BufferAttribute(new Float32Array(p.count).fill(shape), 1));
  return g;
}

export const box = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
export const merge = (parts) => mergeGeometries(parts, false);
const mix = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));

/** Displaced icosphere with hard facets: rocks and foliage clumps. */
export function lump(radius, detail, rough, squash = 1) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position;
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 1 + (rnd() - 0.5) * rough);
    const s = seen.get(key);
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * squash, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  return g;
}

/** Vertical crag that tapers downward into the clouds. */
function crag(top, bottom, height, sides, rings) {
  const g = new THREE.CylinderGeometry(top, bottom, height, sides, rings);
  const p = g.attributes.position;
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
    if (!seen.has(key)) seen.set(key, [0.78 + rnd() * 0.44, (rnd() - 0.5) * (height / rings) * 0.35]);
    const [s, dy] = seen.get(key);
    const cap = Math.abs(p.getY(i)) > height / 2 - 0.01;
    p.setXYZ(i, p.getX(i) * s, p.getY(i) + (cap ? 0 : dy), p.getZ(i) * s);
  }
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

export function slab() {
  const parts = [];
  const ao = (x, y, z, nx, ny) => (ny > 0.5 ? mix(0.62, 1, Math.min(LANE / 2 - Math.abs(x), 9) / 0.14) : mix(0.3, 0.8, (y + 1.4) / 1.4));
  // Two flagstones of uneven size, then the rougher course beneath them.
  parts.push(part(box(LANE - 0.05, 0.34, 1.78, 0.045), { at: [0, -0.17, -0.58], ao, color: PAL.pale }));
  parts.push(part(box(LANE - 0.05, 0.34, 1.12, 0.045), { at: [0, -0.185, 0.91], ao, color: PAL.stone }));
  parts.push(part(new THREE.BoxGeometry(LANE, 1.05, ROW), { at: [0, -0.88, 0], ao: (x, y) => mix(0.28, 0.6, (y + 1.4) / 1.1), color: PAL.stone }));
  return merge(parts);
}

export function curb() {
  const ao = (x, y) => mix(0.42, 1, y / 0.34);
  return merge([
    part(box(0.36, 0.46, 1.42, 0.05), { at: [0, 0.22, -0.74], ao }),
    part(box(0.34, 0.38, 1.36, 0.05), { at: [0.02, 0.18, 0.74], rot: [0, 0.04, 0.03], ao, color: PAL.pale }),
  ]);
}

export function pier() {
  const ao = (x, y) => mix(0.25, 0.8, (y + 5) / 5);
  return merge([
    part(box(5.6, 1.1, 3.4, 0.1), { at: [0, -1.9, 0], ao }),
    part(box(4.3, 1.2, 2.6, 0.1), { at: [0, -3, 0], ao }),
    part(new THREE.BoxGeometry(3.1, 15, 1.9), { at: [0, -11, 0], ao: () => 0.55, color: PAL.dark }),
  ]);
}

export function pillar() {
  const shaft = new THREE.CylinderGeometry(0.4, 0.48, 4.3, 12, 4);
  const p = shaft.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // Alternate vertices sink inward to make flutes.
    const a = Math.round((Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2)) * 12);
    if (a % 2) p.setXYZ(i, p.getX(i) * 0.86, p.getY(i), p.getZ(i) * 0.86);
  }
  const s = shaft.toNonIndexed();
  s.computeVertexNormals();
  return merge([
    part(box(1.35, 2.4, 1.35, 0.08), { at: [0, -1, 0], ao: (x, y) => mix(0.3, 0.9, (y + 2.2) / 2.2) }),
    part(box(1.12, 0.26, 1.12, 0.06), { at: [0, 0.32, 0], ao: (x, y) => mix(0.6, 1, (y - 0.2) / 0.2), color: PAL.pale }),
    part(s, { at: [0, 2.58, 0], ao: (x, y) => mix(0.55, 1, (y - 0.45) / 0.8) * mix(0.55, 1, (4.75 - y) / 0.6) }),
    part(box(1.05, 0.3, 1.05, 0.06), { at: [0, 4.82, 0], ao: (x, y, z, nx, ny) => (ny < -0.5 ? 0.45 : 1), color: PAL.pale }),
    part(box(1.3, 0.24, 1.3, 0.05), { at: [0, 5.08, 0], ao: (x, y, z, nx, ny) => (ny < -0.5 ? 0.45 : 1) }),
  ]);
}

export function arch() {
  const parts = [];
  const R = 4.05;
  const under = (x, y, z, nx, ny) => (ny < -0.35 ? 0.42 : 1);
  for (const s of [-1, 1]) {
    parts.push(part(box(1.3, 2.6, 1.7, 0.08), { at: [s * R, -1.1, 0], ao: (x, y) => mix(0.3, 0.9, (y + 2.4) / 2.2) }));
    parts.push(part(box(0.98, 1.3, 1.3, 0.07), { at: [s * R, 0.85, 0], ao: (x, y) => mix(0.5, 1, y / 0.9) }));
    parts.push(part(box(0.94, 1.15, 1.26, 0.07), { at: [s * R, 2.08, 0], rot: [0, 0.03 * s, 0], color: PAL.pale }));
    parts.push(part(box(0.98, 1.2, 1.3, 0.07), { at: [s * R, 3.26, 0] }));
    parts.push(part(box(1.24, 0.28, 1.56, 0.05), { at: [s * R, 4, 0], ao: under, color: PAL.pale }));
  }
  const N = 9;
  for (let i = 0; i < N; i++) {
    const a = ((i + 0.5) / N) * Math.PI;
    const key = i === 4;
    parts.push(
      part(box(key ? 1.32 : 0.98, (Math.PI * R) / N - 0.05, key ? 1.6 : 1.26, 0.06), {
        at: [Math.cos(a) * R, 4.1 + Math.sin(a) * R * 0.86, 0], rot: [0, 0, a], ao: under, color: i % 2 ? PAL.stone : PAL.pale,
      }),
    );
  }
  // Moss curtains and trailing ivy.
  for (let i = 0; i < 13; i++) {
    const a = 0.45 + rnd() * 2.2;
    const len = 0.5 + rnd() * 1.5;
    const z = (rnd() - 0.5) * 1.25;
    parts.push(
      part(new THREE.ConeGeometry(0.1 + rnd() * 0.11, len, 5, 1), {
        at: [Math.cos(a) * (R - 0.45), 4.1 + Math.sin(a) * (R - 0.45) * 0.86 - len / 2 + 0.12, z], rot: [Math.PI, 0, 0],
        color: PAL.ivy, ao: (x, y) => mix(0.6, 1.3, rnd()),
      }),
    );
  }
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + i * 0.52;
    parts.push(part(lump(0.55, 1, 0.5, 0.42), { at: [Math.cos(a) * (R + 0.4), 4.1 + Math.sin(a) * (R + 0.46) * 0.86, (rnd() - 0.5) * 0.7], color: PAL.ivy }));
  }
  return merge(parts);
}

/** One 3 m row of tunnel. Inner faces are baked dark. */
export function tunnel() {
  const parts = [];
  const inside = (x, y, z, nx, ny) => {
    const toCentre = -(x * nx) - (y - 3) * ny;
    return toCentre > 0.3 ? mix(0.5, 0.2, y / 5.5) * mix(0.55, 1, y / 0.5) : 0.9;
  };
  for (const s of [-1, 1]) {
    parts.push(part(box(1, 3.3, ROW - 0.02, 0.05), { at: [s * 4.05, -0.4, 0], ao: inside }));
    parts.push(part(box(0.92, 1.7, ROW - 0.02, 0.06), { at: [s * 4.07, 2.1, 0], ao: inside, color: PAL.pale }));
    parts.push(part(box(0.98, 1.3, ROW - 0.02, 0.06), { at: [s * 4.04, 3.62, 0], ao: inside }));
    parts.push(part(box(1.0, 2.0, ROW - 0.02, 0.06), { at: [s * 3.62, 4.85, 0], rot: [0, 0, s * 0.62], ao: inside, color: PAL.pale }));
    parts.push(part(box(0.95, 2.1, ROW - 0.02, 0.06), { at: [s * 2.2, 5.95, 0], rot: [0, 0, s * 1.15], ao: inside }));
    // Ribs break up the walls and catch torchlight.
    parts.push(part(box(0.42, 3.9, 0.5, 0.06), { at: [s * 3.5, 1.95, 0], ao: (x, y) => mix(0.35, 0.75, y / 1.2), color: PAL.pale }));
  }
  parts.push(part(box(3, 0.95, ROW - 0.02, 0.06), { at: [0, 6.45, 0], ao: inside }));
  parts.push(part(lump(1.2, 1, 0.5, 0.35), { at: [-1.6, 7, 0.4], color: PAL.ivy }));
  parts.push(part(lump(0.9, 1, 0.5, 0.35), { at: [2.4, 6.6, -0.7], color: PAL.ivy }));
  return merge(parts);
}

/** Knee-high root bound over broken masonry, one lane wide. Jump it. */
export function hurdle() {
  const parts = [];
  const curve = (dy, dz, r, wob) => {
    const pts = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      pts.push(new THREE.Vector3((t - 0.5) * (LANE + 0.3), dy + Math.sin(t * Math.PI) * 0.22 + (rnd() - 0.5) * wob, dz + (rnd() - 0.5) * wob));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, r, 6);
  };
  const ao = (x, y) => mix(0.35, 1, y / 0.55);
  parts.push(part(curve(0.52, 0, 0.21, 0.14), { color: PAL.bark, ao }));
  parts.push(part(curve(0.3, 0.3, 0.15, 0.2), { color: PAL.bark, ao }));
  parts.push(part(curve(0.26, -0.3, 0.13, 0.2), { color: PAL.bark, ao }));
  parts.push(part(box(0.72, 0.52, 0.6, 0.06), { at: [-0.62, 0.22, 0.06], rot: [0.1, 0.4, 0.12], ao, color: PAL.rust }));
  parts.push(part(box(0.6, 0.44, 0.52, 0.06), { at: [0.55, 0.19, -0.05], rot: [0, -0.5, -0.1], ao, color: PAL.rust }));
  parts.push(part(lump(0.26, 1, 0.5, 0.6), { at: [0.1, 0.78, 0], color: PAL.ivy }));
  return merge(parts);
}

/** Fallen column spanning the causeway at head height. Slide under it. */
export function beam() {
  const parts = [];
  const drum = (x, len, r, tilt) => {
    const g = new THREE.CylinderGeometry(r, r * 1.04, len, 12, 1);
    return part(g, { at: [x, 1.62, 0], rot: [0, 0, Math.PI / 2 + tilt], ao: (px, y, z, nx, ny) => mix(0.45, 1, (ny + 1) / 1.4), color: PAL.rust });
  };
  parts.push(drum(-2.55, 2.45, 0.46, 0.01), drum(-0.05, 2.5, 0.45, -0.015), drum(2.5, 2.5, 0.47, 0.02));
  for (const x of [-1.31, 1.24]) parts.push(part(new THREE.CylinderGeometry(0.52, 0.52, 0.16, 12), { at: [x, 1.62, 0], rot: [0, 0, Math.PI / 2], color: PAL.pale }));
  for (const s of [-1, 1]) {
    parts.push(part(box(0.62, 1.3, 0.95, 0.07), { at: [s * 3.62, 0.5, 0], rot: [0, s * 0.12, 0], ao: (x, y) => mix(0.4, 1, y / 0.8) }));
    parts.push(part(box(0.5, 0.9, 0.7, 0.07), { at: [s * 3.72, 1.6, 0.05], rot: [0, 0.2, 0.06], color: PAL.pale }));
  }
  for (let i = 0; i < 8; i++) {
    const len = 0.2 + rnd() * 0.32;
    parts.push(part(new THREE.ConeGeometry(0.07, len, 5), { at: [-3 + rnd() * 6, 1.24 - len / 2 + 0.05, (rnd() - 0.5) * 0.4], rot: [Math.PI, 0, 0], color: PAL.ivy }));
  }
  return merge(parts);
}

/** Shoulder-high broken shrine that fills a lane. Go around it. */
export function blocker() {
  const ao = (x, y) => mix(0.38, 1, y / 0.8);
  return merge([
    part(box(2.0, 0.5, 1.3, 0.07), { at: [0, 0.24, 0], ao, color: PAL.rust }),
    part(box(1.55, 1.15, 1.02, 0.08), { at: [0.03, 1.05, 0], rot: [0, 0.07, 0.02], ao: (x, y) => mix(0.5, 1, (y - 0.5) / 0.4), color: PAL.rust }),
    part(box(1.72, 0.26, 1.16, 0.06), { at: [0, 1.75, 0], rot: [0, 0.07, 0.03], ao: (x, y, z, nx, ny) => (ny < 0 ? 0.5 : 1), color: PAL.pale }),
    part(box(0.95, 0.95, 0.8, 0.08), { at: [-0.18, 2.3, 0], rot: [0.05, 0.4, 0.16], color: PAL.rust }),
    part(box(0.5, 0.34, 0.5, 0.06), { at: [0.72, 2.02, 0.15], rot: [0.2, 0.7, 0], color: PAL.stone }),
    part(new THREE.TorusGeometry(0.33, 0.075, 5, 14), { at: [0.03, 1.08, 0.53], color: PAL.pale }),
    part(lump(0.42, 1, 0.5, 0.5), { at: [0.35, 1.98, -0.2], color: PAL.ivy }),
  ]);
}

export function brazier() {
  return merge([
    part(box(0.7, 2.2, 0.7, 0.07), { at: [0, -0.9, 0], ao: (x, y) => mix(0.3, 0.9, (y + 2) / 2) }),
    part(box(0.5, 1.3, 0.5, 0.06), { at: [0, 0.82, 0], ao: (x, y) => mix(0.6, 1, y / 0.8), color: PAL.pale }),
    part(new THREE.CylinderGeometry(0.52, 0.22, 0.42, 10, 1), { at: [0, 1.66, 0], color: PAL.bronze }),
    part(new THREE.TorusGeometry(0.52, 0.055, 5, 14), { at: [0, 1.87, 0], rot: [Math.PI / 2, 0, 0], color: PAL.bronze }),
  ]);
}

/** Copper-leaved tree on its own spur of rock. */
export function tree() {
  const parts = [];
  parts.push(part(crag(2.3, 0.9, 15, 7, 4), { at: [0, -8.1, 0], color: PAL.dark, ao: (x, y) => mix(0.3, 0.95, (y + 8) / 7) }));
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.8, 0), new THREE.Vector3(0.18, 1, 0.1), new THREE.Vector3(-0.2, 2.5, 0), new THREE.Vector3(0.35, 4.2, 0.2),
  ]);
  parts.push(part(new THREE.TubeGeometry(curve, 6, 0.24, 6), { color: PAL.bark }));
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    const b = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.3 + i * 0.35, 0), new THREE.Vector3(Math.cos(a) * 1.0, 3.3 + i * 0.3, Math.sin(a)), new THREE.Vector3(Math.cos(a) * 1.9, 3.7 + i * 0.4, Math.sin(a) * 1.9)]);
    parts.push(part(new THREE.TubeGeometry(b, 3, 0.09, 4), { color: PAL.bark }));
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = i === 0 ? 0 : 0.9 + rnd() * 1.1;
    const y = 4 + rnd() * 1.7;
    parts.push(
      part(lump(0.8 + rnd() * 0.5, 1, 0.45, 0.72), {
        at: [Math.cos(a) * r, y, Math.sin(a) * r], color: i % 3 === 0 ? PAL.leafA : PAL.leafB, ao: (x, py) => mix(0.45, 1.15, (py - 3.2) / 2.6),
      }),
    );
  }
  return merge(parts);
}

/** Lone rock tower with the stub of a ruin on top: middle-distance scenery. */
export function stack() {
  return merge([
    part(crag(4.6, 2.4, 30, 9, 6), { at: [0, -13, 0], color: PAL.dark, ao: (x, y) => mix(0.35, 1, (y + 14) / 14) }),
    part(crag(2.6, 1.6, 9, 7, 3), { at: [4.2, -7, 1.4], color: PAL.dark, ao: (x, y) => mix(0.3, 0.9, (y + 10) / 8) }),
    part(box(3.4, 0.7, 3.4, 0.1), { at: [-0.3, 2.2, 0] }),
    part(box(0.8, 4.4, 0.8, 0.08), { at: [-1.4, 4.6, -1.1], color: PAL.pale }),
    part(box(0.8, 2.6, 0.8, 0.08), { at: [0.9, 3.7, -1.1] }),
    part(box(0.8, 5.2, 0.8, 0.08), { at: [-1.4, 5, 1.1] }),
    part(box(0.9, 0.7, 3.2, 0.08), { at: [-1.4, 7.6, 0], rot: [0.12, 0, 0], color: PAL.pale }),
    part(lump(1.5, 1, 0.5, 0.45), { at: [1.8, 2.4, 1.4], color: PAL.leafA }),
  ]);
}

/** End wall behind every corner. */
export function endWall() {
  const ao = (x, y) => mix(0.42, 1, y / 0.7);
  const parts = [part(box(7.6, 1.15, 0.8, 0.08), { at: [0, 0.5, 0], ao })];
  for (let i = 0; i < 4; i++) parts.push(part(box(1.78, 0.7, 0.72, 0.07), { at: [-2.8 + i * 1.87, 1.44, 0], rot: [0, (rnd() - 0.5) * 0.08, 0], color: i % 2 ? PAL.pale : PAL.stone }));
  parts.push(part(box(7.2, 2.6, 0.7, 0.05), { at: [0, -1.3, 0], ao: () => 0.55 }));
  parts.push(part(lump(0.6, 1, 0.5, 0.4), { at: [-1.7, 1.85, 0], color: PAL.ivy }));
  return merge(parts);
}

/** Eight-sided coin with a raised lozenge on each face. */
export function coin() {
  const gold = [1, 0.62, 0.16];
  const deep = [0.8, 0.4, 0.07];
  const side = [Math.PI / 2, 0, 0];
  return merge([
    part(new THREE.CylinderGeometry(0.35, 0.35, 0.055, 8, 1), { rot: side, color: deep }),
    part(new THREE.TorusGeometry(0.33, 0.045, 5, 8), { rot: [0, 0, Math.PI / 8], color: gold }),
    part(new THREE.OctahedronGeometry(0.17), { scale: [0.8, 1.15, 0.36], color: gold }),
  ]);
}

/** All four relic shapes in one geometry; the shader keeps the one matching the instance. */
export function relic() {
  const parts = [];
  const add = (shape, geo, o) => parts.push(part(geo, { ...o, shape }));
  add(-1, new THREE.TorusGeometry(0.62, 0.035, 5, 28), { color: [0.9, 0.7, 0.4], glow: 0.5 }); // common ring
  const red = [1, 0.22, 0.14];
  add(0, new THREE.TorusGeometry(0.27, 0.1, 8, 14, Math.PI), { at: [0, 0.03, 0], color: red, glow: 1.5 });
  for (const s of [-1, 1]) {
    add(0, new THREE.CylinderGeometry(0.1, 0.1, 0.2, 8), { at: [s * 0.27, -0.07, 0], color: red, glow: 1.5 });
    add(0, new THREE.CylinderGeometry(0.105, 0.105, 0.13, 8), { at: [s * 0.27, -0.235, 0], color: [1, 0.95, 0.9], glow: 1.2 });
  }
  const teal = [0.14, 0.95, 0.8];
  add(1, new THREE.CylinderGeometry(0.36, 0.05, 0.5, 6, 1), { scale: [1, 1, 0.42], color: teal, glow: 1.4 });
  add(1, new THREE.OctahedronGeometry(0.17), { at: [0, 0.06, 0.1], color: [0.8, 1, 0.95], glow: 1.6 });
  const violet = [0.5, 0.28, 1];
  for (let i = 0; i < 3; i++) add(2, new THREE.ConeGeometry(0.24, 0.32, 4), { at: [0, -0.26 + i * 0.24, 0], scale: [1, 1, 0.5], color: violet, glow: 1.8 });
  const gold = [1, 0.66, 0.14];
  for (let i = 0; i < 3; i++) add(3, new THREE.CylinderGeometry(0.24, 0.24, 0.075, 8), { at: [(i - 1) * 0.1, -0.2 + i * 0.2, 0], rot: [0.5, 0, 0], color: gold, glow: 1.3 });
  return merge(parts);
}

export function shaftCone() {
  const g = new THREE.CylinderGeometry(0.75, 1.9, 15, 14, 1, true);
  g.translate(0, 7.3, 0);
  return g;
}

export const flamePlane = () => new THREE.PlaneGeometry(1.1, 1.7).translate(0, 0.15, 0);
export const blobPlane = () => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
