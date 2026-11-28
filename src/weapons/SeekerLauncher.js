// Pickup weapon shared by every rider: Lamplighter seeker rockets.
import { findTarget } from './targeting.js';

export class SeekerLauncher {
  static def = {
    name: 'Seeker Rockets',
    speed: 26, maxSpeed: 48, accel: 40, turn: 3.2, life: 3.2,
    cooldown: 0.4,
    lockCone: 0.9, range: 70,
    blast: { radius: 3.6, damage: 24, force: 10, lift: 5, scale: 0.8 },
  };

  constructor(vehicle) {
    this.v = vehicle;
    this.d = SeekerLauncher.def;
    this.ammo = 0;
    this.cd = 0;
    this.wasPressed = false;
  }

  update(dt, pressed, game) {
    this.cd -= dt;
    const edge = pressed && !this.wasPressed;
    this.wasPressed = pressed;
    if (edge && this.ammo > 0 && this.cd <= 0) this.fire(game);
  }

  fire(game) {
    const v = this.v;
    this.ammo--;
    this.cd = this.d.cooldown;
    const side = this.ammo % 2 ? -0.9 : 0.9;
    const p = v.localToWorld(side, 1.5, 0.4);
    const target = findTarget(v, game, this.d.lockCone, this.d.range);
    game.projectiles.rocket(v, p.x, p.y, p.z, v.body.h, target, this.d);
    game.audio.play('rocket', p, 0.9);
    game.effects.smokePuff(p.x, p.y, p.z, false, 1);
  }
}
