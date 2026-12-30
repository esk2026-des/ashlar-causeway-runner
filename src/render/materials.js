import * as THREE from 'three';
import { stoneMaps, metalMaps, cloudNoise } from './textures.js';

/**
 * Depth materials for the shadow pass, one per vertex path. Three.js would
 * otherwise share a single one between instanced and skinned meshes and redo
 * its program lookup, with garbage, at every switch.
 */
const depth = () => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
export const shadowDepth = { instanced: depth(), skinned: depth() };

/** Uniforms shared by every world material, updated once per frame. */
export const shared = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunFog: { value: new THREE.Color() },
  uShaft: { value: 0.5 },
  uGlowGain: { value: 1 },
};

/**
 * Adds the shared world features to a built-in material:
 *  - height fog plus sun-tinted in-scattering
 *  - distant pieces rising out of the clouds, so new track never pops in
 * and, by option: moss, per-vertex glow, Fresnel rim light, coin spin, foliage sway.
 */
export function worldMaterial(mat, opts = {}) {
  const { moss = 0, glow = false, rim = null, spin = false, sway = false, shapes = false } = opts;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    if (rim) {
      s.uniforms.uRimColor = rim.color;
      s.uniforms.uRimStrength = rim.strength;
      s.uniforms.uRimPower = rim.power;
    }
    const moving = spin || shapes;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        varying vec3 vWPos;
        ${moss ? 'varying float vUp;' : ''}
        ${glow ? 'attribute float aGlow; varying float vGlow;' : ''}
        ${shapes ? 'attribute float aShape; attribute float aType;' : ''}
        ${moving ? `vec3 turnY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }` : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        ${moving ? `float spinA = uTime * ${spin ? '3.6' : '1.8'} + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.35;
          objectNormal = turnY(objectNormal, spinA);` : ''}
        ${moss ? `vUp = objectNormal.y;
          #ifdef USE_INSTANCING
            vUp = normalize(mat3(instanceMatrix) * objectNormal).y;
          #endif` : ''}
        ${glow ? 'vGlow = aGlow;' : ''}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #if defined(USE_INSTANCING) && defined(USE_MAP)
          vec2 uvShift = fract(instanceMatrix[3].xz * 0.173 + instanceMatrix[3].zx * 0.071);
          vMapUv += uvShift; vNormalMapUv += uvShift; vRoughnessMapUv += uvShift;
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${moving ? 'transformed = turnY(transformed, spinA); transformed.y += sin(uTime * 2.4 + instanceMatrix[3].x + instanceMatrix[3].z) * 0.06;' : ''}
        ${shapes ? 'if (abs(aShape - aType) > 0.5 && aShape > -0.5) transformed = vec3(0.0);' : ''}
        ${sway ? `float sw = sin(uTime * 1.3 + instanceMatrix[3].x * 0.7 + position.y * 0.6) * 0.035 * max(position.y - 1.0, 0.0);
          transformed.x += sw; transformed.z += sw * 0.6;` : ''}`)
      .replace('#include <project_vertex>', `
        vec4 wPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wPos = instanceMatrix * wPos;
          vec3 pieceAt = instanceMatrix[3].xyz;
        #else
          vec3 pieceAt = modelMatrix[3].xyz;
        #endif
        wPos = modelMatrix * wPos;
        float far = smoothstep(105.0, 172.0, distance(pieceAt.xz, cameraPosition.xz));
        wPos.y -= far * far * 26.0;
        vWPos = wPos.xyz;
        vec4 mvPosition = viewMatrix * wPos;
        gl_Position = projectionMatrix * mvPosition;`);

    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDir; uniform vec3 uSunFog; uniform float uGlowGain;
        varying vec3 vWPos;
        ${moss ? 'varying float vUp;' : ''}
        ${glow ? 'varying float vGlow;' : ''}
        ${rim ? 'uniform vec3 uRimColor; uniform float uRimStrength; uniform float uRimPower;' : ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${moss ? `float growth = texture2D(roughnessMap, vRoughnessMapUv * 0.7).r;
          float mossAmt = smoothstep(0.5, 0.66, growth + (vUp - 0.55) * 0.16 + ${(moss - 0.5).toFixed(3)} * 0.3) * smoothstep(-0.35, 0.4, vUp);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.19, 0.105) * (0.5 + growth), mossAmt * 0.85);` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${glow ? 'totalEmissiveRadiance += vColor.rgb * vGlow * uGlowGain;' : ''}
        ${rim ? `float fresnel = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uRimPower);
          totalEmissiveRadiance += uRimColor * fresnel * uRimStrength;` : ''}`)
      .replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          vec3 toFrag = vWPos - cameraPosition;
          float fogDist = length(toFrag);
          float fogAmt = 1.0 - exp(-fogDensity * fogDensity * fogDist * fogDist);
          fogAmt = max(fogAmt, smoothstep(-2.5, -15.0, vWPos.y) * 0.92);
          float toSun = max(dot(toFrag / fogDist, uSunDir), 0.0);
          vec3 fogTint = mix(fogColor, uSunFog, pow(toSun, 5.0) * 0.75);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogTint, fogAmt);
        #endif`);
  };
  const key = JSON.stringify({ moss, glow, rim: !!rim, spin, sway, shapes });
  mat.customProgramCacheKey = () => key;
  return mat;
}

export const rimUniforms = (color, strength, power) => ({
  color: { value: new THREE.Color(color) },
  strength: { value: strength },
  power: { value: power },
});

export function createMaterials(anisotropy, envMap) {
  const stone = stoneMaps(anisotropy);
  const metal = metalMaps();
  const noise = cloudNoise();
  const stoneMat = (moss) =>
    worldMaterial(
      new THREE.MeshStandardMaterial({ ...stone, vertexColors: true, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.9, 0.9) }),
      { moss },
    );

  const fxUniforms = { uNoise: { value: noise }, ...shared };

  return {
    paving: stoneMat(0.36),
    stone: stoneMat(0.6),
    foliage: worldMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), { sway: true }),
    coin: worldMaterial(
      new THREE.MeshStandardMaterial({ ...metal, vertexColors: true, metalness: 1, roughness: 0.55, envMap, envMapIntensity: 1.25, emissive: 0xff8a1c, emissiveIntensity: 0.5 }),
      { spin: true },
    ),
    relic: worldMaterial(
      new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.3, envMap }),
      { shapes: true, glow: true },
    ),

    // Camera-facing flame, one instance per brazier.
    flame: new THREE.ShaderMaterial({
      uniforms: fxUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vFade;
        void main() {
          vUv = uv;
          vec4 o = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float size = length(instanceMatrix[0].xyz);
          vSeed = fract(o.x * 0.37 + o.z * 0.71);
          vec3 toCam = normalize(vec3(cameraPosition.x - o.x, 0.0, cameraPosition.z - o.z));
          vec3 side = vec3(toCam.z, 0.0, -toCam.x);
          float d = distance(o.xz, cameraPosition.xz);
          vFade = 1.0 - smoothstep(75.0, 125.0, d);
          vec3 p = o.xyz + (side * position.x + vec3(0.0, position.y + 0.5, 0.0)) * size;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uNoise; uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vFade;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float n = texture2D(uNoise, vec2(vUv.x * 0.45 + vSeed, vUv.y * 0.4 - uTime * 0.75 + vSeed)).g - 0.5;
          float h = vUv.y;
          p.x += n * 1.5 * h;
          float w = mix(0.62, 0.05, pow(h, 0.75));
          float body = smoothstep(w, w * 0.25, abs(p.x)) * smoothstep(0.0, 0.1, h) * smoothstep(1.0, 0.45, h + n * 0.5);
          vec3 c = mix(vec3(2.6, 0.5, 0.06), vec3(5.2, 2.7, 0.75), body * (1.0 - h * 0.7));
          gl_FragColor = vec4(c * body * vFade, 1.0);
        }`,
    }),

    // God rays. Each shaft is sheared along the live sun direction in the vertex shader.
    shaft: new THREE.ShaderMaterial({
      uniforms: fxUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform vec3 uSunDir; varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying float vFade;
        void main() {
          vUv = uv;
          vec4 w = instanceMatrix * vec4(position, 1.0);
          vec2 lean = uSunDir.xz / max(uSunDir.y, 0.42);
          w.xz += lean * w.y;
          vN = normalize(mat3(instanceMatrix) * normal);
          vW = w.xyz;
          float d = distance(w.xz, cameraPosition.xz);
          vFade = smoothstep(3.0, 13.0, d) * (1.0 - smoothstep(70.0, 120.0, d));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform sampler2D uNoise; uniform float uTime; uniform vec3 uSunFog; uniform float uShaft;
        varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying float vFade;
        void main() {
          vec3 v = normalize(cameraPosition - vW);
          float edge = pow(abs(dot(normalize(vN), v)), 2.2);
          float dust = 0.55 + 0.9 * texture2D(uNoise, vW.xz * 0.05 + vec2(vW.y * 0.04, uTime * 0.02)).r;
          float len = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          gl_FragColor = vec4(uSunFog * edge * dust * len * vFade * uShaft * 0.34, 1.0);
        }`,
    }),

    // Contact shadows: soft dark discs that ground anything touching the floor.
    blob: new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: `
        varying vec2 vUv; varying float vFade;
        void main() {
          vUv = uv;
          vec4 w = instanceMatrix * vec4(position, 1.0);
          vFade = 1.0 - smoothstep(60.0, 100.0, distance(w.xz, cameraPosition.xz));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        varying vec2 vUv; varying float vFade;
        void main() {
          float r = length(vUv * 2.0 - 1.0);
          float a = smoothstep(1.0, 0.1, r);
          gl_FragColor = vec4(0.012, 0.016, 0.022, a * a * 0.66 * vFade);
        }`,
    }),

    shield: new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uPower: { value: 0 }, uHit: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          vP = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalMatrix * normal; vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uTime; uniform float uPower; uniform float uHit;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float bands = smoothstep(0.86, 1.0, sin(vP.y * 13.0 - uTime * 5.0) * 0.5 + 0.5);
          float ribs = smoothstep(0.94, 1.0, cos(atan(vP.x, vP.z) * 8.0 + uTime));
          float a = pow(f, 3.2) * 1.5 + (bands * 0.16 + ribs * 0.14) * f + uHit * 0.9;
          gl_FragColor = vec4(vec3(0.16, 1.15, 0.98) * a * uPower, 1.0);
        }`,
    }),
  };
}
