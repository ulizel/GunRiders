// Shared targeting helpers: soft aim-assist cones and line-of-sight checks.

import { wrapAngle } from '../util/math.js';
import { pointInCollider } from '../physics/collision.js';

/** Best enemy inside a forward cone, scored by angle and distance. */
export function findTarget(owner, game, cone, range) {
  const b = owner.body;
  let best = null, bestScore = Infinity;
  for (const v of game.vehicles) {
    if (v === owner || !v.alive || v.team === owner.team) continue;
    const dx = v.body.x - b.x, dz = v.body.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d > range || d < 0.5) continue;
    const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - b.h));
    if (ang > cone) continue;
    const score = ang * 30 + d;
    if (score < bestScore && hasLineOfSight(game, b.x, b.z, v.body.x, v.body.z, 1.2)) { best = v; bestScore = score; }
  }
  return best;
}

/** Step along a segment testing tall colliders. Cheap enough for a handful of queries per frame. */
export function hasLineOfSight(game, ax, az, bx, bz, height = 1.2) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  const steps = Math.ceil(len / 1.5);
  const cols = game.arena.colliders;
  for (let s = 1; s < steps; s++) {
    const t = s / steps, x = ax + dx * t, z = az + dz * t;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.active && c.top > height && pointInCollider(x, z, c)) return false;
    }
  }
  return true;
}
