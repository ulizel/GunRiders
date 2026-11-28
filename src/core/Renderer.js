// WebGL renderer, lighting rig, mood (lighting preset) and post effects (bloom, tilt-shift look). Owns quality presets and adapts
// them at runtime if the frame rate can't keep up.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LookPass } from './LookPass.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from '../config.js';

const ORDER = ['low', 'medium', 'high'];

export class Renderer {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 420);

    this.composer = null;
    this.bloom = null;
    this.autoQuality = settings.quality === 'auto';
    this.level = this.autoQuality ? DEFAULT_QUALITY : settings.quality;
    this.frameTimes = [];
    this.slowTimer = 0;

    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
  }

  get preset() { return QUALITY_PRESETS[this.level]; }

  /** Lights are created once; moods recolor them. */
  setupLights() {
    const scene = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sunDir = new THREE.Vector3(0, 1, 0);
    const sc = this.sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 200;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    // A single reusable flash light for explosions (constant light count = no shader recompiles)
    this.flash = new THREE.PointLight(0xff8a3a, 0, 30, 1.6);
    scene.add(this.flash);
    this.flashIntensity = 0;
    scene.fog = new THREE.Fog(0x000000, 50, 150);
    scene.background = new THREE.Color();
    this.applyQuality();
  }

  /** Apply a mood: { sky, groundLight, hemiIntensity, sun, sunIntensity, sunDir, fog, fogNear, fogFar, exposure, grade } */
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
    this.renderer.toneMappingExposure = m.exposure ?? 1.05;
    this.look?.setGrade(m.grade || {});
  }

  /** Keep the shadow frustum centered on the action, snapped to texels to avoid shimmer. */
  followShadow(x, z) {
    const size = this.sun.shadow.mapSize.x || 1024;
    const texel = 92 / size;
    const sx = Math.round(x / texel) * texel, sz = Math.round(z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + this.sunDir.x * 80, this.sunDir.y * 80, sz + this.sunDir.z * 80);
  }

  explosionFlash(x, y, z, strength = 1) {
    this.flash.position.set(x, y + 2, z);
    this.flashIntensity = Math.max(this.flashIntensity, 60 * strength);
  }

  setQuality(q) {
    this.autoQuality = q === 'auto';
    this.level = this.autoQuality ? DEFAULT_QUALITY : q;
    this.applyQuality();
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
    }
    // Materials must recompile when shadow support toggles.
    this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); });

    if ((p.bloom || p.look) && !this.composer) {
      this.composer = new EffectComposer(r);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.55, 0.8);
      this.composer.addPass(this.bloom);
      this.look = new LookPass();
      this.composer.addPass(this.look);
      this.composer.addPass(new OutputPass());
      if (this.mood) this.look.setGrade(this.mood.grade || {});
    }
    if (this.composer) {
      this.bloom.enabled = p.bloom;
      this.look.enabled = p.look;
    }
    this.useComposer = p.bloom || p.look;
    this.onResize();
  }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      // Bloom at half resolution: looks the same, costs a quarter
      this.bloom.resolution.set(w / 2, h / 2);
    }
    this.pixelScale = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  /** Drop a quality level if we're consistently slow. */
  monitor(dt) {
    if (!this.autoQuality) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    const i = ORDER.indexOf(this.level);
    if (avg > 1 / 45 && i > 0) {
      this.slowTimer++;
      if (this.slowTimer >= 2) {
        this.level = ORDER[i - 1];
        this.slowTimer = 0;
        this.applyQuality();
        console.info('[gunriders] quality ->', this.level);
      }
    } else this.slowTimer = 0;
  }

  render(dt) {
    this.flashIntensity *= Math.exp(-dt * 9);
    this.flash.intensity = this.flashIntensity;
    if (this.useComposer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}
