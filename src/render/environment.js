import * as THREE from 'three';
import { shared } from './materials.js';
import { cloudNoise } from './textures.js';
import { damp } from '../config.js';

const SHADOW_HALF = 23;
const SHADOW_SIZE = 2048;

/** A small studio-like scene baked to a PMREM so gold and relics have something to reflect. */
export function bakeReflections(renderer) {
  const scene = new THREE.Scene();
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(20, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vP; void main(){
          vec3 d = normalize(vP);
          vec3 c = mix(vec3(1.1, 0.62, 0.3), vec3(0.16, 0.3, 0.45), smoothstep(0.0, 0.7, d.y));
          c = mix(c, vec3(0.1, 0.07, 0.06), smoothstep(0.02, -0.25, d.y));
          c += vec3(16.0, 10.0, 5.0) * smoothstep(0.95, 0.985, dot(d, normalize(vec3(0.5, 0.45, -0.7))));
          c += vec3(2.0, 2.6, 3.0) * smoothstep(0.8, 0.95, dot(d, normalize(vec3(-0.8, 0.4, 0.4))));
          gl_FragColor = vec4(c, 1.0); }`,
      }),
    ),
  );
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  return rt.texture;
}

/** Sky, cloud sea, sun, ambient light and torch light, all driven by the Mood track. */
export class Environment {
  constructor(scene) {
    this.scene = scene;
    scene.fog = new THREE.FogExp2(0xffffff, 0.011);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -SHADOW_HALF;
    c.right = c.top = SHADOW_HALF;
    c.near = 1;
    c.far = 110;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 2.5;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    this.torches = [0, 1].map(() => {
      const l = new THREE.PointLight(0xffa35c, 0, 17, 1.7);
      l.position.y = -50;
      scene.add(l);
      return l;
    });
    scene.add(this.sun, this.sun.target, this.hemi);

    this.uniforms = {
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: scene.fog.color },
      uStars: { value: 0 },
      uNoise: { value: cloudNoise() },
      ...shared,
    };

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 vD;
          void main() {
            vD = position;
            vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * 100.0, 1.0);
            gl_Position = p.xyww; // at the far plane, so only uncovered pixels are shaded
          }`,
        fragmentShader: `
          uniform vec3 uZenith, uHorizon, uSunFog, uSunDir; uniform float uStars, uTime; uniform sampler2D uNoise;
          varying vec3 vD;
          float star(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p) - 0.5;
            float h = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
            return step(0.985, h) * smoothstep(0.22, 0.0, length(f)) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 900.0));
          }
          void main() {
            vec3 d = normalize(vD);
            float up = max(d.y, 0.0);
            vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-up * 4.2));
            float s = max(dot(d, uSunDir), 0.0);
            c = mix(c, uSunFog, pow(s, 5.0) * 0.75 * exp(-up * 1.4));
            vec2 q = d.xz / (up + 0.16);
            float n = texture2D(uNoise, q * 0.045 + uTime * 0.0012).r * 0.65 + texture2D(uNoise, q * vec2(0.05, 0.16) - uTime * 0.002).g * 0.35;
            float cloud = smoothstep(0.5, 0.74, n) * smoothstep(0.02, 0.2, up);
            c = mix(c, mix(uHorizon, uSunFog, 0.35 + s * 0.5) * 1.05, cloud * 0.62);
            c += uSunFog * (smoothstep(0.9990, 0.9996, s) * 7.0 + pow(s, 260.0) * 1.1) * (1.0 - cloud * 0.6);
            c += vec3(0.75, 0.88, 1.0) * star(q * 26.0) * uStars * (1.0 - cloud) * smoothstep(0.05, 0.3, up);
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 5;

    this.sea = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `
          uniform vec3 uZenith, uHorizon, uSunFog, uSunDir; uniform float uTime; uniform sampler2D uNoise; varying vec3 vW;
          void main() {
            vec2 p = vW.xz * 0.0065;
            float a = texture2D(uNoise, p + uTime * 0.0035).r;
            float b = texture2D(uNoise, p * 2.7 - uTime * 0.006).g;
            float h = a * 0.7 + b * 0.3;
            float lit = texture2D(uNoise, p + uTime * 0.0035 + uSunDir.xz * 0.018).r;
            vec3 shade = mix(uZenith, uHorizon, 0.45);
            vec3 c = mix(shade * 0.75, mix(uHorizon, uSunFog, 0.4) * 1.1, smoothstep(0.32, 0.72, h + (a - lit) * 1.6));
            vec3 v = vW - cameraPosition; float d = length(v);
            float s = max(dot(v / d, uSunDir), 0.0);
            vec3 f = mix(uHorizon, uSunFog, pow(s, 5.0) * 0.75);
            gl_FragColor = vec4(mix(c, f, 1.0 - exp(-d * d * 0.00006)), 1.0);
          }`,
      }),
    );
    this.sea.position.y = -15;
    this.sea.frustumCulled = false;
    this.sea.renderOrder = 4;
    scene.add(this.sky, this.sea);

    this.indoor = 0; // 0 in the open, 1 inside a tunnel
    this.torchGain = 1;
    this.hemiBase = 1;
    this.flicker = 0;
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._c = new THREE.Vector3();
  }

  /** Applies one sampled frame of the Theatre.js Mood object. */
  applyMood(m) {
    const srgb = THREE.SRGBColorSpace;
    this.sun.color.setRGB(m.sun.r, m.sun.g, m.sun.b, srgb);
    this.sun.intensity = m.sunIntensity;
    this.uniforms.uZenith.value.setRGB(m.zenith.r, m.zenith.g, m.zenith.b, srgb);
    this.scene.fog.color.setRGB(m.horizon.r, m.horizon.g, m.horizon.b, srgb);
    shared.uSunFog.value.setRGB(m.haze.r, m.haze.g, m.haze.b, srgb);
    this.hemi.color.setRGB(m.ambientSky.r, m.ambientSky.g, m.ambientSky.b, srgb);
    this.hemi.groundColor.setRGB(m.ambientGround.r, m.ambientGround.g, m.ambientGround.b, srgb);
    this.hemiBase = m.ambient;
    this.scene.fog.density = m.fogDensity;
    shared.uShaft.value = m.shafts;
    this.uniforms.uStars.value = m.stars;
    this.torchGain = m.torches;
    const e = THREE.MathUtils.degToRad(m.sunElevation);
    const a = THREE.MathUtils.degToRad(m.sunAzimuth);
    shared.uSunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
  }

  /** Keeps the tight shadow box on the runner, snapped to whole texels so edges do not crawl. */
  follow(focus, forward, camera, dt) {
    const dir = shared.uSunDir.value;
    const c = this._c.copy(focus).addScaledVector(forward, 13);
    c.y = 0;
    this._right.set(-dir.z, 0, dir.x).normalize();
    this._up.crossVectors(dir, this._right);
    const texel = (SHADOW_HALF * 2) / SHADOW_SIZE;
    const r = c.dot(this._right);
    const u = c.dot(this._up);
    c.addScaledVector(this._right, Math.round(r / texel) * texel - r);
    c.addScaledVector(this._up, Math.round(u / texel) * texel - u);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(dir, 55);

    this.sea.position.x = camera.position.x;
    this.sea.position.z = camera.position.z;
    this.hemi.intensity = this.hemiBase * (1 - this.indoor * 0.72);
    this.flicker += dt;
  }

  /** Two real lights stand in for all braziers: they glide to whichever pair is nearest ahead. */
  setTorch(i, x, y, z, dt) {
    const l = this.torches[i];
    const jump = Math.abs(l.position.x - x) + Math.abs(l.position.z - z) > 0.5;
    const flick = 0.86 + 0.14 * Math.sin(this.flicker * 11 + i * 2) * Math.sin(this.flicker * 7.3 + i);
    const target = jump ? 0 : 40 * (this.torchGain + this.indoor * 0.45) * flick;
    l.intensity = damp(l.intensity, target, jump ? 22 : 9, dt);
    if (jump && l.intensity < 2) l.position.set(x, y, z);
  }
}
