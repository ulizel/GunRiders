// The one switchable item list: pickup weapons you carry + the four energy moves.
//   prev / next  (Q / E, mouse wheel, d-pad, touch arrows)  step through the list
//   use          (K, right click, LB, touch USE)            fires the selected item
// A freshly picked-up weapon is auto-selected. Bots may also set `controls.select`.

import { ARSENAL, ARSENAL_ORDER } from './Arsenal.js';
import { MOVES, MOVE_ORDER } from './EnergyMoves.js';
import { findTarget } from './targeting.js';

export class Loadout {
  constructor(vehicle) {
    this.v = vehicle;
    this.selected = 'freeze';
    this.was = { prev: false, next: false, use: false };
    this.denied = 0; // HUD flash when using something that isn't ready
  }

  /** Current list, in display order. Weapons appear only while you have ammo. */
  slots() {
    const v = this.v, out = [];
    for (const id of ARSENAL_ORDER) {
      const n = v.arsenal.ammo[id];
      if (n > 0) out.push({ id, kind: 'weapon', name: ARSENAL[id].name, color: ARSENAL[id].color, count: n, ready: true });
    }
    for (const id of MOVE_ORDER) {
      const m = MOVES[id];
      out.push({ id, kind: 'move', name: m.name, color: m.color, cost: m.cost, ready: v.energy.can(id) });
    }
    return out;
  }

  get current() { return this.slots().find((s) => s.id === this.selected) || this.slots()[0]; }

  select(id) { if (this.slots().some((s) => s.id === id)) this.selected = id; }

  /** Manual or automatic change of the selected item: announced so the HUD can pop a tag. */
  announce(game, dir = 0) {
    game.events.emit('loadout:switch', { vehicle: this.v, slot: this.current, dir });
    if (this.v.isLocal) game.audio.play('switch');
  }

  step(dir) {
    const list = this.slots();
    const i = Math.max(0, list.findIndex((s) => s.id === this.selected));
    this.selected = list[(i + dir + list.length) % list.length].id;
  }

  /** Target the selected item would aim at (drives the HUD reticle). */
  lockTarget(game) {
    const id = this.current.id;
    if (ARSENAL[id]) return this.v.arsenal.lockTarget(game, id);
    if (id === 'freeze' && this.v.energy.can('freeze')) return findTarget(this.v, game, MOVES.freeze.aim.cone, MOVES.freeze.aim.range);
    return null;
  }

  onPickup(id) { if (ARSENAL[id]) { this.selected = id; this.announce(this.v.game); } }

  update(dt, c, game) {
    const edge = (k) => c[k] && !this.was[k];
    this.denied = Math.max(0, this.denied - dt);
    if (c.select) this.select(c.select);
    if (edge('prev')) { this.step(-1); this.announce(game, -1); }
    if (edge('next')) { this.step(1); this.announce(game, 1); }
    // Weapon ran dry: fall forward to the next item
    if (!this.slots().some((s) => s.id === this.selected)) this.selected = this.slots()[0].id;
    if (edge('use')) {
      const id = this.selected;
      const ok = ARSENAL[id] ? this.v.arsenal.fire(game, id) : this.v.energy.use(id, game);
      if (!ok && this.v.isLocal) { this.denied = 0.4; game.audio.play('warn'); }
    }
    for (const k in this.was) this.was[k] = !!c[k];
  }
}
