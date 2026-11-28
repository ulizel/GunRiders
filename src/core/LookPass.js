// "Miniature" look: tilt-shift blur (sharp band around the action, soft top/bottom),
// color grade, vignette and fine grain. Blur runs at half resolution to stay cheap.

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BLUR = /* glsl */ `
  uniform sampler2D tDiffuse; uniform vec2 uDir; uniform float uFocus; uniform float uBand; uniform float uStrength;
  varying vec2 vUv;
  void main() {
    // Blur radius grows away from the focus band, so only the edges get soft.
    float m = smoothstep(uBand, uBand + 0.35, abs(vUv.y - uFocus)) * uStrength;
    vec4 c = texture2D(tDiffuse, vUv) * 0.227;
    vec2 o1 = uDir * 1.385 * m, o2 = uDir * 3.231 * m;
    c += (texture2D(tDiffuse, vUv + o1) + texture2D(tDiffuse, vUv - o1)) * 0.316;
    c += (texture2D(tDiffuse, vUv + o2) + texture2D(tDiffuse, vUv - o2)) * 0.070;
    gl_FragColor = c;
  }`;

const COMPOSITE = /* glsl */ `
  uniform sampler2D tSharp; uniform sampler2D tBlur;
  uniform float uFocus; uniform float uBand; uniform float uTime;
  uniform vec3 uLift; uniform vec3 uGain; uniform float uSaturation; uniform float uContrast;
  uniform float uVignette; uniform float uGrain;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
  void main() {
    vec4 sharp = texture2D(tSharp, vUv);
    vec4 blur = texture2D(tBlur, vUv);
    float m = smoothstep(uBand * 0.6, uBand + 0.3, abs(vUv.y - uFocus));
    vec3 c = mix(sharp.rgb, blur.rgb, m);
    // grade (linear HDR, before tone mapping)
    c = c * uGain + uLift;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, uSaturation);
    c = (c - 0.18) * uContrast + 0.18;
    c = max(c, 0.0);
    vec2 d = vUv - 0.5;
    c *= 1.0 - uVignette * dot(d, d) * 2.2;
    c += (hash(vUv * 731.0) - 0.5) * uGrain * (0.25 + l);
    gl_FragColor = vec4(c, sharp.a);
  }`;

export class LookPass extends Pass {
  constructor() {
    super();
    const opts = { type: THREE.HalfFloatType };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, opts);
    const common = { uFocus: { value: 0.46 }, uBand: { value: 0.16 } };
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: BLUR, depthTest: false, depthWrite: false,
      uniforms: { ...common, tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() }, uStrength: { value: 1 } },
    });
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: COMPOSITE, depthTest: false, depthWrite: false,
      uniforms: {
        ...common, tSharp: { value: null }, tBlur: { value: null }, uTime: { value: 0 },
        uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) },
        uSaturation: { value: 1 }, uContrast: { value: 1 }, uVignette: { value: 0.4 }, uGrain: { value: 0.03 },
      },
    });
    this.blurMat.uniforms.uFocus = this.compMat.uniforms.uFocus;
    this.blurMat.uniforms.uBand = this.compMat.uniforms.uBand;
    this.quad = new FullScreenQuad();
    this.tiltShift = 1;
  }

  /** grade = { lift:[r,g,b], gain:[r,g,b], saturation, contrast, vignette, grain, tiltShift } */
  setGrade(g) {
    const u = this.compMat.uniforms;
    u.uLift.value.fromArray(g.lift || [0, 0, 0]);
    u.uGain.value.fromArray(g.gain || [1, 1, 1]);
    u.uSaturation.value = g.saturation ?? 1;
    u.uContrast.value = g.contrast ?? 1;
    u.uVignette.value = g.vignette ?? 0.4;
    u.uGrain.value = g.grain ?? 0.03;
    this.tiltShift = g.tiltShift ?? 1;
  }

  setSize(w, h) {
    this.w = Math.max(1, Math.floor(w / 2));
    this.h = Math.max(1, Math.floor(h / 2));
    this.rtA.setSize(this.w, this.h);
    this.rtB.setSize(this.w, this.h);
  }

  render(renderer, writeBuffer, readBuffer) {
    const bu = this.blurMat.uniforms;
    bu.uStrength.value = this.tiltShift * 2.2;
    // Two separable passes, each applied twice for a wide, smooth blur
    let src = readBuffer.texture;
    for (let i = 0; i < 2; i++) {
      this.quad.material = this.blurMat;
      bu.tDiffuse.value = src; bu.uDir.value.set(1 / this.w, 0);
      renderer.setRenderTarget(this.rtA); this.quad.render(renderer);
      bu.tDiffuse.value = this.rtA.texture; bu.uDir.value.set(0, 1 / this.h);
      renderer.setRenderTarget(this.rtB); this.quad.render(renderer);
      src = this.rtB.texture;
    }
    const cu = this.compMat.uniforms;
    cu.tSharp.value = readBuffer.texture;
    cu.tBlur.value = this.rtB.texture;
    cu.uTime.value = (cu.uTime.value + 0.618) % 100;
    this.quad.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.rtA.dispose(); this.rtB.dispose(); this.blurMat.dispose(); this.compMat.dispose(); this.quad.dispose(); }
}
