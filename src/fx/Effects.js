// Effects facade: gameplay code asks for "an explosion here" and this composes
// particles (three.quarks presets), debris, shockwave rings, scorch decals, light flash,
// screen effects and camera shake.

import * as THREE from 'three';
import { VFX } from './VFX.js';
import { Debris } from './Debris.js';
import { SkidMarks } from './SkidMarks.js';
import { Decals } from './Decals.js';

const C = (hex) => new THREE.Color(hex);
const COL = {
  white: C(0xfff4dc), yellow: C(0xffd27a), orange: C(0xff7a1f), red: C(0xc02a10), ember: C(0xff5a10),
  smokeDark: C(0x2a2c30), smoke: C(0x5a5e63), smokeLight: C(0xa3a7ab), dust: C(0x9a9c9c),
  spark: C(0xffc860), blue: C(0x7fd6ff), cyan: C(0x45e0ff), ice: C(0xbfefff), green: C(0x7dff8a), black: C(0x000000),
};
export { COL as FX_COLORS };

const rnd = (a) => (Math.random() - 0.5) * 2 * a;

export class Effects {
  constructor(scene, renderer, cameraRig, audio) {
    this.scene = scene;
    this.renderer = renderer;
    this.cameraRig = cameraRig;
    this.audio = audio;
    this.vfx = new VFX(scene);
    this.debris = new Debris(scene);
    this.skids = new SkidMarks(scene);
    this.decals = new Decals(scene);
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.85, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xffb070, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this.rings.push({ mesh: m, t: 1, dur: 0.5, size: 8 });
    }
    this.ringIdx = 0;
    this.density = 1;
    this.onHeat = null; // (x, y, z, size, life): set only while Ultra is active (heat shimmer)
    this.focus = { x: 0, z: 0 };
  }

  /** Emission scale for quality; also culls far-away cosmetic effects. */
  n(count, x, z) {
    let k = this.density;
    if (x !== undefined) {
      const d = Math.hypot(x - this.focus.x, z - this.focus.z);
      if (d > 70) k *= 0.3;
    }
    return Math.max(1, Math.round(count * k));
  }

  shake(amount, x, z) {
    const d = x === undefined ? 0 : Math.hypot(x - this.focus.x, z - this.focus.z);
    const k = Math.max(0, 1 - d / 60);
    if (k > 0) this.cameraRig.addTrauma(amount * k);
  }

  ring(x, y, z, size, dur, color = 0xffb070) {
    const r = this.rings[this.ringIdx++ % this.rings.length];
    r.mesh.position.set(x, y + 0.15, z);
    r.mesh.material.color.set(color);
    r.mesh.visible = true;
    r.t = 0; r.dur = dur; r.size = size;
  }

  // ---------------- Effect recipes ----------------
  // emit(preset, x, y, z, vx, vy, vz, life, size, r, g, b, a)

  muzzle(x, y, z, dx, dz) {
    const v = this.vfx;
    v.emit('flash', x, y, z, dx * 4, 0, dz * 4, 0.07, 1.6, 1, 0.85, 0.55);
    for (let i = 0; i < 2; i++) v.emit('spark', x, y, z, dx * 26 + rnd(4), rnd(2) + 1, dz * 26 + rnd(4), 0.12, 0.35);
  }

  sparks(x, y, z, nx, nz, count = 8, speed = 10, color = COL.spark) {
    count = this.n(count, x, z);
    for (let i = 0; i < count; i++) {
      const s = speed * (0.5 + Math.random());
      this.vfx.emit('spark', x, y, z, (nx + rnd(0.8)) * s, (0.3 + Math.random()) * s * 0.7, (nz + rnd(0.8)) * s,
        0.25 + Math.random() * 0.35, 0.28, color.r * 1.2, color.g * 1.2, color.b * 1.2);
    }
  }

  bulletImpact(x, y, z, nx, nz, onVehicle) {
    this.sparks(x, y, z, nx, nz, onVehicle ? 5 : 4, 11);
    this.vfx.emit('flash', x, y, z, 0, 0, 0, 0.06, onVehicle ? 1.4 : 1.0, 1, 0.8, 0.5);
    if (!onVehicle) this.vfx.emit('smoke', x, y, z, nx, 1, nz, 0.6, 1.4, COL.dust.r, COL.dust.g, COL.dust.b, 0.45);
  }

  explosion(x, y, z, scale = 1, opts = {}) {
    this.onHeat?.(x, y, z, 4.5 * scale, 1.6);
    const v = this.vfx, n = (c) => this.n(c, x, z);
    // 1. Flash: big white-hot star, sells the instant of impact
    v.emit('flash', x, y + 0.8, z, 0, 0, 0, 0.16, 9 * scale, 1, 0.9, 0.7);
    v.emit('glow', x, y + 0.6, z, 0, 0, 0, 0.35, 12 * scale, 1, 0.45, 0.12, 0.8);
    // 2. Fireball: flipbook puffs boiling up and out
    for (let i = 0, c = n(18 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (3 + Math.random() * 8) * scale;
      v.emit('fire', x + rnd(0.8), y + 0.5 + Math.random(), z + rnd(0.8), Math.cos(a) * s, 2 + Math.random() * 6 * scale, Math.sin(a) * s,
        0.38 + Math.random() * 0.35, (2.6 + Math.random() * 2) * scale);
    }
    // 3. Smoke column, delayed feel via longer life and slower speed
    for (let i = 0, c = n(12 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (1 + Math.random() * 3.5) * scale;
      const k = 0.18 + Math.random() * 0.12;
      v.emit('smoke', x + rnd(1.2), y + 1, z + rnd(1.2), Math.cos(a) * s, 2.5 + Math.random() * 3, Math.sin(a) * s,
        1.8 + Math.random() * 1.6, (5 + Math.random() * 3) * scale, k, k * 0.95, k * 0.9, 0.85);
    }
    // 4. Sparks and embers thrown wide
    for (let i = 0, c = n(22 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (12 + Math.random() * 20) * scale;
      v.emit('spark', x, y + 0.6, z, Math.cos(a) * s, 3 + Math.random() * 12, Math.sin(a) * s, 0.4 + Math.random() * 0.5, 0.35);
    }
    for (let i = 0, c = n(10 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (4 + Math.random() * 8) * scale;
      v.emit('ember', x, y + 1, z, Math.cos(a) * s, 6 + Math.random() * 10, Math.sin(a) * s, 1.2 + Math.random() * 1.2, 0.35);
    }
    if (opts.debris !== false) this.debris.burst(x, y + 0.5, z, n(6 * scale), 9 * scale, 0.5 * scale, opts.debrisColors || [0x2a2e33, 0x4a525c, 0x6c747c]);
    this.ring(x, y, z, 9 * scale, 0.45, 0xffa860);
    this.scorch(x, y, z, 3.2 * scale);
    this.renderer.explosionFlash(x, y, z, scale);
    this.shake(0.35 + 0.3 * scale, x, z);
    this.renderer.impactPulse?.(Math.min(1, 0.25 + 0.3 * scale) * Math.max(0, 1 - Math.hypot(x - this.focus.x, z - this.focus.z) / 45));
    this.audio.play(scale > 1.3 ? 'bigExplosion' : 'explosion', { x, z }, Math.min(1.4, 0.7 + scale * 0.4));
  }

  scorch(x, y, z, size) {
    this.decals.add(x, y, z, size * 1.4);
  }

  fireLick(x, y, z, size = 1) {
    this.onHeat?.(x, y, z, 2 * size, 0.6);
    this.vfx.emit('fire', x + rnd(0.4 * size), y, z + rnd(0.4 * size), rnd(0.5), 1.5 + Math.random() * 2.5, rnd(0.5),
      0.45 + Math.random() * 0.35, 1.5 * size);
  }

  /** Big column of vent flame. */
  flameJet(x, z, r, y = 0) {
    this.onHeat?.(x, y + 3, z, r * 1.6, 0.5);
    for (let i = 0, n = this.n(4, x, z); i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * r * 0.7;
      this.vfx.emit('fire', x + Math.cos(a) * d, y + 0.3, z + Math.sin(a) * d, rnd(1.5), 14 + Math.random() * 10, rnd(1.5), 0.55 + Math.random() * 0.3, 2.6);
    }
    if (Math.random() < 0.4) this.vfx.emit('ember', x + rnd(r), y + 1, z + rnd(r), rnd(3), 10 + Math.random() * 8, rnd(3), 1.2, 0.3);
  }

  smokePuff(x, y, z, dark = false, size = 1) {
    const k = dark ? 0.16 : 0.42;
    this.vfx.emit('smoke', x + rnd(0.3), y, z + rnd(0.3), rnd(0.5), 1.5 + Math.random() * 1.5, rnd(0.5),
      1.1 + Math.random() * 0.8, 2.6 * size, k, k * 0.96, k * 0.92, dark ? 0.8 : 0.55);
  }

  /** Large slow haze bank (used by Weather). */
  haze(x, y, z, vx, vz, color, alpha) {
    this.vfx.emit('smoke', x, y, z, vx, 0.05, vz, 7 + Math.random() * 4, 24, color.r, color.g, color.b, alpha);
  }

  tireSmoke(x, y, z, vx, vz) {
    const c = COL.smokeLight;
    this.vfx.emit('smoke', x + rnd(0.2), y + 0.2, z + rnd(0.2), vx * 0.2 + rnd(0.6), 0.6 + Math.random(), vz * 0.2 + rnd(0.6),
      0.8 + Math.random() * 0.5, 2.6, c.r, c.g, c.b, 0.3);
  }

  boostFlame(x, y, z, dx, dz, color = COL.cyan) {
    this.vfx.emit('glow', x, y, z, -dx * 10 + rnd(0.8), rnd(0.5), -dz * 10 + rnd(0.8), 0.14 + Math.random() * 0.08, 0.9, color.r * 1.6, color.g * 1.6, color.b * 1.6);
    if (Math.random() < 0.5) this.vfx.emit('spark', x, y, z, -dx * 16 + rnd(2), rnd(1), -dz * 16 + rnd(2), 0.15, 0.2, color.r * 1.5, color.g * 1.5, color.b * 1.5);
  }

  /** Projectile trail puffs (glow + smoke) in a color. */
  trailPuff(x, y, z, vx, vz, color, size = 0.7, smoke = 0.5) {
    this.vfx.emit('glow', x, y, z, -vx * 0.08, 0.4, -vz * 0.08, 0.22, size, color.r * 1.4, color.g * 1.4, color.b * 1.4);
    if (Math.random() < smoke) this.vfx.emit('smoke', x, y, z, 0, 0.6, 0, 0.9, 1.4, 0.35, 0.34, 0.33, 0.45);
  }

  dust(x, y, z, count = 6, size = 1) {
    const c = COL.dust;
    for (let i = 0, n = this.n(count, x, z); i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 4;
      this.vfx.emit('smoke', x, y + 0.2, z, Math.cos(a) * s, 0.5 + Math.random(), Math.sin(a) * s, 0.8 + Math.random() * 0.5, 3.2 * size, c.r, c.g, c.b, 0.45);
    }
  }

  pickupBurst(x, y, z, color) {
    const c = new THREE.Color(color);
    for (let i = 0, n = this.n(16); i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.vfx.emit('spark', x, y, z, Math.cos(a) * 9, 2 + Math.random() * 3, Math.sin(a) * 9, 0.45, 0.3, c.r * 1.5, c.g * 1.5, c.b * 1.5);
    }
    this.vfx.emit('flash', x, y, z, 0, 0, 0, 0.2, 4, c.r, c.g, c.b);
    this.ring(x, 0, z, 4, 0.35, color);
  }

  /** Freeze bolt impact: shards of ice and a cold flash. */
  iceBurst(x, y, z, scale = 1) {
    const c = COL.ice;
    this.vfx.emit('flash', x, y, z, 0, 0, 0, 0.18, 5 * scale, c.r, c.g, c.b);
    for (let i = 0, n = this.n(18 * scale, x, z); i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 6 + Math.random() * 10;
      this.vfx.emit('spark', x, y, z, Math.cos(a) * s, 2 + Math.random() * 6, Math.sin(a) * s, 0.5, 0.35, c.r * 1.6, c.g * 1.6, c.b * 1.6);
    }
    this.ring(x, 0, z, 5 * scale, 0.35, 0x9fe8ff);
  }

  /** Drifting frost on a frozen car. */
  iceSparkle(x, y, z) {
    const c = COL.ice;
    this.vfx.emit('glow', x + rnd(1.2), y + rnd(0.5), z + rnd(1.8), 0, 0.6, 0, 0.5, 0.5, c.r * 1.5, c.g * 1.5, c.b * 1.5);
  }

  /**
   * Feedback for a vehicle taking damage, scaled by severity (damage of this one hit):
   * flash on the car, directional sparks, body chips, tiered sound, body jolt, camera shake.
   */
  hitReaction(v, amount, kind, source) {
    const b = v.body;
    const s = Math.min(1, amount / 32);                 // 0 = graze, 1 = huge hit
    v.hitFlash = Math.max(v.hitFlash, 0.25 + 0.75 * s);
    v.jolt = Math.max(v.jolt, 0.15 + 0.85 * s);
    const spray = kind === 'bullet' || kind === 'fire' || kind === 'vent';
    const local = v.isLocal || source?.isLocal;
    if (local) this.shake(spray ? 0.03 : 0.06 + 0.4 * s, b.x, b.z);
    if (spray || s < 0.2) return;                       // bullets already spark at the impact point
    // Direction: away from whoever hit us (or random for blasts without a source)
    let dx = b.x - (source?.body.x ?? b.x + Math.random() - 0.5), dz = b.z - (source?.body.z ?? b.z + Math.random() - 0.5);
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    this.sparks(b.x - dx, b.y + 1, b.z - dz, dx, dz, 6 + Math.round(18 * s), 9 + 10 * s);
    this.vfx.emit('flash', b.x - dx * 0.8, b.y + 1.1, b.z - dz * 0.8, 0, 0, 0, 0.08 + 0.06 * s, 2 + 4 * s, 1, 0.9, 0.75);
    if (s > 0.55) {
      const c = v.model.bodyMaterials[0].color.getHex();
      this.debris.burst(b.x, b.y + 1, b.z, this.n(2 + 4 * s), 6 + 6 * s, 0.32, [c, c, 0x1b1d21]);
    }
    this.audio.play(s > 0.55 ? 'crunch' : 'clank', b, 0.5 + 0.6 * s);
    if (s > 0.7 && local && this.game) this.game.hitstop = Math.max(this.game.hitstop, 0.05);
  }

  /** Extra destruction when a car is wrecked: body panels, wheels and glass fly. */
  carBurst(v) {
    const b = v.body, c = v.model.bodyMaterials[0].color.getHex();
    this.debris.burst(b.x, b.y + 1, b.z, this.n(14), 13, 0.55, [c, c, c, 0x1b1d21, 0x16171a, 0xc9ced4]);
    this.debris.burst(b.x, b.y + 0.6, b.z, this.n(4), 9, 0.9, [0x16171a]);        // tyres
    this.sparks(b.x, b.y + 1, b.z, 0, 0, 30, 18);
    this.ring(b.x, b.y, b.z, 14, 0.6, 0xffd0a0);
    for (let i = 0; i < this.n(6); i++) this.smokePuff(b.x + rnd(1.5), b.y + 1.5, b.z + rnd(1.5), true, 2.2);
  }

  particleCount() { return this.vfx.count(); }

  update(dt) {
    this.vfx.density = this.density;
    this.vfx.update(dt);
    this.debris.update(dt);
    this.skids.update();
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.t += dt / r.dur;
      if (r.t >= 1) { r.mesh.visible = false; continue; }
      const e = 1 - (1 - r.t) * (1 - r.t);
      const s = 0.5 + e * r.size;
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = (1 - r.t) * 0.9;
    }
  }
}
