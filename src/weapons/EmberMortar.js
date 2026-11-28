// EMBERJACK signature: a lobbed slag shell that bursts into a pool of molten fire.
// Arcs over cover; aims at a locked target or a point ahead of the car.
import { GRAVITY } from '../config.js';
import { findTarget } from './targeting.js';

export class EmberMortar {
  static def = {
    name: 'Ember Mortar',
    description: 'Lobs a slag shell over cover. Bursts into a pool of molten fire.',
    recharge: 4.2,     // seconds
    lockCone: 0.6,
    range: 48,
    defaultDist: 22,
    blast: { radius: 6.5, damage: 42, force: 16, lift: 9, scale: 1.4 },
    firePool: { radius: 3.6, duration: 4.5, dps: 14 },
  };

  constructor(vehicle) {
    this.v = vehicle;
    this.d = EmberMortar.def;
    this.charge = 1;
    this.wasPressed = false;
  }

  update(dt, pressed, game) {
    this.charge = Math.min(1, this.charge + dt / this.d.recharge);
    const edge = pressed && !this.wasPressed;
    this.wasPressed = pressed;
    if (edge && this.charge >= 1) this.fire(game);
  }

  fire(game) {
    const v = this.v, b = v.body, d = this.d;
    this.charge = 0;
    const m = v.def.mounts.special;
    const o = v.localToWorld(m[0], m[1], m[2]);
    let tx, tz, ty = 0;
    const t = findTarget(v, game, d.lockCone, d.range);
    const T = (dist) => Math.min(1.35, Math.max(0.55, dist / 28));
    if (t) {
      const tb = t.body;
      const dist = Math.hypot(tb.x - o.x, tb.z - o.z);
      const ft = T(dist);
      tx = tb.x + tb.vx * ft * 0.9; tz = tb.z + tb.vz * ft * 0.9; ty = tb.y;
    } else {
      const ahead = d.defaultDist + Math.max(0, b.vF) * 0.5;
      tx = b.x + b.fx * ahead; tz = b.z + b.fz * ahead;
      ty = game.arena.heightAt(tx, tz);
    }
    const dx = tx - o.x, dz = tz - o.z;
    const ft = T(Math.hypot(dx, dz));
    const g = GRAVITY * 0.85;
    const vy = (ty - o.y + 0.5 * g * ft * ft) / ft;
    game.projectiles.shell(v, o.x, o.y, o.z, dx / ft, vy, dz / ft, d);
    game.effects.muzzle(o.x, o.y, o.z, 0, 0);
    game.effects.smokePuff(o.x, o.y, o.z, true, 1.2);
    game.audio.play('mortar', o, 1);
    if (v.isLocal) game.effects.shake(0.15);
    v.body.applyImpulse(-b.fx * 1800, -b.fz * 1800);
  }

  get readout() { return { ready: this.charge }; }
}
