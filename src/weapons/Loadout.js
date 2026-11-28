// Two separate channels, so nothing urgent ever hides behind a switch:
//   weapons  pickup weapons you carry. prev / next (Q / E, wheel, gamepad B, touch ⟳) cycle them,
//            use (R, right click, LB, touch WEAPON) fires the selected one.
//   moves    Shield, Freeze, Jump, Mine. Each has its own button (1-4, d-pad, touch icons) and
//            fires instantly when you have the energy: no switching.
// A freshly picked-up weapon is auto-selected. Bots set `controls.select` + `use`, or `controls.move`.

import { ARSENAL, ARSENAL_ORDER } from './Arsenal.js';
import { MOVES, MOVE_ORDER } from './EnergyMoves.js';
import { findTarget } from './targeting.js';

export class Loadout {
  constructor(vehicle) {
    this.v = vehicle;
    this.selected = null; // weapon id, or null when you carry nothing
    this.was = { prev: false, next: false, use: false, move: null };
    this.denied = 0; // HUD shake on the weapon card
    this.deniedMove = null; // which move tile to shake
  }

  /** Weapons you carry, in display order. */
  slots() {
    const v = this.v, out = [];
    for (const id of ARSENAL_ORDER) {
      const n = v.arsenal.ammo[id];
      if (n > 0) out.push({ id, kind: 'weapon', name: ARSENAL[id].name, color: ARSENAL[id].color, count: n, ready: true });
    }
    return out;
  }

  /** The four moves with their current availability. */
  moves() {
    return MOVE_ORDER.map((id) => ({ id, kind: 'move', name: MOVES[id].name, color: MOVES[id].color, cost: MOVES[id].cost, ready: this.v.energy.can(id) }));
  }

  /** Selected weapon slot, or null. */
  get current() { return this.slots().find((s) => s.id === this.selected) || null; }

  select(id) { if (this.slots().some((s) => s.id === id)) this.selected = id; }

  /** Manual or automatic weapon change: announced so the HUD can pop a tag. */
  announce(game, dir = 0) {
    const slot = this.current;
    if (!slot) return;
    game.events.emit('loadout:switch', { vehicle: this.v, slot, dir });
    if (this.v.isLocal) game.audio.play('switch');
  }

  step(dir) {
    const list = this.slots();
    if (!list.length) return false;
    const i = Math.max(0, list.findIndex((s) => s.id === this.selected));
    this.selected = list[(i + dir + list.length) % list.length].id;
    return list.length > 1;
  }

  /** Target the selected weapon would aim at (drives the HUD reticle). With no weapon, show Freeze's aim. */
  lockTarget(game) {
    const id = this.current?.id;
    if (id) return this.v.arsenal.lockTarget(game, id);
    if (this.v.energy.can('freeze')) return findTarget(this.v, game, MOVES.freeze.aim.cone, MOVES.freeze.aim.range);
    return null;
  }

  get aimColor() { return this.current ? this.current.color : MOVES.freeze.color; }

  onPickup(id) { if (ARSENAL[id]) { this.selected = id; this.announce(this.v.game); } }

  deny(game, move = null) {
    if (!this.v.isLocal) return;
    if (move) this.deniedMove = move; else this.denied = 0.4;
    this.deniedT = 0.4;
    game.audio.play('deny');
  }

  update(dt, c, game) {
    const edge = (k) => c[k] && !this.was[k];
    this.denied = Math.max(0, this.denied - dt);
    if (this.deniedMove && (this.deniedT -= dt) <= 0) this.deniedMove = null;
    if (c.select) this.select(c.select);
    // Weapon ran dry: fall forward to the next one you carry
    if (!this.current) this.selected = this.slots()[0]?.id || null;
    for (const [k, dir] of [['prev', -1], ['next', 1]]) {
      if (edge(k) && this.step(dir)) this.announce(game, dir);
    }
    if (edge('use')) {
      const id = this.selected;
      // Cooling down between shots is silent; only "nothing to fire" gets the cue
      if (!id) this.deny(game);
      else if (!this.v.arsenal.fire(game, id) && this.v.arsenal.cd <= 0) this.deny(game);
    }
    if (c.move && c.move !== this.was.move && MOVES[c.move]) {
      if (!this.v.energy.use(c.move, game)) this.deny(game, c.move);
    }
    this.was.prev = !!c.prev; this.was.next = !!c.next; this.was.use = !!c.use; this.was.move = c.move || null;
  }
}
