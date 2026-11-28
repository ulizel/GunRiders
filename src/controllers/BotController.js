// AI controller (same interface as LocalController: update(dt, vehicle, game) fills vehicle.controls).
// Bots drive with identical physics. Behaviors: hunt, attack-run, evade, grab repair, unstick.

import { clamp, wrapAngle } from '../util/math.js';
import { pointInCollider } from '../physics/collision.js';
import { hasLineOfSight } from '../weapons/targeting.js';

export class BotController {
  constructor(skill = 0.5) {
    this.skill = skill;      // 0..1: accuracy, aggression, reaction time
    this.target = null;
    this.retarget = 0;
    this.stuck = 0;
    this.reverse = 0;
    this.reverseSteer = 0;
    this.goal = null;
    this.strafe = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 0;
    this.fireHold = 0;
  }

  update(dt, v, game) {
    const c = v.controls, b = v.body;
    c.fire = c.use = c.prev = c.next = c.ultimate = c.boost = c.handbrake = false;
    c.select = null;
    // Bots pick an item by id and press "use", exactly like a player switching then firing
    const useItem = (id) => { c.select = id; c.use = true; };

    // --- Target selection ---
    this.retarget -= dt;
    if (this.retarget <= 0 || !this.target || !this.target.alive) {
      this.retarget = 1.5 + Math.random();
      let best = null, bs = Infinity;
      for (const o of game.vehicles) {
        if (o === v || !o.alive || o.team === v.team) continue;
        // Nearest enemy wins, with a mild pull toward humans and toward whoever just hit us
        let d = Math.hypot(o.body.x - b.x, o.body.z - b.z) * (o.isPlayer ? 0.8 : 1);
        if (o === v.lastAttacker && game.time - v.lastAttackTime < 3) d *= 0.5;
        if (d < bs) { bs = d; best = o; }
      }
      this.target = best;
    }

    // --- Goal: repair when hurt, otherwise the target ---
    const hp = v.health / v.maxHealth;
    let gx, gz, attacking = false;
    const repair = hp < 0.35 ? game.pickups.nearest('repair', b.x, b.z) : null;
    // Unarmed bots detour for a nearby weapon pickup
    const arms = !repair && v.arsenal.total === 0 ? game.pickups.nearest(['seekers', 'power', 'ricochet'], b.x, b.z) : null;
    const t = this.target;
    if (repair && Math.hypot(repair.x - b.x, repair.z - b.z) < 60) {
      gx = repair.x; gz = repair.z;
    } else if (arms && Math.hypot(arms.x - b.x, arms.z - b.z) < 30) {
      gx = arms.x; gz = arms.z;
    } else if (t) {
      const tb = t.body;
      const dist = Math.hypot(tb.x - b.x, tb.z - b.z);
      const lead = clamp(dist / 40, 0, 1) * (0.4 + this.skill * 0.6);
      gx = tb.x + tb.vx * lead; gz = tb.z + tb.vz * lead;
      attacking = true;
      // Peel off when too close, then swing around for another run
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) { this.strafe = -this.strafe; this.strafeTimer = 2 + Math.random() * 2; }
      if (dist < 12) {
        const px = -(tb.z - b.z) / dist, pz = (tb.x - b.x) / dist;
        gx = tb.x + px * 14 * this.strafe; gz = tb.z + pz * 14 * this.strafe;
      }
    } else {
      // Patrol
      gx = Math.sin(game.time * 0.2 + v.id) * 30; gz = Math.cos(game.time * 0.17 + v.id) * 30;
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
        if (col.active && col.top > 1.6 && pointInCollider(x, z, col, 1.2)) return true;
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
    if (game.time - v.lastAttackTime < 0.4 && hp < 0.6 && v.energy.can('shield') && Math.random() < 0.08 * this.skill) useItem('shield');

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
    if (attacking && t) {
      const tb = t.body;
      const dx = tb.x - b.x, dz = tb.z - b.z, dist = Math.hypot(dx, dz);
      const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - b.h));
      const los = dist < 70 && hasLineOfSight(game, b.x, b.z, tb.x, tb.z);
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
