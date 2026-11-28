// WebGL renderer, lighting rig, moods (lighting presets) and post-processing.
//
// Post: pmndrs/postprocessing. Every effect (bloom, chromatic hit pulse, grade, tone mapping,
// vignette) is merged into ONE full-screen EffectPass; bloom adds a small half-res blur chain.
// No depth-of-field or grain: the whole frame stays sharp and clean.
// Lighting: native Three.js — hemisphere + shadowed sun, an image-based environment
// (RoomEnvironment through PMREM, generated in code) for metal reflections, a small pool
// of explosion lights and a spotlight for the local rider's headlights.
// Quality presets scale all of it and adapt at runtime if frames get slow.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ChromaticAberrationEffect,
  VignetteEffect, ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import { GradeEffect } from './GradeEffect.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from '../config.js';

const ORDER = ['low', 'medium', 'high'];
const FLASH_LIGHTS = 2;

export class Renderer {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // MSAA happens in the composer (and only where the preset allows)
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 420);

    this.autoQuality = settings.quality === 'auto';
    this.level = this.autoQuality ? DEFAULT_QUALITY : settings.quality;
    this.frameTimes = [];
    this.slowTimer = 0;
    this.pulse = 0;
    this.shadowSpan = 92;     // m covered by the sun's shadow map
    this.ultra = null;        // lazily imported extension (src/ultra/), only while Ultra is selected
    this.ultraToken = 0;      // bumps on every enable/disable: stale imports are dropped
    this.onNotice = null;     // (text) => void: quality fallbacks are told to the player

    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
  }

  get preset() { return QUALITY_PRESETS[this.level]; }

  /** Lights are created once; moods recolor them. */
  setupLights() {
    const scene = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sunDir = new THREE.Vector3(0, 1, 0);
    const sc = this.sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 200;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 2;
    scene.add(this.hemi, this.sun, this.sun.target);

    // Explosion lights: a fixed pool (constant light count = no shader recompiles)
    this.flashes = [];
    for (let i = 0; i < FLASH_LIGHTS; i++) {
      const l = new THREE.PointLight(0xff8a3a, 0, 32, 1.5);
      scene.add(l);
      this.flashes.push({ light: l, intensity: 0 });
    }
    this.flashIdx = 0;

    // Local rider's headlights: a real spotlight, intensity driven by the mood
    this.headlight = new THREE.SpotLight(0xffe2b0, 0, 34, 0.55, 0.6, 1.2);
    scene.add(this.headlight, this.headlight.target);

    // Image-based lighting: gives painted metal and glass real reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    scene.fog = new THREE.Fog(0x000000, 50, 150);
    scene.background = new THREE.Color();
    this.applyQuality();
  }

  /** Mood: { sky, groundLight, hemiIntensity, sun, sunIntensity, sunDir, fog*, exposure, env, headlightIntensity, grade } */
  applyMood(m) {
    this.mood = m;
    this.hemi.color.set(m.sky);
    this.hemi.groundColor.set(m.groundLight);
    this.hemi.intensity = m.hemiIntensity;
    this.sun.color.set(m.sun);
    this.sun.intensity = m.sunIntensity;
    this.sunDir.set(...m.sunDir).normalize();
    this.scene.fog.color.set(m.fog);
    this.scene.fog.near = m.fogNear;
    this.scene.fog.far = m.fogFar;
    this.scene.background.set(m.fog);
    this.scene.environmentIntensity = m.env ?? 0.4;
    this.headlight.intensity = m.headlightIntensity ?? 0;
    this.renderer.toneMappingExposure = m.exposure ?? 1; // also read by the pmndrs tone mapping effect
    this.grade?.set(m.grade);
    if (this.vignette) this.vignette.uniforms.get('darkness').value = m.grade?.vignette ?? 0.5;
  }

  /** Keep the shadow frustum centered on the action, snapped to texels to avoid shimmer. */
  followShadow(x, z) {
    const size = this.sun.shadow.mapSize.x || 1024;
    const texel = this.shadowSpan / size;
    const sx = Math.round(x / texel) * texel, sz = Math.round(z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + this.sunDir.x * 80, this.sunDir.y * 80, sz + this.sunDir.z * 80);
  }

  /** Point the headlight spot from a vehicle (local rider only). */
  followHeadlight(v) {
    const h = this.headlight;
    if (!v || !v.alive || !v.body.grounded) { h.intensity = 0; return; } // never toggle visibility: that recompiles shaders
    h.intensity = this.mood?.headlightIntensity ?? 0;
    const b = v.body, fx = Math.sin(b.h), fz = Math.cos(b.h);
    h.position.set(b.x + fx * 2.3, b.y + 1.1, b.z + fz * 2.3);
    h.target.position.set(b.x + fx * 14, b.y, b.z + fz * 14);
  }

  explosionFlash(x, y, z, strength = 1) {
    const f = this.flashes[this.flashIdx++ % this.flashes.length];
    f.light.position.set(x, y + 2, z);
    f.intensity = Math.max(f.intensity, 70 * strength);
  }

  /** Brief chromatic split on big nearby hits — combat feedback (0..1). */
  impactPulse(amount) { this.pulse = Math.min(1, Math.max(this.pulse, amount)); }

  setQuality(q) {
    this.autoQuality = q === 'auto';
    this.level = this.autoQuality ? DEFAULT_QUALITY : q;
    this.applyQuality();
  }

  buildComposer() {
    const r = this.renderer;
    this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new BloomEffect({
      // Threshold above daylight surfaces: only emissives, fire and muzzle flashes glow
      mipmapBlur: true, intensity: 0.85, radius: 0.6,
      luminanceThreshold: 0.9, luminanceSmoothing: 0.18, resolutionScale: 0.5,
    });
    this.chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0, 0), radialModulation: true, modulationOffset: 0.25 });
    this.grade = new GradeEffect();
    // Khronos PBR Neutral: keeps hues and saturation honest -> strong color separation
    this.toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
    this.vignette = new VignetteEffect({ offset: 0.35, darkness: 0.25 });
    this.effectPass = new EffectPass(this.camera, this.bloom, this.chroma, this.grade, this.toneMapping, this.vignette);
    this.composer.addPass(this.effectPass);
    if (this.mood) this.applyMood(this.mood);
  }

  applyQuality() {
    const p = this.preset;
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixelRatio));
    r.shadowMap.enabled = p.shadows;
    if (this.sun) {
      this.sun.castShadow = p.shadows;
      if (this.sun.shadow.mapSize.x !== p.shadowSize) {
        this.sun.shadow.mapSize.set(p.shadowSize, p.shadowSize);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
      this.scene.environment = p.envMap ? this.envMap : null;
      for (const f of this.flashes) f.light.visible = p.lights;
      this.headlight.visible = p.lights;
    }
    // Materials must recompile when shadow/env support toggles.
    this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); });

    this.usePost = p.post;
    if (p.post && !this.composer) this.buildComposer();
    if (this.composer) {
      this.composer.multisampling = p.msaa;
      this.bloom.intensity = p.bloom ? 0.85 : 0;
    }
    // Without the composer, Three applies the same neutral tone mapping itself.
    r.toneMapping = p.post ? THREE.NoToneMapping : THREE.NeutralToneMapping;
    if (p.ultra) this.enableUltra(); else this.disableUltra();
    this.onResize();
  }

  /** Ultra is a separate module: fetched, compiled and allocated only when selected. */
  enableUltra() {
    if (this.ultra || this.ultraPending) return;
    const token = ++this.ultraToken;
    this.ultraPending = true;
    import('../ultra/Ultra.js').then(({ Ultra, ultraUnsupported }) => {
      if (token !== this.ultraToken || !this.preset.ultra) return; // switched away meanwhile
      const why = ultraUnsupported(this.renderer);
      if (why) return this.ultraFailed(`Ultra unavailable (${why}) · using High`);
      this.ultra = new Ultra(this, this.game);
    }).catch((e) => {
      console.warn('[gunriders] ultra failed', e);
      if (token === this.ultraToken) this.ultraFailed('Ultra failed to start · using High');
    }).finally(() => { if (token === this.ultraToken) this.ultraPending = false; });
  }

  disableUltra() {
    this.ultraToken++;          // cancels a pending import
    this.ultraPending = false;
    if (!this.ultra) return;
    const u = this.ultra;
    this.ultra = null;
    try { u.dispose(); } catch (e) { console.warn('[gunriders] ultra dispose', e); }
  }

  ultraFailed(msg) {
    this.disableUltra();
    this.level = 'high';
    this.applyQuality();
    this.notify(msg);
  }

  notify(msg) { console.info('[gunriders]', msg); this.onNotice?.(msg); }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h, false);
    this.pixelScale = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  /** Drop a quality level if we're consistently slow. */
  monitor(dt) {
    if (!this.autoQuality && this.level !== 'ultra') return; // Ultra always keeps a safety net
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    const i = this.level === 'ultra' ? ORDER.length : ORDER.indexOf(this.level);
    if (avg > 1 / 45 && i > 0) {
      this.slowTimer++;
      if (this.slowTimer >= 2) {
        this.level = ORDER[i - 1];
        this.slowTimer = 0;
        this.applyQuality();
        this.notify(`Graphics lowered to ${this.level.toUpperCase()} for smoother play`);
      }
    } else this.slowTimer = 0;
  }

  updateUltra(dt) {
    try {
      this.ultra.update(dt);
      // A shader that failed to compile would leave a blank screen: bail out to High instead
      if (this.ultra.frames === 3 && !this.ultra.checkPrograms()) this.ultraFailed('Ultra not supported by this GPU · using High');
    } catch (e) {
      console.warn('[gunriders] ultra update', e);
      this.ultraFailed('Ultra stopped after an error · using High');
    }
  }

  render(dt) {
    for (const f of this.flashes) {
      f.intensity *= Math.exp(-dt * 9);
      f.light.intensity = f.intensity;
    }
    if (this.usePost) {
      this.pulse = Math.max(0, this.pulse - dt * 3.5);
      const o = this.pulse * this.pulse * 0.006;
      this.chroma.offset.set(o, o * 0.6);
      if (this.ultra) this.updateUltra(dt);
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
