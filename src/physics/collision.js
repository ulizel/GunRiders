// 2D collision primitives on the XZ plane. Heights are handled separately (collider.top).
//
// Collider shapes:
//   { shape: 'box', x, z, hx, hz, rot, c, s, top, active, owner }
//   { shape: 'circle', x, z, r, top, active, owner }
// Box rotation matches Object3D.rotation.y: local X -> (cos, -sin), local Z -> (sin, cos).

import { clamp } from '../util/math.js';

export function makeBox(x, z, hx, hz, rot = 0, top = 3, owner = null) {
  return { shape: 'box', x, z, hx, hz, rot, c: Math.cos(rot), s: Math.sin(rot), top, active: true, owner };
}

export function makeCircle(x, z, r, top = 3, owner = null) {
  return { shape: 'circle', x, z, r, top, active: true, owner };
}

/** Circle vs collider. Fills out {nx, nz, depth} (normal points out of the collider). */
export function circleVsCollider(px, pz, r, col, out) {
  if (col.shape === 'circle') {
    const dx = px - col.x, dz = pz - col.z;
    const rr = r + col.r, d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) return false;
    const d = Math.sqrt(d2) || 1e-4;
    out.nx = dx / d; out.nz = dz / d; out.depth = rr - d;
    return true;
  }
  const dx = px - col.x, dz = pz - col.z;
  const lx = dx * col.c - dz * col.s;
  const lz = dx * col.s + dz * col.c;
  if (Math.abs(lx) > col.hx + r || Math.abs(lz) > col.hz + r) return false;
  const cx = clamp(lx, -col.hx, col.hx), cz = clamp(lz, -col.hz, col.hz);
  let nx, nz, depth;
  if (cx === lx && cz === lz) {
    // Center inside the box: exit along the shallowest axis.
    const ox = col.hx - Math.abs(lx), oz = col.hz - Math.abs(lz);
    if (ox < oz) { nx = Math.sign(lx) || 1; nz = 0; depth = ox + r; }
    else { nx = 0; nz = Math.sign(lz) || 1; depth = oz + r; }
  } else {
    const ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez;
    if (d2 >= r * r) return false;
    const d = Math.sqrt(d2) || 1e-4;
    nx = ex / d; nz = ez / d; depth = r - d;
  }
  out.nx = nx * col.c + nz * col.s;
  out.nz = -nx * col.s + nz * col.c;
  out.depth = depth;
  return true;
}

export function pointInCollider(px, pz, col, pad = 0) {
  const dx = px - col.x, dz = pz - col.z;
  if (col.shape === 'circle') return dx * dx + dz * dz < (col.r + pad) * (col.r + pad);
  const lx = dx * col.c - dz * col.s;
  const lz = dx * col.s + dz * col.c;
  return Math.abs(lx) < col.hx + pad && Math.abs(lz) < col.hz + pad;
}

/** Cheap bounding radius test used to skip far colliders. */
export function colliderRadius(col) {
  return col.shape === 'circle' ? col.r : Math.hypot(col.hx, col.hz);
}
