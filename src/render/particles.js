import * as THREE from 'three';
import { shared } from './materials.js';

const CAP = 1200;
const AMBIENT = 170;
const STRIDE = 16;

/**
 * Every particle in the game in one instanced draw. The CPU writes a birth
 * record into a ring; position, drag, gravity, size and fade are all evaluated
 * in the vertex shader. Premultiplied blending lets glowing sparks and opaque
 * dust share the draw. The first AMBIENT slots are sunbeam motes that wrap
 * around the camera forever.
 */
export class Particles {
  constructor(scene) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new Float32Array(CAP * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('a0', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0)); // position, birth
    g.setAttribute('a1', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4)); // velocity, life
    g.setAttribute('a2', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8)); // colour, size
    g.setAttribute('a3', new THREE.InterleavedBufferAttribute(this.buffer, 4, 12)); // gravity, drag, glow, growth
    g.instanceCount = CAP;

    const mat = new THREE.ShaderMaterial({
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec4 a0, a1, a2, a3;
        uniform float uTime; uniform vec3 uSunFog;
        varying vec2 vUv; varying vec4 vCol; varying float vGlow;
        void main() {
          vUv = position.xy;
          float size = a2.w;
          vec3 p; float fade;
          if (a1.w < 0.0) {
            vec3 box = vec3(26.0, 9.0, 26.0);
            vec3 q = a0.xyz * box + a1.xyz * uTime;
            q.xz += sin(uTime * 0.6 + a0.zx * 40.0) * 0.4;
            p = cameraPosition + mod(q - cameraPosition, box) - box * 0.5;
            float d = distance(p, cameraPosition);
            fade = smoothstep(0.8, 3.0, d) * smoothstep(13.0, 8.0, d) * (0.5 + 0.5 * sin(uTime * 1.7 + a0.x * 90.0));
            vCol = vec4(uSunFog * a2.rgb, fade);
          } else {
            float t = uTime - a0.w;
            float k = t / a1.w;
            if (t < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            float move = a3.y > 0.01 ? (1.0 - exp(-a3.y * t)) / a3.y : t;
            p = a0.xyz + a1.xyz * move;
            p.y += 0.5 * a3.x * t * t;
            if (a3.x < -1.0 && a0.y > -0.5) p.y = max(p.y, 0.04);
            size *= mix(1.0, a3.w, k);
            fade = (1.0 - k) * smoothstep(0.0, 0.06, k);
            vCol = vec4(a2.rgb, fade);
          }
          vGlow = a3.z;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          mv.xy += position.xy * size;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec2 vUv; varying vec4 vCol; varying float vGlow;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float soft = 1.0 - r;
          float a = mix(soft * soft * 0.5, soft * soft * (0.6 + soft), vGlow) * vCol.a;
          gl_FragColor = vec4(vCol.rgb * a, a * (1.0 - vGlow));
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    scene.add(this.mesh);

    const rnd = Math.random;
    for (let i = 0; i < CAP; i++) {
      const o = i * STRIDE;
      this.data[o + 3] = -1000;
      this.data[o + 7] = 0.001;
      if (i < AMBIENT) {
        this.data.set([rnd(), rnd(), rnd(), 0, (rnd() - 0.5) * 0.5, -0.08 - rnd() * 0.12, (rnd() - 0.5) * 0.5, -1, 1.1, 1.05, 1, 0.012 + rnd() * 0.022, 0, 0, 1, 1], o);
      }
    }
    this.next = AMBIENT;
    this.lo = 0;
    this.hi = CAP - 1;
    this.range = { start: 0, count: 0 };
    this.buffer.onUpload(() => {
      this.lo = CAP;
      this.hi = -1;
    });
  }

  emit(x, y, z, vx, vy, vz, life, r, g, b, size, gravity, drag, glow, growth) {
    const i = this.next;
    this.next = i + 1 === CAP ? AMBIENT : i + 1;
    const d = this.data;
    let o = i * STRIDE;
    d[o++] = x; d[o++] = y; d[o++] = z; d[o++] = shared.uTime.value;
    d[o++] = vx; d[o++] = vy; d[o++] = vz; d[o++] = life;
    d[o++] = r; d[o++] = g; d[o++] = b; d[o++] = size;
    d[o++] = gravity; d[o++] = drag; d[o++] = glow; d[o] = growth;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }

  flush() {
    if (this.hi < this.lo) return;
    this.range.start = this.lo * STRIDE;
    this.range.count = (this.hi - this.lo + 1) * STRIDE;
    this.buffer.updateRanges.length = 0;
    this.buffer.updateRanges.push(this.range);
    this.buffer.needsUpdate = true;
  }

  // Effects. `n` is the particle count.
  dust(x, y, z, n, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const s = (0.4 + Math.random()) * power;
      this.emit(x, y + 0.08, z, Math.cos(a) * s, 0.4 + Math.random() * power * 0.5, Math.sin(a) * s, 0.45 + Math.random() * 0.4, 0.42, 0.36, 0.29, 0.13 + Math.random() * 0.16, 0.3, 3.5, 0, 3);
    }
  }

  coin(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const s = 1 + Math.random() * 2.6;
      this.emit(x, y, z, Math.cos(a) * s, 1.4 + Math.random() * 3, Math.sin(a) * s, 0.35 + Math.random() * 0.35, 4.2, 2.1, 0.45, 0.035 + Math.random() * 0.045, -9, 1.2, 1, 0.2);
    }
  }

  embers(x, y, z, n, spread, rise, hot) {
    for (let i = 0; i < n; i++) {
      this.emit(
        x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread * 0.6, z + (Math.random() - 0.5) * spread,
        (Math.random() - 0.5) * 1.6, rise * (0.4 + Math.random()), (Math.random() - 0.5) * 1.6,
        0.6 + Math.random() * 0.9, 3.8 * hot, 1.05 * hot, 0.18 * hot, 0.018 + Math.random() * 0.03, 0.6, 0.8, 1, 0.3,
      );
    }
  }

  burst(x, y, z, n, r, g, b, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const u = Math.random() * 2 - 1;
      const q = Math.sqrt(1 - u * u);
      const s = power * (0.4 + Math.random() * 0.8);
      this.emit(x, y, z, Math.cos(a) * q * s, u * s + power * 0.25, Math.sin(a) * q * s, 0.4 + Math.random() * 0.6, r, g, b, 0.04 + Math.random() * 0.06, -5, 2.2, 1, 0.2);
    }
  }

  rubble(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      this.emit(x + (Math.random() - 0.5) * 2, y + Math.random() * 1.6, z + (Math.random() - 0.5), (Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7, 0.7 + Math.random() * 0.6, 0.3, 0.27, 0.23, 0.08 + Math.random() * 0.13, -14, 0.8, 0, 1);
    }
  }
}
