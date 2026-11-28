// Effects facade: gameplay code asks for "an explosion here" and this composes
// particles, debris, shockwave rings, scorch marks, light flash and camera shake.

import * as THREE from 'three';
import { Particles } from './Particles.js';
import { Debris } from './Debris.js';
import { SkidMarks } from './SkidMarks.js';
import { Decals } from './Decals.js';

const C = (hex) => new THREE.Color(hex);
const COL = {
  white: C(0xfff4dc), yellow: C(0xffd27a), orange: C(0xff7a1f), red: C(0xc02a10), ember: C(0xff5a10),
  smokeDark: C(0x1c1a19), smoke: C(0x4a4642), smokeLight: C(0x8a837a), dust: C(0x6f6152),
  spark: C(0xffc860), blue: C(0x7fd6ff), cyan: C(0x45e0ff), green: C(0x7dff8a), black: C(0x000000),
};
export { COL as FX_COLORS };

const rnd = (a) => (Math.random() - 0.5) * 2 * a;

export class Effects {
  constructor(scene, renderer, cameraRig, audio) {
    this.scene = scene;
    this.renderer = renderer;
    this.cameraRig = cameraRig;
    this.audio = audio;
    this.add = new Particles(scene, 2600, true);
    this.smoke = new Particles(scene, 1600, false);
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

  muzzle(x, y, z, dx, dz) {
    this.add.spawn(x, y, z, dx * 6, 0, dz * 6, 0.06, 1.4, 0.4, COL.white, COL.orange, 1, 2);
    this.add.spawn(x + dx * 0.4, y, z + dz * 0.4, dx * 10 + rnd(2), rnd(1), dz * 10 + rnd(2), 0.08, 0.7, 0.2, COL.yellow, COL.ember, 0.9, 2);
  }

  sparks(x, y, z, nx, nz, count = 8, speed = 10, color = COL.spark) {
    count = this.n(count, x, z);
    for (let i = 0; i < count; i++) {
      const s = speed * (0.4 + Math.random());
      this.add.spawn(x, y, z, (nx + rnd(0.8)) * s, Math.random() * s * 0.8, (nz + rnd(0.8)) * s,
        0.2 + Math.random() * 0.3, 0.35, 0.1, COL.white, color, 1, 3, 20);
    }
  }

  bulletImpact(x, y, z, nx, nz, onVehicle) {
    this.sparks(x, y, z, nx, nz, onVehicle ? 5 : 4, 8);
    this.add.spawn(x, y, z, 0, 0, 0, 0.07, 1.1, 0.3, COL.white, COL.orange, 0.9, 0);
    if (!onVehicle) this.smoke.spawn(x, y, z, nx, 1, nz, 0.5, 0.6, 1.6, COL.dust, COL.smoke, 0.4, 2, -1);
  }

  explosion(x, y, z, scale = 1, opts = {}) {
    const n = (c) => this.n(c, x, z);
    // Flash core
    this.add.spawn(x, y + 0.5, z, 0, 0, 0, 0.18, 7 * scale, 10 * scale, COL.white, COL.orange, 1, 0);
    // Fireball
    for (let i = 0, c = n(26 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (4 + Math.random() * 9) * scale;
      this.add.spawn(x + rnd(0.6), y + 0.5 + Math.random(), z + rnd(0.6), Math.cos(a) * s, 2 + Math.random() * 7 * scale, Math.sin(a) * s,
        0.4 + Math.random() * 0.5, (2 + Math.random() * 2.2) * scale, 0.6 * scale, COL.yellow, COL.red, 1, 4, -2);
    }
    // Smoke column
    for (let i = 0, c = n(16 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (1 + Math.random() * 4) * scale;
      this.smoke.spawn(x + rnd(1), y + 0.8, z + rnd(1), Math.cos(a) * s, 2 + Math.random() * 4, Math.sin(a) * s,
        1.4 + Math.random() * 1.4, 1.8 * scale, (4.5 + Math.random() * 2) * scale, COL.smoke, COL.smokeDark, 0.7, 1.4, -1.2);
    }
    // Sparks / embers
    for (let i = 0, c = n(18 * scale); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = (8 + Math.random() * 16) * scale;
      this.add.spawn(x, y + 0.6, z, Math.cos(a) * s, 4 + Math.random() * 12, Math.sin(a) * s,
        0.5 + Math.random() * 0.8, 0.45, 0.15, COL.white, COL.ember, 1, 1.2, 22);
    }
    if (opts.debris !== false) this.debris.burst(x, y + 0.5, z, n(6 * scale), 9 * scale, 0.5 * scale, opts.debrisColors || [0x2a2522, 0x3d3530, 0x6a3a22]);
    this.ring(x, y, z, 9 * scale, 0.45, 0xffa860);
    this.scorch(x, y, z, 3.2 * scale);
    this.renderer.explosionFlash(x, y, z, scale);
    this.shake(0.35 + 0.3 * scale, x, z);
    this.audio.play(scale > 1.3 ? 'bigExplosion' : 'explosion', { x, z }, Math.min(1.4, 0.7 + scale * 0.4));
  }

  scorch(x, y, z, size) {
    this.decals.add(x, y, z, size * 1.4);
  }

  fireLick(x, y, z, size = 1) {
    this.add.spawn(x + rnd(0.4 * size), y, z + rnd(0.4 * size), rnd(0.5), 2 + Math.random() * 3, rnd(0.5),
      0.35 + Math.random() * 0.35, 1.3 * size, 0.3 * size, COL.yellow, COL.red, 0.9, 1, -3);
  }

  smokePuff(x, y, z, dark = false, size = 1) {
    this.smoke.spawn(x + rnd(0.3), y, z + rnd(0.3), rnd(0.5), 1.5 + Math.random() * 1.5, rnd(0.5),
      1 + Math.random() * 0.8, 0.8 * size, 2.6 * size, dark ? COL.smokeDark : COL.smoke, COL.smokeDark, dark ? 0.75 : 0.5, 1, -1);
  }

  tireSmoke(x, y, z, vx, vz) {
    this.smoke.spawn(x + rnd(0.2), y + 0.2, z + rnd(0.2), vx * 0.2 + rnd(0.6), 0.6 + Math.random(), vz * 0.2 + rnd(0.6),
      0.7 + Math.random() * 0.5, 0.7, 2.4, COL.smokeLight, COL.smoke, 0.32, 1.5, -0.5);
  }

  boostFlame(x, y, z, dx, dz, color = COL.cyan) {
    this.add.spawn(x, y, z, -dx * 9 + rnd(0.8), rnd(0.5), -dz * 9 + rnd(0.8), 0.13 + Math.random() * 0.08, 0.9, 0.2, COL.white, color, 1, 3);
  }

  dust(x, y, z, count = 6, size = 1) {
    for (let i = 0, c = this.n(count, x, z); i < c; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 4;
      this.smoke.spawn(x, y + 0.2, z, Math.cos(a) * s, 0.5 + Math.random(), Math.sin(a) * s, 0.7 + Math.random() * 0.5, 1 * size, 3 * size, COL.dust, COL.smoke, 0.4, 2.5, 0);
    }
  }

  pickupBurst(x, y, z, color) {
    const c = new THREE.Color(color);
    for (let i = 0; i < this.n(18); i++) {
      const a = (i / 18) * Math.PI * 2;
      this.add.spawn(x, y, z, Math.cos(a) * 7, 2 + Math.random() * 3, Math.sin(a) * 7, 0.5, 0.6, 0.1, COL.white, c, 1, 3);
    }
    this.ring(x, 0, z, 4, 0.35, color);
  }

  update(dt) {
    const scale = this.renderer.pixelScale;
    this.add.update(dt, scale);
    this.smoke.update(dt, scale);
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
