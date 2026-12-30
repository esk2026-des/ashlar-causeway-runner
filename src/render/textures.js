import * as THREE from 'three';

/** Procedural, tileable PBR maps. Each set is generated once and cached. */
const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Value noise that repeats every `period` cells. */
function noise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const m = (n) => ((n % period) + period) % period;
  const a = hash(m(xi), m(yi), seed);
  const b = hash(m(xi + 1), m(yi), seed);
  const c = hash(m(xi), m(yi + 1), seed);
  const d = hash(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(u, v, base, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let f = base;
  for (let i = 0; i < octaves; i++) {
    sum += noise(u * f, v * f, f, seed + i) * amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / (1 - 0.5 ** octaves);
}

/** Distance to the nearest border between tileable Voronoi cells: used for cracks. */
function crack(u, v, cells, seed) {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  const m = (n) => ((n % cells) + cells) % cells;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const px = xi + i + hash(m(xi + i), m(yi + j), seed);
      const py = yi + j + hash(m(xi + i), m(yi + j), seed + 7);
      const d = Math.hypot(px - x, py - y);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
  }
  return d2 - d1;
}

function toTexture(canvas, srgb, anisotropy) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function paint(size, fn) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const px = [0, 0, 0];
  for (let y = 0, o = 0; y < size; y++) {
    for (let x = 0; x < size; x++, o += 4) {
      fn(x, y, px);
      img.data[o] = px[0] * 255;
      img.data[o + 1] = px[1] * 255;
      img.data[o + 2] = px[2] * 255;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function normalFrom(height, size, strength) {
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  return paint(size, (x, y, out) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength; // canvas y runs down, texture v runs up
    const l = 1 / Math.hypot(dx, dy, 1);
    out[0] = dx * l * 0.5 + 0.5;
    out[1] = dy * l * 0.5 + 0.5;
    out[2] = l * 0.5 + 0.5;
  });
}

/**
 * Weathered stone.
 * map: albedo. normalMap: cracks, pits and chisel marks.
 * roughnessMap: G = roughness, R = moss growth noise read by the stone shader.
 */
export function stoneMaps(anisotropy) {
  return once('stone', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const line = new Float32Array(S * S);
    const grain = new Float32Array(S * S);
    for (let y = 0, i = 0; y < S; y++) {
      for (let x = 0; x < S; x++, i++) {
        const u = x / S;
        const v = y / S;
        const wu = u + (fbm(u, v, 4, 3, 31) - 0.5) * 0.09;
        const wv = v + (fbm(u, v, 4, 3, 47) - 0.5) * 0.09;
        const broad = fbm(u, v, 5, 5, 3);
        // Cracks fade in and out so they do not read as a net.
        const presence = Math.max(0, fbm(u, v, 3, 2, 90) - 0.42) * 3.2;
        const c = Math.max(0, 1 - crack(wu, wv, 4, 11) / 0.045) * Math.min(1, presence);
        const pits = Math.max(0, noise(u * 64, v * 64, 64, 5) - 0.72) * 2.4;
        const chisel = noise(u * 10, v * 90, 90, 17) * 0.09;
        line[i] = c;
        grain[i] = broad;
        h[i] = broad * 0.75 + chisel - c * 0.55 - pits * 0.22 + noise(u * 128, v * 128, 128, 8) * 0.06;
      }
    }
    const map = paint(S, (x, y, o) => {
      const i = y * S + x;
      const t = 0.66 + (grain[i] - 0.5) * 0.55 - line[i] * 0.34 + (hash(x, y, 2) - 0.5) * 0.05;
      const warm = fbm(x / S, y / S, 3, 3, 60) - 0.5;
      o[0] = t * (1 + warm * 0.16);
      o[1] = t * 0.965;
      o[2] = t * (0.91 - warm * 0.18);
    });
    const rough = paint(S, (x, y, o) => {
      const i = y * S + x;
      o[0] = fbm(x / S, y / S, 6, 5, 71);
      o[1] = Math.min(1, 0.78 + (grain[i] - 0.5) * 0.5 + line[i] * 0.2);
      o[2] = 0;
    });
    return {
      map: toTexture(map, true, anisotropy),
      normalMap: toTexture(normalFrom(h, S, 7), false, anisotropy),
      roughnessMap: toTexture(rough, false, anisotropy),
    };
  });
}

/** Struck metal: fine scratches for coins and relic frames. */
export function metalMaps() {
  return once('metal', () => {
    const S = 128;
    const h = new Float32Array(S * S);
    for (let y = 0, i = 0; y < S; y++) {
      for (let x = 0; x < S; x++, i++) h[i] = fbm(x / S, y / S, 6, 4, 21) + noise((x / S) * 6, (y / S) * 60, 60, 4) * 0.2;
    }
    const rough = paint(S, (x, y, o) => {
      o[0] = 1;
      o[1] = 0.35 + h[y * S + x] * 0.5;
      o[2] = 1;
    });
    return { normalMap: toTexture(normalFrom(h, S, 1.6), false, 2), roughnessMap: toTexture(rough, false, 2) };
  });
}

/** Soft tileable noise used by the sky, the cloud sea and the light shafts. */
export function cloudNoise() {
  return once('cloud', () => {
    const S = 256;
    const c = paint(S, (x, y, o) => {
      o[0] = fbm(x / S, y / S, 4, 6, 12);
      o[1] = fbm(x / S, y / S, 9, 5, 44);
      o[2] = fbm(x / S, y / S, 3, 2, 77);
    });
    return toTexture(c, false, 1);
  });
}
