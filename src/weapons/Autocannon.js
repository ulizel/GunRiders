// Primary weapon: twin hood cannons. Infinite ammo, governed by heat.
import { findTarget } from './targeting.js';
import { wrapAngle } from '../util/math.js';

export class Autocannon {
  static def = {
    name: 'Twin Autocannon',
    rate: 13,          // shots/s (alternating barrels)
    damage: 4,
    speed: 95,
    heatPerShot: 0.042,
    coolRate: 0.55,
    cooldownTo: 0.35,  // overheated guns unlock below this heat
    spread: 0.025,
    assistCone: 0.3,   // radians either side
    range: 60,
  };

  constructor(vehicle) {
    this.v = vehicle;
    this.d = Autocannon.def;
    this.heat = 0;
    this.overheated = false;
    this.timer = 0;
    this.side = 0;
  }

  update(dt, firing, game) {
    const d = this.d;
    this.timer -= dt;
    if (this.overheated) {
      this.heat -= d.coolRate * 1.3 * dt;
      if (this.heat <= d.cooldownTo) this.overheated = false;
    } else if (!firing) {
      this.heat = Math.max(0, this.heat - d.coolRate * dt);
    }
    if (!firing || this.overheated) { this.timer = Math.max(this.timer, 0); return; }
    while (this.timer <= 0) {
      this.timer += 1 / d.rate;
      this.fire(game);
      this.heat += d.heatPerShot;
      if (this.heat >= 1) {
        this.heat = 1; this.overheated = true;
        if (this.v.isLocal) game.audio.play('overheat');
        break;
      }
    }
  }

  fire(game) {
    const v = this.v, b = v.body, d = this.d;
    // Aim assist: bend shots toward the best target within a modest cone.
    let h = b.h;
    const t = findTarget(v, game, d.assistCone, d.range);
    if (t) {
      const tb = t.body;
      const dist = Math.hypot(tb.x - b.x, tb.z - b.z);
      const lead = dist / d.speed;
      const want = Math.atan2(tb.x + tb.vx * lead - b.x, tb.z + tb.vz * lead - b.z);
      h += Math.max(-d.assistCone, Math.min(d.assistCone, wrapAngle(want - h)));
    }
    h += (Math.random() - 0.5) * d.spread * 2;
    const m = v.def.mounts.guns[this.side++ % 2];
    const p = v.localToWorld(m[0], m[1], m[2]);
    const dx = Math.sin(h), dz = Math.cos(h);
    game.projectiles.bullet(v, p.x, p.y, p.z, dx, dz, d.speed, d.damage * v.damageMult);
    // On hills, tilt the shot toward the target's height (flat ground: no change)
    if (t) { const tb = t.body, dist = Math.hypot(tb.x - p.x, tb.z - p.z); game.projectiles.items[game.projectiles.items.length - 1].vy = (tb.y + 0.9 - p.y) / Math.max(0.05, dist / d.speed); }
    game.effects.muzzle(p.x, p.y, p.z, dx, dz);
    game.audio.play('gun', p, v.isLocal ? 0.8 : 0.5);
    v.recoil = 1;
  }

  get readout() { return { heat: this.heat, overheated: this.overheated }; }
}
