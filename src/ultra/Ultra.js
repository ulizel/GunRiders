// ULTRA graphics: an opt-in, lazily imported extension of the renderer. Nothing in this folder
// is fetched or run unless the player picks Ultra; Renderer.enableUltra() imports it and
// Renderer.disableUltra() calls dispose(), which removes every pass and restores every
// shared object it touched. Purely visual: no gameplay state is read for decisions or written.
//
//   SSAO          normal pass + screen-space ambient occlusion (contact shadows, depth)
//   shadows       4096 map over a wider frustum, softer filtering
//   paint         clearcoat physical paint on cars (swapped in, restored on exit)
//   heat + blur   shimmer around explosions / fire / boost exhaust, radial blur on boost
//   SMAA          edge AA on top of MSAA (catches shader and alpha edges)
//   persistence   larger skid / scorch buffers, debris lingers longer
//   flashes       explosion lights reach further

import * as THREE from 'three';
import { NormalPass, SSAOEffect, SMAAEffect, SMAAPreset, EffectPass, BlendFunction } from 'postprocessing';
import { HeatBlurEffect, MAX_HEAT } from './HeatBlurEffect.js';
import { SkidMarks } from '../fx/SkidMarks.js';
import { Decals } from '../fx/Decals.js';
import { applyRim } from '../entities/rimLight.js';

/** Returns null when Ultra can run, or a short reason why not. */
export function ultraUnsupported(renderer) {
  const caps = renderer.capabilities;
  if (!caps.isWebGL2) return 'needs WebGL 2';
  if (caps.maxTextureSize < 4096) return 'GPU texture limit too small';
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) return 'no float render targets';
  return null;
}

const SHADOW_SPAN = 124; // m covered by the 4096 shadow map (High: 92 m at 2048)
const _v = new THREE.Vector3();

export class Ultra {
  constructor(gfx, game) {
    this.gfx = gfx;
    this.game = game;
    this.saved = {};
    this.paint = [];   // { v, i, orig, phys }
    this.painted = new WeakSet();
    this.heat = [];    // { x, y, z, size, life, max }
    this.blur = 0;
    this.frames = 0;
    this.hidden = [];
    this.hideScan = 0;
    this.passes = [];
    try { this.init(); } catch (e) { this.dispose(); throw e; } // never leave half an Ultra behind
  }

  init() {
    const { gfx, game } = this;
    const { composer, scene, camera, sun } = gfx;
    // --- shadows
    this.saved.radius = sun.shadow.radius;
    this.saved.span = gfx.shadowSpan;
    sun.shadow.radius = 1.6; // wider filters turn grainy in three's PCF
    this.setShadowSpan(SHADOW_SPAN);
    // --- richer bloom on fire, flashes and emissives
    this.saved.bloom = gfx.bloom.intensity;
    gfx.bloom.intensity = this.saved.bloom * 1.25;
    // --- explosion lights
    this.saved.flash = gfx.flashes.map((f) => f.light.distance);
    for (const f of gfx.flashes) f.light.distance = 46;

    // --- passes: Render | Normal | SSAO | (shared main pass) | Heat+Blur | SMAA
    this.normalPass = new NormalPass(scene, camera); // full res: must match the depth buffer or flat ground gets false AO
    const renderNormals = this.normalPass.render.bind(this.normalPass);
    this.normalPass.render = (...a) => { this.hideTransparent(true); renderNormals(...a); this.hideTransparent(false); };
    this.ssao = new SSAOEffect(camera, this.normalPass.texture, {
      blendFunction: BlendFunction.MULTIPLY,
      samples: 16, rings: 7, radius: 0.09, intensity: 9, bias: 0.035, fade: 0.03,
      luminanceInfluence: 0.35, minRadiusScale: 0.2,
      worldDistanceThreshold: 400, worldDistanceFalloff: 60, worldProximityThreshold: 8, worldProximityFalloff: 3,
      resolutionScale: 0.5, depthAwareUpsampling: true,
    });
    this.ssaoPass = new EffectPass(camera, this.ssao);
    this.heatFx = new HeatBlurEffect();
    this.heatPass = new EffectPass(camera, this.heatFx);
    this.smaaPass = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH }));
    const at = composer.passes.indexOf(gfx.effectPass);
    composer.addPass(this.normalPass, at); this.passes.push(this.normalPass);
    composer.addPass(this.ssaoPass, at + 1); this.passes.push(this.ssaoPass);
    composer.addPass(this.heatPass); this.passes.push(this.heatPass);
    composer.addPass(this.smaaPass); this.passes.push(this.smaaPass);

    // --- longer-lasting marks: own, larger buffers swapped in (originals kept untouched)
    const fx = game.effects;
    this.saved.skids = fx.skids; this.saved.decals = fx.decals;
    fx.skids = new SkidMarks(scene, 2400); this.ownSkids = fx.skids;
    fx.decals = new Decals(scene, 140); this.ownDecals = fx.decals;
    this.saved.debrisLife = fx.debris.lifeScale;
    fx.debris.lifeScale = 2.2;
    fx.onHeat = (x, y, z, size, life) => this.addHeat(x, y, z, size, life);
    gfx.onResize();
  }

  setShadowSpan(span) {
    const sc = this.gfx.sun.shadow.camera, h = span / 2;
    sc.left = -h; sc.right = h; sc.top = h; sc.bottom = -h;
    sc.updateProjectionMatrix();
    this.gfx.shadowSpan = span;
  }

  addHeat(x, y, z, size, life) {
    // merge with a nearby source (burning wrecks call this every frame)
    for (const h of this.heat) {
      if (Math.abs(h.x - x) < 2.5 && Math.abs(h.z - z) < 2.5) { h.life = Math.max(h.life, life); h.max = Math.max(h.max, h.life); h.size = Math.max(h.size, size); return; }
    }
    if (this.heat.length >= 16) this.heat.shift();
    this.heat.push({ x, y, z, size, life, max: life });
  }

  /** Normal pass must not see particles, glows, decals or skid ribbons. */
  hideTransparent(on) {
    if (on) {
      if (--this.hideScan <= 0) {
        this.hideScan = 30;
        this.hidden.length = 0;
        this.gfx.scene.traverseVisible((o) => {
          const m = o.material;
          if (m && !Array.isArray(m) && (m.transparent || m.userData?.glow) && o.visible) this.hidden.push(o);
          else if (o.isMesh === undefined && o.type === 'BatchedRenderer') this.hidden.push(o);
        });
      }
      for (const o of this.hidden) { o.userData._uv = o.visible; o.visible = false; }
    } else {
      for (const o of this.hidden) o.visible = o.userData._uv ?? true;
    }
  }

  /** Clearcoat paint for any car that hasn't been upgraded yet. */
  upgradePaint() {
    for (const v of this.game.vehicles) {
      if (this.painted.has(v) || !v.model?.bodyMaterials) continue;
      this.painted.add(v);
      v.model.bodyMaterials.forEach((orig, i) => {
        if (!orig.isMeshStandardMaterial || orig.isMeshPhysicalMaterial) return;
        const phys = new THREE.MeshPhysicalMaterial({
          color: orig.color.clone(), emissive: orig.emissive.clone(), roughness: orig.roughness * 0.85, metalness: orig.metalness,
          flatShading: orig.flatShading, envMapIntensity: orig.envMapIntensity * 2.4, clearcoat: 1, clearcoatRoughness: 0.04,
        });
        applyRim(phys);
        this.swapMaterial(v, orig, phys);
        v.model.bodyMaterials[i] = phys;
        this.paint.push({ v, i, orig, phys });
      });
    }
  }

  swapMaterial(v, from, to) {
    for (const m of v.meshes) {
      if (m.material === from) { m.material = to; if (m.mesh.material === from) m.mesh.material = to; }
    }
  }

  update(dt) {
    const gfx = this.gfx, game = this.game, fx = this.heatFx.uniforms;
    this.upgradePaint();
    // Heat sources -> screen space (nearest/strongest first, capped)
    const cam = gfx.camera, H = gfx.height || 1;
    this.tanFov2 = 2 * Math.tan((cam.fov * Math.PI) / 360);
    const list = fx.get('uHeat').value;
    let n = 0;
    for (let i = this.heat.length - 1; i >= 0; i--) {
      const h = this.heat[i];
      h.life -= dt;
      if (h.life <= 0) { this.heat.splice(i, 1); continue; }
      if (n >= MAX_HEAT) continue;
      _v.set(h.x, h.y + h.size * 0.6, h.z);
      const dist = Math.max(10, cam.position.distanceTo(_v));
      _v.project(cam);
      if (_v.z > 1 || Math.abs(_v.x) > 1.2 || Math.abs(_v.y) > 1.2) continue;
      const rUv = (h.size * 1.6) / (dist * this.tanFov2); // world radius -> fraction of screen height
      list[n++].set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5, Math.min(0.25, rUv), Math.min(1, h.life / h.max) * 0.9);
    }
    // Boost: exhaust shimmer + radial blur centered on the car
    const lv = game.local, boosting = !!(lv?.alive && lv.body.boosting && game.state === 'playing');
    if (lv?.alive) {
      const b = lv.body;
      if (boosting && n < MAX_HEAT) {
        _v.set(b.x - Math.sin(b.h) * 2.6, b.y + 0.7, b.z - Math.cos(b.h) * 2.6).project(cam);
        list[n++].set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5, 0.035, 0.6);
      }
      _v.set(b.x, b.y, b.z).project(cam);
      fx.get('uBlurCenter').value.set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5);
    }
    const target = boosting ? Math.min(1, lv.body.speed / lv.body.p.boostSpeed) : 0;
    this.blur += (target - this.blur) * Math.min(1, dt * (target > this.blur ? 4 : 6));
    fx.get('uBlur').value = this.blur * 0.9;
    fx.get('uCount').value = n;
    fx.get('uTime').value += dt;
    fx.get('uAspect').value = (gfx.width || 1) / H;
    this.frames++;
  }

  /** After the first frames: any Ultra shader that failed to compile means "unsupported". */
  checkPrograms() {
    for (const p of this.gfx.renderer.info.programs || []) {
      if (p.diagnostics && p.diagnostics.runnable === false) return false;
    }
    return true;
  }

  dispose() {
    const { gfx, game } = this, fx = game.effects;
    this.ssao?.ssaoMaterial?.uniforms?.noiseTexture?.value?.dispose(); // not released by SSAOEffect.dispose()
    for (const p of this.passes) { gfx.composer.removePass(p); p.dispose(); }
    this.passes = [];
    // shared objects back to how we found them (tolerates a partly built Ultra)
    if (this.saved.radius !== undefined) { gfx.sun.shadow.radius = this.saved.radius; this.setShadowSpan(this.saved.span || 92); }
    if (this.saved.bloom !== undefined) gfx.bloom.intensity = gfx.preset.bloom ? this.saved.bloom : 0;
    if (this.saved.flash) gfx.flashes.forEach((f, i) => (f.light.distance = this.saved.flash[i]));
    for (const { v, i, orig, phys } of this.paint) {
      if (v.model.bodyMaterials[i] === phys) v.model.bodyMaterials[i] = orig;
      orig.emissive.copy(phys.emissive);
      this.swapMaterial(v, phys, orig);
      phys.dispose();
    }
    this.paint = [];
    for (const [k, mine] of [['skids', this.ownSkids], ['decals', this.ownDecals]]) {
      if (!mine) continue;
      gfx.scene.remove(mine.mesh);
      mine.mesh.geometry.dispose();
      mine.mesh.material.alphaMap?.dispose();
      mine.mesh.material.dispose();
      mine.mesh.dispose?.();
      if (fx[k] === mine) fx[k] = this.saved[k];
    }
    this.ownSkids = this.ownDecals = null;
    fx.debris.lifeScale = this.saved.debrisLife ?? 1;
    fx.onHeat = null;
    this.heat.length = 0;
    this.hidden.length = 0;
    gfx.onResize();
  }
}
