// Desert-only ground look. Geometry is untouched: everything here is per-vertex data baked once
// from the existing heightfield plus a few lines of shader on the desert ground material.
//
//   tint      valleys warm and deeper, crests pale, steep faces slightly ochre, broad natural
//             color drift; the salt pan stays clean (vertex colors, multiplied over the texture)
//   ao        curvature-based occlusion: hollows and dune troughs lose some sky light
//   sun       per-vertex sun visibility marched over the heightfield toward the sun, so lee
//             faces of dunes sit in soft terrain shadow (rebaked when the mood changes)
//   ripples   procedural wind ripples as a normal perturbation; they fade on steep faces, on the
//             salt pan and wherever they would get smaller than a few pixels (no shimmering)
// Cost: one bake at load (~17k vertices) and ~20 ALU ops per ground pixel.

import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from 'three';
import { fbm, smoothstep } from '../world/Terrain.js';

const BASE = 0.93; // overall tone, a touch under the texture so lit faces have headroom
const VALLEY = [0.8, 0.74, 0.68];
const CREST = [1.05, 1.04, 1.02];
const STEEP = [0.95, 0.86, 0.76];
const PAN = [1.0, 1.0, 0.99];

/** Called by Arena.buildGround for the desert: bake per-vertex data and patch the material. */
/**
 * Thin red line on the sand marking the playable edge (the hidden boundary wall sits at
 * arena.half). One ribbon mesh draped over the terrain, one draw call.
 */
function addBoundary(arena) {
  const t = arena.terrain, h = arena.half - 0.4, w = 0.2, step = 2;
  const pts = [];
  const side = (x0, z0, x1, z1) => {
    const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / step);
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
  };
  side(-h, -h, h, -h); side(h, -h, h, h); side(h, h, -h, h); side(-h, h, -h, -h);
  const N = pts.length, pos = new Float32Array(N * 2 * 3), idx = [];
  for (let i = 0; i < N; i++) {
    const [x, z] = pts[i], [nx, nz] = pts[(i + 1) % N], [px, pz] = pts[(i - 1 + N) % N];
    let dx = nx - px, dz = nz - pz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    for (let s = 0; s < 2; s++) {
      const o = (s ? w : -w), X = x - dz * o, Z = z + dx * o;
      pos.set([X, t.at(X, Z) + 0.12, Z], (i * 2 + s) * 3);
    }
    const a = i * 2, b = ((i + 1) % N) * 2;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const line = new Mesh(geo, new MeshBasicMaterial({ color: 0xe8392b, transparent: true, opacity: 0.5, depthWrite: false }));
  line.renderOrder = 1;
  arena.group.add(line);
}

export function decorateDesertGround(arena, mesh) {
  addBoundary(arena);
  const t = arena.terrain, geo = mesh.geometry, p = geo.attributes.position, n = p.count;
  const col = geo.attributes.color.array;
  const shade = new Float32Array(n * 3); // x: ao, y: sun, z: ripple mask
  const grad = new Float32Array(n * 2);
  const at = (x, z) => t.at(x, z);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
    const gx = (at(x + 2, z) - at(x - 2, z)) / 4, gz = (at(x, z + 2) - at(x, z - 2)) / 4;
    grad[i * 2] = gx; grad[i * 2 + 1] = gz;
    const slope = Math.hypot(gx, gz);
    // Curvature at two scales: >0 = hollow, <0 = crest
    const c1 = (at(x + 5, z) + at(x - 5, z) + at(x, z + 5) + at(x, z - 5)) / 4 - y;
    const c2 = (at(x + 14, z + 14) + at(x - 14, z - 14) + at(x + 14, z - 14) + at(x - 14, z + 14)) / 4 - y;
    const curv = c1 * 0.7 + c2 * 0.3;
    const valley = smoothstep(-0.2, 1.6, curv), crest = smoothstep(0.1, 1.2, -curv);
    const r = Math.hypot(x, z), pan = 1 - smoothstep(40, 70, r);
    const steep = smoothstep(0.22, 0.6, slope);
    const drift = fbm(x / 70, z / 70, 2, 41) - 0.5; // broad natural color drift
    for (let c = 0; c < 3; c++) {
      let k = 1 + (CREST[c] - 1) * crest + (VALLEY[c] - 1) * valley;
      k += (STEEP[c] - 1) * steep;
      k += drift * (c === 0 ? 0.1 : c === 1 ? 0.08 : 0.05);
      k = k + (PAN[c] - k) * pan;
      col[i * 3 + c] = k * BASE;
    }
    shade[i * 3] = 1 - 0.32 * valley;
    shade[i * 3 + 1] = 1;
    shade[i * 3 + 2] = (1 - pan) * (1 - smoothstep(0.35, 0.8, slope));
  }
  geo.attributes.color.needsUpdate = true;
  geo.setAttribute('tshade', new BufferAttribute(shade, 3));
  geo.setAttribute('tgrad', new BufferAttribute(grad, 2)); // slope for shading-only relief boost
  arena.desertGround = { mesh, grad };
  patchMaterial(mesh.material);
}

/** Bake sun visibility for the mood's sun direction: soft shadows from the terrain itself. */
export function bakeDesertSun(arena, sunDir) {
  const g = arena.desertGround;
  if (!g) return;
  const t = arena.terrain, geo = g.mesh.geometry, p = geo.attributes.position, sh = geo.attributes.tshade;
  let [dx, dy, dz] = sunDir;
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  const hl = Math.hypot(dx, dz) || 1, rise = dy / hl, ux = dx / hl, uz = dz / hl;
  const STEP = 3, STEPS = 36;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i) + 0.15;
    let occ = 0;
    for (let s = 1; s <= STEPS; s++) {
      const d = s * STEP, over = t.at(x + ux * d, z + uz * d) - (y + rise * d);
      if (over > occ) occ = over;
    }
    const shadow = smoothstep(0, 2.2, occ);
    // Faces turned away from the sun get a touch darker on top of normal lighting
    const gx = g.grad[i * 2], gz = g.grad[i * 2 + 1];
    const facing = Math.max(-1, Math.min(1, -(gx * ux + gz * uz) * 2.2));
    sh.array[i * 3 + 1] = (1 - 0.62 * shadow) * (0.84 + 0.16 * facing);
  }
  sh.needsUpdate = true;
}

function patchMaterial(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 tshade;\nattribute vec2 tgrad;\nvarying vec3 vTShade;\nvarying vec2 vTWorld;\nvarying vec2 vTGrad;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTShade = tshade;\nvTGrad = tgrad;\nvTWorld = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vTShade;
varying vec2 vTWorld;
varying vec2 vTGrad;
// Wind ripples: returns (height, slope along the wind, fade)
vec3 sandRipple(vec2 wp) {
  // Domain warp at two scales so crests meander and fork instead of running ruler-straight
  float warp = sin(wp.x * 0.045 + sin(wp.y * 0.06) * 1.7) * 3.2 + sin(wp.y * 0.031 - wp.x * 0.012) * 2.4
             + sin(wp.x * 0.21 + wp.y * 0.17) * 0.9 + sin(wp.y * 0.29 - wp.x * 0.11) * 0.7;
  float ph = dot(wp, vec2(0.8, 0.6)) * 4.0 + warp;
  float cpp = fwidth(ph) * 0.159;                       // ripple cycles per pixel
  float fade = (1.0 - smoothstep(0.1, 0.28, cpp)) * vTShade.z;
  // Patchy: ripples come and go in soft fields
  float amp = smoothstep(-0.3, 0.8, sin(wp.x * 0.07 + wp.y * 0.05) * sin(wp.y * 0.09 - wp.x * 0.04) + 0.35 * sin(wp.x * 0.19 - wp.y * 0.23));
  float q = ph + 0.5 * sin(ph);                         // asymmetric: gentle windward, sharp lee
  return vec3(sin(q) * amp, cos(q) * (1.0 + 0.5 * cos(ph)) * amp, fade);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 rip = sandRipple(vTWorld);
diffuseColor.rgb *= 1.0 + rip.x * 0.018 * rip.z;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // Relief boost: shade as if slopes were ~3.5x steeper (geometry untouched), plus ripples
  vec2 g = vTGrad * 2.6 + vec2(0.8, 0.6) * rip.y * 0.13 * rip.z;
  normal = normalize(normal - (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz);
}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.directDiffuse *= vTShade.y;
reflectedLight.indirectDiffuse *= vTShade.x;`);
  };
  mat.customProgramCacheKey = () => 'desert-ground';
}
