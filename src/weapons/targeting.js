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
  const cols = game.arena.sightBlockers; // static cover only; props don't block sight
  const minX = Math.min(ax, bx), maxX = Math.max(ax, bx), minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.top <= height) continue;
    const r = c.shape === 'circle' ? c.r : c.hx + c.hz;
    if (c.x + r < minX || c.x - r > maxX || c.z + r < minZ || c.z - r > maxZ) continue; // outside segment bounds
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (pointInCollider(ax + dx * t, az + dz * t, c)) return false;
    }
  }
  // Terrain: hills and dunes block sight between two points ~1.3 m above the ground
  const terrain = game.arena.terrain;
  if (terrain) {
    const ha = terrain.at(ax, az) + 1.3, hb = terrain.at(bx, bz) + 1.3;
    const n = Math.ceil(len / 3);
    for (let s = 1; s < n; s++) {
      const t = s / n;
      if (terrain.at(ax + dx * t, az + dz * t) > ha + (hb - ha) * t) return false;
    }
  }
  return true;
}
