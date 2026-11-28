// Contact resolution between vehicle bodies and the static world / each other.
// Impulse-based so hits transfer momentum and spin. Returns impact info so gameplay
// (damage, sparks, sound) can react without physics knowing about any of it.

import { circleVsCollider, colliderRadius } from './collision.js';

const hit = { nx: 0, nz: 0, depth: 0 };

/**
 * Resolve one body against static colliders.
 * onImpact(collider, impactSpeed, x, z, nx, nz) may return 'pass' to let the body
 * smash through (breakables), in which case no impulse is applied.
 */
export function resolveStatic(body, colliders, onImpact) {
  const fx = Math.sin(body.h), fz = Math.cos(body.h);
  for (let ci = 0; ci < body.circles.length; ci++) {
    const circle = body.circles[ci];
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (!col.active || body.y > col.top - 0.15) continue;
      const cx = body.x + fx * circle.off, cz = body.z + fz * circle.off;
      const rad = colliderRadius(col) + circle.r;
      if (Math.abs(cx - col.x) > rad || Math.abs(cz - col.z) > rad) continue;
      if (!circleVsCollider(cx, cz, circle.r, col, hit)) continue;

      const { nx, nz, depth } = hit;
      // Contact point relative to center of mass
      const rx = fx * circle.off - nx * circle.r;
      const rz = fz * circle.off - nz * circle.r;
      const vpx = body.vx + body.w * rz, vpz = body.vz - body.w * rx;
      const vn = vpx * nx + vpz * nz;
      const impact = -vn;

      if (onImpact && impact > 0 && onImpact(col, impact, cx - nx * circle.r, cz - nz * circle.r, nx, nz, body) === 'pass') continue;

      body.x += nx * depth;
      body.z += nz * depth;
      if (vn >= 0) continue;

      const e = 0.25;
      const rn = rz * nx - rx * nz;
      const j = (-(1 + e) * vn) / (1 / body.mass + (rn * rn) / body.inertia);
      // Tangential friction: scraping along walls costs some speed
      const tx = -nz, tz = nx;
      const vt = vpx * tx + vpz * tz;
      const jt = Math.max(-j * 0.15, Math.min(j * 0.15, -vt * body.mass * 0.3));
      body.applyImpulse(nx * j + tx * jt, nz * j + tz * jt, rx, rz);
      if (impact > 9) body.stun = Math.max(body.stun, Math.min(0.35, impact * 0.012));
    }
  }
}

/** Resolve a vehicle pair. onImpact(a, b, impact, x, z, aFront, bFront). */
export function resolvePair(a, b, onImpact) {
  if (Math.abs(a.y - b.y) > 1.6) return;
  const dx = a.x - b.x, dz = a.z - b.z;
  const reach = a.boundRadius + b.boundRadius;
  if (dx * dx + dz * dz > reach * reach) return;

  const afx = Math.sin(a.h), afz = Math.cos(a.h);
  const bfx = Math.sin(b.h), bfz = Math.cos(b.h);
  let best = null;
  for (let i = 0; i < a.circles.length; i++) {
    const ca = a.circles[i];
    const ax = a.x + afx * ca.off, az = a.z + afz * ca.off;
    for (let k = 0; k < b.circles.length; k++) {
      const cb = b.circles[k];
      const bx = b.x + bfx * cb.off, bz = b.z + bfz * cb.off;
      const ddx = ax - bx, ddz = az - bz;
      const rr = ca.r + cb.r, d2 = ddx * ddx + ddz * ddz;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 1e-4;
      const depth = rr - d;
      if (!best || depth > best.depth) best = { depth, nx: ddx / d, nz: ddz / d, ax, az, ca, cb, i, k };
    }
  }
  if (!best) return;

  const { nx, nz, depth } = best;
  const total = a.mass + b.mass;
  a.x += nx * depth * (b.mass / total); a.z += nz * depth * (b.mass / total);
  b.x -= nx * depth * (a.mass / total); b.z -= nz * depth * (a.mass / total);

  // Contact point on the surface of A's circle
  const px = best.ax - nx * best.ca.r, pz = best.az - nz * best.ca.r;
  const rax = px - a.x, raz = pz - a.z;
  const rbx = px - b.x, rbz = pz - b.z;
  const vax = a.vx + a.w * raz, vaz = a.vz - a.w * rax;
  const vbx = b.vx + b.w * rbz, vbz = b.vz - b.w * rbx;
  const vn = (vax - vbx) * nx + (vaz - vbz) * nz;
  if (vn >= 0) return;

  const e = 0.35;
  const ran = raz * nx - rax * nz;
  const rbn = rbz * nx - rbx * nz;
  const j = (-(1 + e) * vn) / (1 / a.mass + 1 / b.mass + (ran * ran) / a.inertia + (rbn * rbn) / b.inertia);
  a.applyImpulse(nx * j, nz * j, rax, raz);
  b.applyImpulse(-nx * j, -nz * j, rbx, rbz);

  const impact = -vn;
  if (impact > 10) {
    a.stun = Math.max(a.stun, 0.25);
    b.stun = Math.max(b.stun, 0.25);
  }
  // "Front" means that body's nose circle made the contact while driving into the other.
  const aFront = best.i === 0 && (a.vx * -nx + a.vz * -nz) > 2;
  const bFront = best.k === 0 && (b.vx * nx + b.vz * nz) > 2;
  if (onImpact) onImpact(a, b, impact, px, pz, aFront, bFront, nx, nz);
}
