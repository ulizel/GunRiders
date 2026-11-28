// AI controller (same interface as LocalController: update(dt, vehicle, game) fills vehicle.controls).
// Bots drive with identical physics and play fair:
//   * Perception: they only know about enemies they can SEE (range + line of sight through
//     buildings, rocks and dunes) or that just shot them, and remember a last-seen spot briefly.
//   * Decisions: attack (flank + fire after a reaction delay), hunt (check the last-known spot),
//     retreat (critically hurt: run, shield, mine, grab repair), seek (weapons / energy), patrol.
//   * Target choice favors close, wounded and threatening enemies, with per-bot personality and
//     a little randomness so behavior isn't predictable.

import { MOVES } from '../weapons/EnergyMoves.js';
import { clamp, wrapAngle } from '../util/math.js';
import { pointInCollider } from '../physics/collision.js';
import { hasLineOfSight } from '../weapons/targeting.js';

const SIGHT = 70;        // meters a bot can see an enemy (with line of sight)
const MEMORY = 5;        // seconds a last-seen position stays useful
const PICKUP_SIGHT = 90; // pickups glow: visible from further away

export class BotController {
  constructor(skill = 0.5) {
    this.skill = skill;      // 0..1: accuracy, aggression, reaction time
    const r = Math.random;
    // Personality: every bot plays a little differently
    this.aggression = 0.35 + r() * 0.65;            // how eagerly it commits to fights
    this.caution = 0.18 + r() * 0.17;               // health share at which it retreats
    this.reaction = 0.6 - skill * 0.35 + r() * 0.25; // seconds before opening fire on a new sighting
    this.aimError = (1 - skill) * 0.12 + r() * 0.05;
    this.flank = r() < 0.5 ? -1 : 1;
    this.target = null;
    this.retarget = 0;
    this.memory = new Map(); // enemy -> { x, z, t }
    this.spottedAt = 0;
    this.mode = 'patrol';
    this.wander = null;
    this.stuck = 0;
    this.reverse = 0;
    this.reverseSteer = 0;
    this.strafe = this.flank;
    this.strafeTimer = 0;
    this.fireHold = 0;
  }

  /** Can this bot perceive `o` right now? */
  sees(v, o, game) {
    const dx = o.body.x - v.body.x, dz = o.body.z - v.body.z;
    if (dx * dx + dz * dz > SIGHT * SIGHT) return false;
    return hasLineOfSight(game, v.body.x, v.body.z, o.body.x, o.body.z, 1.2);
  }

  /** Refresh what the bot knows about enemies (staggered: not every tick). */
  perceive(v, game) {
    const now = game.time;
    for (const o of game.vehicles) {
      if (o === v || !o.alive || o.team === v.team) { this.memory.delete(o); continue; }
      const shotMe = o === v.lastAttacker && now - v.lastAttackTime < 1.5; // being shot reveals the shooter
      if (shotMe || this.sees(v, o, game)) this.memory.set(o, { x: o.body.x, z: o.body.z, t: now, visible: true });
      else { const m = this.memory.get(o); if (m) { m.visible = false; if (now - m.t > MEMORY) this.memory.delete(o); } }
    }
  }

  /** Lower score = better target: close, wounded, threatening, the one we're already on. */
  pickTarget(v, game) {
    let best = null, bs = Infinity;
    for (const [o, m] of this.memory) {
      const d = Math.hypot(m.x - v.body.x, m.z - v.body.z);
      const hp = o.health / o.maxHealth;
      let score = d + hp * 45 * this.aggression + (m.visible ? 0 : 25);
      if (o === v.lastAttacker && game.time - v.lastAttackTime < 3) score -= 22;
      if (o === this.target) score -= 12;  // stick with a fight
      if (hp < 0.3) score -= 15;            // smell blood
      score += Math.random() * 10;
      if (score < bs) { bs = score; best = o; }
    }
    if (best !== this.target) this.spottedAt = game.time;
    this.target = best;
  }

  nearestPickup(game, types, b) {
    const p = game.pickups.nearest(types, b.x, b.z);
    return p && Math.hypot(p.x - b.x, p.z - b.z) < PICKUP_SIGHT ? p : null;
  }

  update(dt, v, game) {
    const c = v.controls, b = v.body;
    c.fire = c.use = c.prev = c.next = c.ultimate = c.boost = c.handbrake = false;
    c.select = null; c.move = null;
    // Same buttons as a player: a move has its own button, a weapon is selected then fired
    const useItem = (id) => { if (MOVES[id]) c.move = id; else { c.select = id; c.use = true; } };

    // --- Perception & target choice (staggered for performance and human-like reaction) ---
    this.retarget -= dt;
    if (this.retarget <= 0) {
      this.retarget = 0.35 + Math.random() * 0.3;
      this.perceive(v, game);
      this.pickTarget(v, game);
    }
    // Only chase what we actually know about (memory can be cleared between re-thinks)
    const mem = this.target && this.target.alive ? this.memory.get(this.target) : null;
    const t = mem ? this.target : null;
    const visible = !!mem?.visible;

    // --- Decide what to do ---
    const hp = v.health / v.maxHealth;
    let gx, gz, attacking = false;
    const repair = hp < 0.5 ? this.nearestPickup(game, 'repair', b) : null;
    if (hp < this.caution && (t || repair)) this.mode = 'retreat';
    else if (t && visible) this.mode = 'attack';
    else if (t) this.mode = 'hunt';
    else this.mode = 'patrol';
    const seekArms = v.arsenal.total === 0 && (!t || !visible || Math.hypot(mem.x - b.x, mem.z - b.z) > 40);
    const arms = seekArms ? this.nearestPickup(game, ['seekers', 'power', 'ricochet'], b) : null;
    const cell = v.energy.energy < 30 && this.mode !== 'attack' ? this.nearestPickup(game, 'cell', b) : null;

    if (this.mode === 'retreat') {
      if (repair) { gx = repair.x; gz = repair.z; }
      else {
        // Run directly away from the threat; boost if possible
        const ax = b.x - mem.x, az = b.z - mem.z, l = Math.hypot(ax, az) || 1;
        gx = b.x + (ax / l) * 40; gz = b.z + (az / l) * 40;
      }
      if (b.boostMeter > 0.3) c.boost = true;
      if (t && visible) {
        const dist = Math.hypot(t.body.x - b.x, t.body.z - b.z);
        const ang = Math.abs(wrapAngle(Math.atan2(t.body.x - b.x, t.body.z - b.z) - b.h));
        if (dist < 25 && v.energy.can('shield') && Math.random() < dt * 2) useItem('shield');
        if (ang > 2.2 && dist < 20 && v.energy.can('mine') && Math.random() < dt * 2) useItem('mine');
      }
    } else if (arms && this.mode !== 'attack') {
      gx = arms.x; gz = arms.z;
    } else if (cell) {
      gx = cell.x; gz = cell.z;
    } else if (this.mode === 'attack') {
      const tb = t.body;
      const dist = Math.hypot(tb.x - b.x, tb.z - b.z);
      const lead = clamp(dist / 40, 0, 1) * (0.4 + this.skill * 0.6);
      gx = tb.x + tb.vx * lead; gz = tb.z + tb.vz * lead;
      attacking = true;
      // Flank: approach at an angle instead of head-on; peel off when too close
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) { this.strafe = Math.random() < 0.7 ? this.flank : -this.flank; this.strafeTimer = 2 + Math.random() * 2.5; }
      const px = -(tb.z - b.z) / (dist || 1), pz = (tb.x - b.x) / (dist || 1);
      if (dist < 12) { gx = tb.x + px * 14 * this.strafe; gz = tb.z + pz * 14 * this.strafe; }
      else if (dist < 40 && this.aggression < 0.8) { gx += px * 8 * this.strafe; gz += pz * 8 * this.strafe; }
    } else if (this.mode === 'hunt') {
      // Go check where we last saw them
      gx = mem.x; gz = mem.z;
      if (Math.hypot(gx - b.x, gz - b.z) < 8) this.memory.delete(t);
    } else {
      // Patrol: wander between random points (never homing in on anyone it can't see)
      const lim = game.arena.half * 0.75;
      if (!this.wander || Math.hypot(this.wander.x - b.x, this.wander.z - b.z) < 10 || game.time > this.wander.until) {
        const nav = game.arena.def.nav; // city: wander between street crossings, not into buildings
        const n = nav ? nav[(Math.random() * nav.length) | 0] : { x: (Math.random() - 0.5) * 2 * lim, z: (Math.random() - 0.5) * 2 * lim };
        this.wander = { x: n.x, z: n.z, until: game.time + 10 + Math.random() * 8 };
      }
      gx = this.wander.x; gz = this.wander.z;
    }

    // --- Route around buildings via street nodes when the goal is out of sight ---
    const nav = game.arena.def.nav;
    if (nav) {
      this.navTimer = (this.navTimer || 0) - dt;
      if (this.navTimer <= 0) {
        this.navTimer = 0.5 + Math.random() * 0.2;
        this.waypoint = hasLineOfSight(game, b.x, b.z, gx, gz, 1.6) ? null : this.pickWaypoint(nav, b, gx, gz, game);
      }
      if (this.waypoint) {
        if (Math.hypot(this.waypoint.x - b.x, this.waypoint.z - b.z) < 7) this.navTimer = 0; // reached: re-plan
        else { gx = this.waypoint.x; gz = this.waypoint.z; }
      }
    }

    // --- Steering toward goal with obstacle probes ---
    let desired = Math.atan2(gx - b.x, gz - b.z);
    const look = 5 + Math.max(0, b.vF) * 0.35;
    const cols = game.arena.colliders;
    const blockedAt = (ang, dist) => {
      const x = b.x + Math.sin(ang) * dist, z = b.z + Math.cos(ang) * dist;
      for (let i = 0; i < cols.length; i++) {
        const col = cols[i];
        if (col.active && col.top - game.arena.heightAt(col.x, col.z) > 1.6 && pointInCollider(x, z, col, 1.2)) return true;
      }
      return false;
    };
    if (blockedAt(b.h, look)) {
      const left = blockedAt(b.h + 0.7, look * 0.8), right = blockedAt(b.h - 0.7, look * 0.8);
      desired = b.h + (left && !right ? -1.1 : right && !left ? 1.1 : (wrapAngle(desired - b.h) > 0 ? 1.1 : -1.1));
    }
    const diff = wrapAngle(desired - b.h);
    c.steer = clamp(-diff * 2.2, -1, 1);
    c.throttle = Math.abs(diff) > 1.8 ? 0.45 : 1;
    if (Math.abs(diff) > 1.0 && b.vF > 12 && this.skill > 0.3) c.handbrake = true;

    // --- Defensive energy: shield when under fire and hurt ---
    if (this.mode !== 'retreat' && game.time - v.lastAttackTime < 0.4 && hp < 0.6 && v.energy.can('shield') && Math.random() < 0.08 * this.skill) useItem('shield');

    // --- Unstick ---
    if (this.reverse > 0) {
      this.reverse -= dt;
      c.throttle = -1;
      c.steer = this.reverseSteer;
      c.handbrake = false;
    } else {
      if (c.throttle > 0 && b.speed < 2 && b.grounded) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
      if (this.stuck > 0.9) {
        this.stuck = 0; this.reverse = 0.9 + Math.random() * 0.5; this.reverseSteer = Math.random() < 0.5 ? -1 : 1;
        if (v.energy.can('jump') && Math.random() < 0.3) useItem('jump'); // sometimes hop out instead
      }
    }

    this.goalX = gx; this.goalZ = gz;

    // --- Weapons ---
    const ready = game.time - this.spottedAt > this.reaction; // human-ish reaction time
    if (attacking && t && ready) {
      const tb = t.body;
      const dx = tb.x - b.x, dz = tb.z - b.z, dist = Math.hypot(dx, dz);
      const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - b.h + (Math.random() - 0.5) * this.aimError * 2));
      const los = visible;
      const cone = 0.18 + (1 - this.skill) * 0.12;
      if (los && ang < cone && dist < 45) this.fireHold = 0.25 + this.skill * 0.4;
      this.fireHold -= dt;
      c.fire = this.fireHold > 0 && !v.primary.overheated && v.primary.heat < 0.85;
      if (v.ultimate.ready && dist < 45 && Math.random() < dt * (0.5 + this.skill)) c.ultimate = true;
      // Pickup weapons: seekers lock widely, straight shots need a tighter angle
      const ammo = v.arsenal.ammo;
      const wpn = ammo.seekers ? 'seekers' : ammo.power ? 'power' : ammo.ricochet ? 'ricochet' : null;
      const need = wpn === 'seekers' ? 0.8 : 0.2;
      if (wpn && los && ang < need && dist < 55 && Math.random() < dt * 1.2) useItem(wpn);
      // Energy moves
      const en = v.energy;
      if (los && ang < 0.25 && dist < 35 && en.can('freeze') && Math.random() < dt * 1.5 * this.skill) useItem('freeze');
      if (ang > 2.4 && dist < 14 && en.can('mine') && Math.random() < dt * 1.5) useItem('mine');
      if (ang < 0.25 && dist > 30 && b.boostMeter > 0.5 && this.skill > 0.4) c.boost = true;
    }
  }

  /** Best nearby visible street node, scored by total trip length. Checks only the closest few. */
  pickWaypoint(nav, b, gx, gz, game) {
    const near = nav
      .map((n) => ({ n, d: Math.hypot(n.x - b.x, n.z - b.z) }))
      .filter((o) => o.d > 6)
      .sort((p, q) => p.d - q.d)
      .slice(0, 6);
    let best = null, bs = Infinity;
    for (const { n, d } of near) {
      if (!hasLineOfSight(game, b.x, b.z, n.x, n.z, 1.6)) continue;
      const rest = Math.hypot(gx - n.x, gz - n.z);
      const score = d + rest * (hasLineOfSight(game, n.x, n.z, gx, gz, 1.6) ? 1 : 1.25);
      if (score < bs) { bs = score; best = n; }
    }
    return best;
  }
}
