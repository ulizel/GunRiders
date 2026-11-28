// Energy moves: universal tricks every rider has, powered by one regenerating meter.
// They sit in the same switchable item list as pickup weapons (see Loadout).

import { findTarget } from './targeting.js';

export const MOVES = {
  freeze: { name: 'FREEZE', cost: 50, color: 0x7fdcff, aim: { cone: 0.3, range: 60 },
    speed: 62, life: 1.2, damage: 4, duration: 1.8 },
  shield: { name: 'SHIELD', cost: 40, color: 0xffe066, duration: 2.6 },
  jump: { name: 'JUMP', cost: 25, color: 0xa0ff9a, lift: 13 },
  mine: { name: 'MINE', cost: 35, color: 0xff5a3a,
    arm: 0.6, life: 25, trigger: 2.8, blast: { radius: 5, damage: 34, force: 14, lift: 11, scale: 1.1 } },
};
// Order = hotkeys 1-4: Shield first, the panic button sits under the strongest finger.
export const MOVE_ORDER = ['shield', 'freeze', 'jump', 'mine'];

export class EnergyMoves {
  constructor(vehicle) {
    this.v = vehicle;
    this.max = 100;
    this.energy = 100;
    this.regen = 9; // per second: a full bar in ~11 s
  }

  can(id) { return this.energy >= MOVES[id].cost && this.v.alive && this.v.frozen <= 0; }

  update(dt) {
    this.energy = Math.min(this.max, this.energy + this.regen * dt);
  }

  /** Returns false when the move can't be used right now. */
  use(id, game) {
    const v = this.v, b = v.body, m = MOVES[id];
    if (!this.can(id) || (id === 'jump' && !b.grounded)) return false;
    this.energy -= m.cost;
    if (id === 'freeze') {
      const t = findTarget(v, game, 0.3, 60);
      const p = v.localToWorld(0, 1.3, 2.4);
      const h = t ? Math.atan2(t.body.x - p.x, t.body.z - p.z) : b.h;
      game.projectiles.launch('freeze', v, p.x, p.y, p.z, h, m);
      game.audio.play('freeze', p, 0.8);
    } else if (id === 'shield') {
      v.shield = m.duration;
      game.audio.play('shield', b, 1);
    } else if (id === 'jump') {
      b.launch(m.lift);
      game.effects.dust(b.x, b.y, b.z, 10, 1.3);
      game.audio.play('boost', b, 0.8);
    } else if (id === 'mine') {
      const p = v.localToWorld(0, 0, -3);
      game.projectiles.mine(v, p.x, p.z, m);
      game.audio.play('ui', p, 1);
    }
    game.events.emit('energyMove', { vehicle: v, id });
    return true;
  }
}
