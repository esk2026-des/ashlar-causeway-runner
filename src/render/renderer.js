import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';

/**
 * UnrealBloomPass at half resolution that stops before its additive blend.
 * The final pass adds the bloom texture itself, which saves a full-screen draw
 * and a second multisample resolve.
 */
class HalfBloomPass extends UnrealBloomPass {
  setSize(w, h) {
    super.setSize(w / 2, h / 2);
  }

  get texture() {
    return this.renderTargetsHorizontal[0].texture;
  }

  draw(renderer, material, target) {
    this._fsQuad.material = material;
    renderer.setRenderTarget(target);
    this._fsQuad.render(renderer);
  }

  render(renderer, _write, read) {
    const auto = renderer.autoClear;
    renderer.autoClear = false; // every draw covers its whole target
    this.highPassUniforms.tDiffuse.value = read.texture;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    this.draw(renderer, this.materialHighPassFilter, this.renderTargetBright);
    let input = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i];
      m.uniforms.colorTexture.value = input.texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      this.draw(renderer, m, this.renderTargetsHorizontal[i]);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      this.draw(renderer, m, this.renderTargetsVertical[i]);
      input = this.renderTargetsVertical[i];
    }
    const c = this.compositeMaterial.uniforms;
    c.bloomStrength.value = this.strength;
    c.bloomRadius.value = this.radius;
    this.draw(renderer, this.compositeMaterial, this.renderTargetsHorizontal[0]);
    renderer.autoClear = auto;
  }
}

/**
 * BokehPass that reads the depth the main pass already wrote. The stock pass
 * renders the whole scene a second time to get it.
 */
class SharedDepthBokehPass extends BokehPass {
  constructor(scene, camera, params) {
    super(scene, camera, params);
    this.materialBokeh.defines.DEPTH_PACKING = 0;
    this._renderTargetDepth.dispose();
  }

  setSize(w, h) {
    this.uniforms.aspect.value = w / h;
  }

  render(renderer, write, read) {
    this.uniforms.tColor.value = read.texture;
    this.uniforms.tDepth.value = read.depthTexture;
    this.uniforms.nearClip.value = this.camera.near;
    this.uniforms.farClip.value = this.camera.far;
    renderer.setRenderTarget(write);
    this._fsQuad.render(renderer);
  }
}

const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null },
    uAberration: { value: 0 },
    uVignette: { value: 0.9 },
    uRush: { value: 0 },
    uTime: { value: 0 },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uFade: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tBloom;
    uniform float uAberration, uVignette, uRush, uTime, uFade; uniform vec3 uFlash;
    varying vec2 vUv;
    #include <common>
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 split = c * r2 * uAberration;
      vec3 col = vec3(texture2D(tDiffuse, vUv + split).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - split).b);
      if (uRush > 0.01) {
        // Radial streak, strongest at the frame edge.
        vec3 sum = col; vec2 pull = c * smoothstep(0.02, 0.3, r2) * 0.045 * uRush;
        for (int i = 1; i <= 5; i++) sum += texture2D(tDiffuse, vUv - pull * float(i)).rgb;
        col = sum / 6.0;
        float ray = fract(sin(floor(atan(c.y, c.x) * 42.0) * 91.7) * 437.5);
        float run = smoothstep(0.93, 1.0, ray) * smoothstep(0.1, 0.35, r2) * (0.5 + 0.5 * sin(uTime * 38.0 + ray * 300.0));
        col += vec3(0.42, 0.34, 0.85) * run * uRush * 0.6;
      }
      col += texture2D(tBloom, vUv).rgb;
      col *= 1.0 - smoothstep(0.12, 0.62, r2 * uVignette * 1.3) * 0.72;
      col += uFlash * (0.25 + r2 * 2.0);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.02, 0.024, 0.032), uFade);
      gl_FragColor.rgb += (rand(vUv + fract(uTime)) - 0.5) / 255.0; // hides banding in the sky
    }`,
};

export class Renderer {
  constructor(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.info.autoReset = false;
    this.gl = r;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, 1, 0.3, 420);

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(r, target);
    // The scene is drawn into rt2, the only target that needs MSAA and depth.
    this.main = this.composer.renderTarget2;
    this.main.samples = 4;
    this.main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.composer.renderTarget1.depthBuffer = false;

    this.dof = new SharedDepthBokehPass(this.scene, this.camera, { focus: 14, aperture: 0.0002, maxblur: 0.004 });
    this.bloom = new HalfBloomPass(new THREE.Vector2(4, 4), 0.6, 0.5, 1.1);
    this.lens = new ShaderPass(new THREE.ShaderMaterial(LensShader));
    this.lens.needsSwap = false;
    this.lens.uniforms.tBloom.value = this.bloom.texture;
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.dof);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.lens);

    this.sceneCalls = 0;
    this.totalCalls = 0;
    this.triangles = 0;
    const drawBloom = this.bloom.render.bind(this.bloom);
    this.bloom.render = (...a) => {
      this.sceneCalls = r.info.render.calls - (this.dof.enabled ? 1 : 0);
      this.triangles = r.info.render.triangles;
      drawBloom(...a);
    };

    this.renderScale = 1;
    this.width = 1;
    this.height = 1;
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  get anisotropy() {
    return Math.min(8, this.gl.capabilities.getMaxAnisotropy());
  }

  setQuality(scale, mode) {
    const samples = mode === 'low' ? 0 : 4;
    this.renderScale = scale;
    if (this.main.samples !== samples) {
      this.main.samples = samples;
      this.main.dispose();
    }
    this.resize();
  }

  resize() {
    this.width = innerWidth;
    this.height = innerHeight;
    const ratio = Math.min(window.devicePixelRatio, 2) * this.renderScale;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  render(dt) {
    this.gl.info.reset();
    // Each frame starts from the same pair, whatever the passes swapped last time.
    this.composer.readBuffer = this.main;
    this.composer.writeBuffer = this.composer.renderTarget1;
    this.composer.render(dt);
    this.totalCalls = this.gl.info.render.calls;
  }
}
