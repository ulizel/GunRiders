// Pickup weapons every rider can carry. One inventory slot per weapon type, a selected
// slot, fire on the "weapon" input, cycle on the "cycle" input. Add a weapon by adding an
// entry to ARSENAL (and a pickup type in world/Pickups.js).

import { findTarget } from './targeting.js';

export const ARSENAL = {
  seekers: {
    name: 'SEEKER', label: 'SEEKERS', color: 0x45e0ff, perPickup: 4, max: 8, cooldown: 0.4,
    lock: { cone: 0.9, range: 70 },   // homing: shows the lock-on reticle
    speed: 26, maxSpeed: 48, accel: 40, turn: 3.2, life: 3.2,
    blast: { radius: 3.6, damage: 24, force: 10, lift: 5, scale: 0.8 },
  },
  power: {
    name: 'POWER', label: 'POWER MISSILE', color: 0xff8a2a, perPickup: 1, max: 3, cooldown: 0.8,
    aim: { cone: 0.22, range: 55 },  // unguided, but a light aim assist on launch
    speed: 30, maxSpeed: 70, accel: 60, life: 2.6, arm: 0.1,
    blast: { radius: 6, damage: 55, force: 24, lift: 11, scale: 1.6 },
  },
  ricochet: {
    name: 'RICOCHET', label: 'RICOCHET', color: 0xd070ff, perPickup: 3, max: 6, cooldown: 0.5,
    aim: { cone: 0.18, range: 50 },
    speed: 40, life: 3.4, maxBounces: 5, damage: 12, perBounce: 7,
    blast: { radius: 2.5, force: 8, lift: 3, scale: 0.5 },
  },
};
export const ARSENAL_ORDER = ['seekers', 'power', 'ricochet'];

export class Arsenal {
  constructor(vehicle) {
    this.v = vehicle;
    this.ammo = Object.fromEntries(ARSENAL_ORDER.map((k) => [k, 0]));
    this.selected = 'seekers';
    this.cd = 0;
    this.wasFire = false;
    this.wasCycle = false;
  }

  get current() { return ARSENAL[this.selected]; }
  get total() { return ARSENAL_ORDER.reduce((n, k) => n + this.ammo[k], 0); }

  give(id) {
    const d = ARSENAL[id];
    const had = this.ammo[this.selected] > 0;
    this.ammo[id] = Math.min(d.max, this.ammo[id] + d.perPickup);
    if (!had) this.selected = id; // auto-select when nothing else is armed
  }

  canTake(id) { return this.ammo[id] < ARSENAL[id].max; }

  /** Next weapon type that has ammo (wraps around). */
  cycle() {
    const i = ARSENAL_ORDER.indexOf(this.selected);
    for (let k = 1; k <= ARSENAL_ORDER.length; k++) {
      const id = ARSENAL_ORDER[(i + k) % ARSENAL_ORDER.length];
      if (this.ammo[id] > 0) { this.selected = id; return; }
    }
  }

  /** The target the selected weapon would lock onto (used by the HUD reticle and seekers). */
  lockTarget(game) {
    const d = this.current;
    if (this.ammo[this.selected] <= 0) return null;
    const l = d.lock || d.aim;
    return findTarget(this.v, game, l.cone, l.range);
  }

  update(dt, fire, cycle, game) {
    this.cd -= dt;
    if (cycle && !this.wasCycle) { this.cycle(); game.audio.play('ui', this.v.body, this.v.isLocal ? 1 : 0); }
    this.wasCycle = cycle;
    if (this.ammo[this.selected] <= 0) this.cycle();
    if (fire && !this.wasFire && this.cd <= 0 && this.ammo[this.selected] > 0) this.fire(game);
    this.wasFire = fire;
  }

  fire(game) {
    const v = this.v, d = this.current, id = this.selected;
    this.ammo[id]--;
    this.cd = d.cooldown;
    const side = this.ammo[id] % 2 ? -0.9 : 0.9;
    const p = v.localToWorld(id === 'seekers' ? side : 0, 1.5, id === 'seekers' ? 0.4 : 2.2);
    const target = this.lockTarget(game);
    if (id === 'seekers') {
      game.projectiles.rocket(v, p.x, p.y, p.z, v.body.h, target, d);
      game.audio.play('rocket', p, 0.9);
    } else {
      // Aim assist: start the shot pointed at a target inside the narrow cone
      let h = v.body.h;
      if (target) h = Math.atan2(target.body.x - p.x, target.body.z - p.z);
      game.projectiles.launch(id, v, p.x, id === 'ricochet' ? 1.0 : p.y, p.z, h, d);
      game.audio.play(id === 'power' ? 'mortar' : 'rocket', p, 1);
      if (id === 'power') v.body.applyImpulse(-v.body.fx * 2600, -v.body.fz * 2600);
    }
    game.effects.smokePuff(p.x, p.y, p.z, false, 1);
    if (!this.ammo[id]) this.cycle();
  }
}
