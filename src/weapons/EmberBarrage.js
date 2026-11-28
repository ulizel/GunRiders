// EMBERJACK ultimate: EMBER BARRAGE. A charge meter fills from damage dealt, wrecks,
// drifting and (slowly) time. When full, the roof mortar dumps a volley of slag shells onto
// the nearest rivals; each shell bursts into a pool of molten fire.
import { GRAVITY } from '../config.js';
import { findTarget } from './targeting.js';

export class EmberBarrage {
  static def = {
    name: 'EMBER BARRAGE',
    description: 'Ultimate: a volley of slag shells onto every nearby rival.',
    shells: 5,
    interval: 0.18,      // seconds between shells
    range: 60,
    passive: 1 / 80,     // charge per second just by surviving (full in 80 s)
    perDamage: 1 / 150,  // charge per point of damage dealt
    perWreck: 0.3,
    perDrift: 0.04,      // per second of committed drift
    blast: { radius: 5.5, damage: 32, force: 14, lift: 9, scale: 1.2 },
    firePool: { radius: 3.2, duration: 4, dps: 12 },
  };

  constructor(vehicle) {
    this.v = vehicle;
    this.d = EmberBarrage.def;
    this.charge = 0;
    this.queue = 0;      // shells still to launch in the current volley
    this.timer = 0;
    this.targets = [];
    this.wasPressed = false;
  }

  get ready() { return this.charge >= 1; }

  addCharge(k) {
    if (this.queue > 0) return;
    const was = this.ready;
    this.charge = Math.min(1, this.charge + k);
    if (!was && this.ready) this.v.game.events.emit('ultimate:ready', { vehicle: this.v });
  }

  update(dt, pressed, game) {
    this.addCharge(dt * this.d.passive + (this.v.body.drifting ? dt * this.d.perDrift : 0));
    if (pressed && !this.wasPressed && this.ready) this.start(game);
    this.wasPressed = pressed;
    if (this.queue > 0) {
      this.timer -= dt;
      if (this.timer <= 0) { this.fireShell(game, this.d.shells - this.queue); this.queue--; this.timer = this.d.interval; }
    }
  }

  start(game) {
    const v = this.v;
    this.charge = 0;
    this.queue = this.d.shells;
    this.timer = 0;
    // Nearest rivals in range, any direction
    this.targets = game.vehicles
      .filter((o) => o !== v && o.alive && o.team !== v.team)
      .map((o) => ({ o, d: Math.hypot(o.body.x - v.body.x, o.body.z - v.body.z) }))
      .filter((t) => t.d < this.d.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map((t) => t.o);
    game.events.emit('ultimate:used', { vehicle: v });
    if (v.isLocal) game.effects.shake(0.3);
  }

  fireShell(game, i) {
    const v = this.v, b = v.body, d = this.d;
    const m = v.def.mounts.special;
    const o = v.localToWorld(m[0], m[1], m[2]);
    const T = (dist) => Math.min(1.4, Math.max(0.55, dist / 28));
    let tx, tz, ty;
    const t = this.targets.length ? this.targets[i % this.targets.length] : findTarget(v, game, 0.8, d.range);
    if (t && t.alive) {
      const tb = t.body, ft = T(Math.hypot(tb.x - o.x, tb.z - o.z));
      // lead the target and scatter a little so the volley blankets the area
      tx = tb.x + tb.vx * ft * 0.9 + (Math.random() - 0.5) * 4;
      tz = tb.z + tb.vz * ft * 0.9 + (Math.random() - 0.5) * 4;
      ty = tb.y;
    } else {
      const ahead = 16 + i * 5, spread = (i - 2) * 0.25;
      tx = b.x + Math.sin(b.h + spread) * ahead; tz = b.z + Math.cos(b.h + spread) * ahead;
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
    b.applyImpulse(-b.fx * 900, -b.fz * 900);
  }
}
