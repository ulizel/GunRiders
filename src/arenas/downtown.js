// CINDERHALT DOWNTOWN — the big street-grid arena (6 x 6 blocks, ~336 m across).
// The blocks the Lamplighters cut off first. Streets, alleys, parking lots, a foundry
// yard and the plaza around the dead relay pylon that once carried the Lantern's power.

import * as THREE from 'three';
import { mat, glow } from '../vehicles/parts.js';
import { makeCircle } from '../physics/collision.js';
import { DAY, NIGHT } from './moods.js';
import { URBAN } from './urbanPalette.js';

// 6 x 6 blocks: big open areas, tight districts and long sight lines along the avenues
const STREETS = [-150, -100, -50, 0, 50, 100, 150]; // street center lines (both axes)
const STREET_W = 16;
const BLOCKS = [-125, -75, -25, 25, 75, 125];          // block centers (both axes)
const BLOCK = 34;                                      // block size between street edges
const OUTER = STREETS[STREETS.length - 1] + STREET_W / 2; // outer street edge
const HALF = OUTER + 10;                               // arena wall (hidden inside the outer building ring)
const MAX_H = 22;                                      // keeps streets visible from the high camera

const rnd = mulberry(21);
const A = Math.abs;
/**
 * Block roles:
 *   plaza  center 2x2: open square around the relay pylon
 *   park   mid-edges: open lawns with hedge cover (open combat)
 *   maze   inner ring diagonals: 3x3 small buildings with narrow gaps (tight, tactical)
 *   lot    / yard  corners: parking lot with explosive wrecks / foundry yard with vents
 *   build  the rest: two buildings split by a drivable alley
 */
const kind = (bx, bz) => {
  if (A(bx) === 25 && A(bz) === 25) return 'plaza';
  if ((A(bx) === 125 && A(bz) === 25) || (A(bx) === 25 && A(bz) === 125)) return 'park';
  if (A(bx) === 75 && A(bz) === 75) return 'maze';
  if (A(bx) === 125 && A(bz) === 125) return bx * bz > 0 ? 'lot' : 'yard';
  return 'build';
};
const TINTS = URBAN.wallVariants;
const tint = () => TINTS[(rnd() * TINTS.length) | 0];

// ---------- layout generation (deterministic) ----------
const buildings = [];
const props = [];
const hazards = [];
const blocks = [];
const ramps = [];
let alleyAlt = 0;
for (const bx of BLOCKS) {
  for (const bz of BLOCKS) {
    const k = kind(bx, bz);
    const inner = BLOCK - 5; // sidewalk margin
    if (k === 'build') {
      // Two buildings split by an alley you can drive through
      const alley = 7, depth = (inner - alley) / 2;
      const alongX = alleyAlt++ % 2 === 0;
      for (const s of [-1, 1]) {
        const off = s * (alley / 2 + depth / 2);
        const h = 10 + rnd() * (MAX_H - 10);
        buildings.push(alongX
          ? { x: bx, z: bz + off, w: inner, d: depth, h, color: tint() }
          : { x: bx + off, z: bz, w: depth, d: inner, h, color: tint() });
      }
      props.push({ type: 'crate', x: bx + (alongX ? -8 : 0), z: bz + (alongX ? 0 : -8), rot: rnd() });
      props.push({ type: 'barrel', x: bx + (alongX ? 9 : 1.6), z: bz + (alongX ? 1.6 : 9) });
    } else if (k === 'maze') {
      // 3x3 grid of small buildings, 5 m gaps: cars fit, but every corner is an ambush
      const gap = 5, cell = (inner - gap * 2) / 3;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        if (i === 0 && j === 0) { // small courtyard in the middle with a drum trap
          props.push({ type: 'barrel', x: bx + 2, z: bz + 2 });
          continue;
        }
        buildings.push({ x: bx + i * (cell + gap), z: bz + j * (cell + gap), w: cell, d: cell, h: 7 + rnd() * 9, color: tint() });
      }
    } else if (k === 'park') {
      // Open lawn: hedge rows as chest-high cover, a launch ramp, a drum cluster
      for (let i = -1; i <= 1; i += 2) {
        blocks.push({ x: bx + i * 8, z: bz - 6, w: 8, d: 1.4, h: 1.7, mat: 'planter' });
        blocks.push({ x: bx - i * 8, z: bz + 7, w: 1.4, d: 7, h: 1.7, mat: 'planter' });
      }
      const alongX = A(bx) === 125;
      ramps.push(alongX
        ? { x: bx + (bx > 0 ? 10 : -10), z: bz + 1, rot: bx > 0 ? -Math.PI / 2 : Math.PI / 2, w: 6, l: 9, h: 1.9 }
        : { x: bx + 1, z: bz + (bz > 0 ? 10 : -10), rot: bz > 0 ? Math.PI : 0, w: 6, l: 9, h: 1.9 });
      props.push({ type: 'barrel', x: bx - 3, z: bz + 1 }, { type: 'barrel', x: bx - 1.6, z: bz + 2.4 });
    } else if (k === 'lot') {
      // Parking lot: rows of dead cars, a ramp, drums
      for (let r = -1; r <= 1; r += 2) {
        for (let i = -2; i <= 2; i++) {
          if (rnd() < 0.35) continue;
          props.push({ type: 'wreck', x: bx + i * 5.5, z: bz + r * 8, rot: (r > 0 ? Math.PI : 0) + (rnd() - 0.5) * 0.3 });
        }
      }
      props.push({ type: 'barrel', x: bx - 12, z: bz }, { type: 'barrel', x: bx + 12, z: bz + 1.5 });
      ramps.push({ x: bx + (bx > 0 ? 15 : -15), z: bz, rot: bx > 0 ? -Math.PI / 2 : Math.PI / 2, w: 7, l: 10, h: 2.2 });
    } else if (k === 'yard') {
      // Foundry yard: vents, drums, crate stacks
      for (const [dx, dz] of [[-8, -8], [8, 8], [8, -8]]) hazards.push({ type: 'vent', x: bx + dx, z: bz + dz, r: 2.4, period: 10, offset: rnd() * 10 });
      for (let i = 0; i < 5; i++) props.push({ type: 'barrel', x: bx - 10 + rnd() * 4, z: bz + 6 + rnd() * 5 });
      for (let i = 0; i < 4; i++) props.push({ type: 'crate', x: bx + 6 + (i % 2) * 1.9, z: bz - 12 + ((i / 2) | 0) * 1.9, rot: 0 });
    }
  }
}
// Perimeter: a ring of buildings beyond the outer streets (south side kept low for the camera)
for (let side = 0; side < 4; side++) {
  let along = -HALF - 20;
  while (along < HALF + 20) {
    const w = 12 + rnd() * 14;
    const c = along + w / 2;
    const tall = side !== 2; // side 2 = south (+Z), between camera and action
    const h = tall ? 16 + rnd() * 24 : 9 + rnd() * 10;
    const out = OUTER + 3 + 8;
    const x = side === 0 ? c : side === 1 ? out : side === 2 ? c : -out;
    const z = side === 0 ? -out : side === 1 ? c : side === 2 ? out : c;
    buildings.push({ x, z, w: side % 2 ? 16 : w, d: side % 2 ? w : 16, h, color: tint() });
    along += w + 0.8;
  }
}
// Street furniture: parked wrecks along curbs, barrier chicanes, manhole steam vents
for (const s of STREETS) {
  for (const b of BLOCKS) {
    if (rnd() < 0.4) props.push({ type: 'wreck', x: s + 6, z: b + (rnd() - 0.5) * 16, rot: (rnd() - 0.5) * 0.2 });
    if (rnd() < 0.4) props.push({ type: 'wreck', x: b + (rnd() - 0.5) * 16, z: s - 6, rot: Math.PI / 2 + (rnd() - 0.5) * 0.2 });
    if (rnd() < 0.18) props.push({ type: 'barrel', x: s - 6.5, z: b + (rnd() - 0.5) * 20 });
  }
}
for (const [x, z] of [[-50, -50], [50, 50], [50, -50], [-50, 50], [-100, 0], [100, 0], [0, -100], [0, 100]]) hazards.push({ type: 'vent', x, z, r: 1.9, period: 12, offset: rnd() * 12 });
// Barrier chicanes narrow a few avenues into chokepoints
for (const [x, z, rot] of [[-50, -150, 0], [50, 150, 0], [150, -50, Math.PI / 2], [-150, 50, Math.PI / 2],
  [-100, -100, 0], [100, 100, 0], [100, -100, Math.PI / 2], [-100, 100, Math.PI / 2]]) {
  for (const d of [-3.5, 0, 3.5]) props.push({ type: 'barrier', x: x + (rot ? 0 : d), z: z + (rot ? d : 0), rot: rot + (rnd() - 0.5) * 0.3 });
}
// Plaza planters (low cover around the pylon) and the plaza ramps
for (const [x, z] of [[-18, -18], [18, 18], [18, -18], [-18, 18]]) blocks.push({ x, z, w: 7, d: 7, h: 1.1, mat: 'planter' });
for (const [x, z] of [[-34, -34], [34, 34], [34, -34], [-34, 34]]) blocks.push({ x, z, w: 3, d: 3, h: 1.1, mat: 'planter' });
ramps.push({ x: -42, z: 0, rot: Math.PI / 2, w: 8, l: 10, h: 2.0 }, { x: 42, z: 0, rot: -Math.PI / 2, w: 8, l: 10, h: 2.0 },
  { x: 0, z: -78, rot: 0, w: 7, l: 10, h: 2.0 }, { x: 0, z: 78, rot: Math.PI, w: 7, l: 10, h: 2.0 });

// Lamps along the sidewalks, skipping intersections
const lamps = [];
for (const s of STREETS) {
  for (const b of BLOCKS) {
    for (const t of [-11, 11]) {
      lamps.push({ x: s + 9.5, z: b + t, rot: -Math.PI / 2 });
      lamps.push({ x: b + t, z: s - 9.5, rot: 0 });
    }
  }
}

const nav = [];
for (const x of STREETS) for (const z of STREETS) nav.push({ x, z });

export default {
  id: 'downtown',
  name: 'CINDERHALT DOWNTOWN',
  location: 'Cinderhalt, east of the foundry',
  lore: 'The first blocks the Lamplighters cut off. Shops gutted, cars left where they died, and in the plaza the dead relay pylon that once carried the Lantern\'s current into town. Drones roam the grid and fight anything that moves — including each other.',
  hazardsText: 'Huge map: open parks, maze districts, chokepoints. Steam vents, explosive wrecks.',

  half: HALF,
  groundExtent: 380,
  wallHeight: 3.2,
  drones: 7,
  citySeed: 9,

  moods: {
    day: { ...DAY, fogNear: 110, fogFar: 280 },
    night: { ...NIGHT, fogNear: 70, fogFar: 180 },
  },
  defaultMood: 'day',

  materials: {
    wall: mat(URBAN.concrete, { roughness: 0.9, metalness: 0 }),
    wallCap: mat(URBAN.accent, { roughness: 0.55, metalness: 0.35 }),
    stripe: mat(0xf2a11f, { roughness: 0.55 }),
    steel: mat(URBAN.steel, { roughness: 0.4, metalness: 0.7 }),
    planter: mat(URBAN.vegetation, { roughness: 0.95, metalness: 0 }),
    pillar: mat(URBAN.concreteDark, { roughness: 0.7, metalness: 0.2 }),
    ramp: mat(URBAN.steel, { roughness: 0.45, metalness: 0.6 }),
    rampLip: glow(0xffa53a, 2.5),
  },

  ramps,
  blocks,
  pillars: [],
  buildings,
  props,
  hazards,
  lamps,
  nav,

  // Spread over the grid: repairs in safe-ish spots, weapons where the fighting is
  pickups: [
    { type: 'repair', x: 0, z: -25 }, { type: 'repair', x: 0, z: 25 }, { type: 'repair', x: -150, z: -150 }, { type: 'repair', x: 150, z: 150 },
    { type: 'seekers', x: -75, z: 0 }, { type: 'seekers', x: 75, z: 0 }, { type: 'seekers', x: 0, z: -125 }, { type: 'seekers', x: 0, z: 125 },
    { type: 'power', x: 127, z: 24 }, { type: 'power', x: -123, z: -26 }, { type: 'power', x: 27, z: -126 }, { type: 'power', x: -23, z: 124 },
    { type: 'ricochet', x: -76.5, z: -76.5 }, { type: 'ricochet', x: 73.5, z: 73.5 }, { type: 'ricochet', x: 73.5, z: -76.5 }, { type: 'ricochet', x: -76.5, z: 73.5 },
    { type: 'cell', x: -50, z: -125 }, { type: 'cell', x: 50, z: 125 }, { type: 'cell', x: -125, z: 50 }, { type: 'cell', x: 125, z: -50 },
  ],

  spawns: [
    // on the outer streets, facing along the street toward the middle
    ...[-150, 150].flatMap((s) => BLOCKS.map((b) => ({ x: s, z: b, h: b < 0 ? 0 : Math.PI }))),
    ...[-150, 150].flatMap((s) => BLOCKS.map((b) => ({ x: b, z: s, h: b < 0 ? Math.PI / 2 : -Math.PI / 2 }))),
  ],

  paintGround(ctx, size, W, k) {
    const r = mulberry(4);
    const U = URBAN;
    const span = (a, b) => W(b) - W(a);
    const rect = (x0, z0, x1, z1, c) => { ctx.fillStyle = c; ctx.fillRect(W(x0), W(z0), span(x0, x1), span(z0, z1)); };
    // Sidewalk concrete everywhere, faint speckle and 3 m slab joints
    ctx.fillStyle = U.sidewalk; ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2500; i++) { ctx.fillStyle = `rgba(60,68,76,${r() * 0.05})`; ctx.fillRect(r() * size, r() * size, 2 + r() * 3, 2 + r() * 3); }
    ctx.strokeStyle = 'rgba(70,78,86,0.16)'; ctx.lineWidth = 1;
    for (let v = -150; v <= 150; v += 3) { ctx.beginPath(); ctx.moveTo(W(v), 0); ctx.lineTo(W(v), size); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, W(v)); ctx.lineTo(size, W(v)); ctx.stroke(); }
    // Blocks: lots, yards, plaza
    for (const bx of BLOCKS) for (const bz of BLOCKS) {
      const kd = kind(bx, bz), h = BLOCK / 2 - 1.5;
      if (kd === 'lot') {
        rect(bx - h, bz - h, bx + h, bz + h, U.asphaltLight);
        ctx.strokeStyle = U.marking; ctx.globalAlpha = 0.8; ctx.lineWidth = 0.18 * k;
        for (const rr of [-1, 1]) for (let i = -3; i <= 3; i++) {
          const x = W(bx + i * 5.5 - 2.75); ctx.beginPath(); ctx.moveTo(x, W(bz + rr * 5)); ctx.lineTo(x, W(bz + rr * 11)); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (kd === 'park') {
        // Lawn with a gravel cross path; hedges (solid) sit on top
        const lawn = `#${new THREE.Color(U.vegetation).getHexString()}`;
        rect(bx - h, bz - h, bx + h, bz + h, '#d0d4d6');
        rect(bx - h + 0.6, bz - h + 0.6, bx + h - 0.6, bz + h - 0.6, lawn);
        rect(bx - 1.5, bz - h + 0.6, bx + 1.5, bz + h - 0.6, '#b9b4a8');
        rect(bx - h + 0.6, bz - 1.5, bx + h - 0.6, bz + 1.5, '#b9b4a8');
        for (let i = 0; i < 120; i++) { ctx.fillStyle = `#${new THREE.Color(U.vegetationDark).getHexString()}`; ctx.globalAlpha = 0.35; ctx.fillRect(W(bx + (r() - 0.5) * 30), W(bz + (r() - 0.5) * 30), 2 + r() * 3, 2 + r() * 3); }
        ctx.globalAlpha = 1;
      } else if (kd === 'yard') {
        rect(bx - h, bz - h, bx + h, bz + h, '#7f858b');
        for (let i = 0; i < 40; i++) { // oil stains, cool and soft
          const x = W(bx + (r() - 0.5) * 30), y = W(bz + (r() - 0.5) * 30), rad = (1 + r() * 2.5) * k;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(30,34,40,0.35)'); g.addColorStop(1, 'rgba(30,34,40,0)');
          ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
      }
    }
    // Plaza paving across the center crossing, with lawns in the corners
    rect(-42, -42, 42, 42, '#b3b9be');
    ctx.strokeStyle = 'rgba(90,98,106,0.18)'; ctx.lineWidth = 1;
    for (let v = -42; v <= 42; v += 2) { ctx.beginPath(); ctx.moveTo(W(v), W(-42)); ctx.lineTo(W(v), W(42)); ctx.stroke(); ctx.beginPath(); ctx.moveTo(W(-42), W(v)); ctx.lineTo(W(42), W(v)); ctx.stroke(); }
    const green = `#${new THREE.Color(U.vegetation).getHexString()}`, greenDark = `#${new THREE.Color(U.vegetationDark).getHexString()}`;
    for (const [sx, sz] of [[-1, -1], [1, 1], [1, -1], [-1, 1]]) {
      rect(sx * 30 - 7, sz * 30 - 7, sx * 30 + 7, sz * 30 + 7, '#d0d4d6');           // lawn curb
      rect(sx * 30 - 6.5, sz * 30 - 6.5, sx * 30 + 6.5, sz * 30 + 6.5, green);
      for (let i = 0; i < 60; i++) { ctx.fillStyle = greenDark; ctx.globalAlpha = 0.35; ctx.fillRect(W(sx * 30 + (r() - 0.5) * 12), W(sz * 30 + (r() - 0.5) * 12), 2 + r() * 3, 2 + r() * 3); }
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = `#${new THREE.Color(U.accent).getHexString()}`; ctx.lineWidth = 0.5 * k; ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.arc(W(0), W(0), 12 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(W(0), W(0), 26 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    // Streets (skip the plaza crossing): curb, gutter, asphalt
    const hw = STREET_W / 2;
    const E = 200; // streets run on under the perimeter buildings
    const segs = (s) => (s === 0 ? [[-E, -42], [42, E]] : [[-E, E]]);
    for (const [pad, color] of [[0.35, U.curb], [0, '#6b737c'], [-0.25, U.asphalt]]) {
      for (const s of STREETS) for (const [a, b] of segs(s)) {
        rect(s - hw - pad, a, s + hw + pad, b, color);
        rect(a, s - hw - pad, b, s + hw + pad, color);
      }
    }
    // Asphalt imperfections: patched rectangles, wear and a few hairline cracks (all low contrast)
    for (let i = 0; i < 70; i++) {
      const s = STREETS[(r() * 5) | 0], t = (r() - 0.5) * 230, o = (r() - 0.5) * (STREET_W - 4), L = 2 + r() * 5, Wd = 1 + r() * 2.5;
      ctx.fillStyle = r() < 0.5 ? U.asphaltLight : U.asphaltDark;
      if (r() < 0.5) ctx.fillRect(W(s + o), W(t), Wd * k, L * k); else ctx.fillRect(W(t), W(s + o), L * k, Wd * k);
    }
    for (let i = 0; i < 500; i++) {
      const s = STREETS[(r() * 5) | 0], t = (r() - 0.5) * 240, o = (r() - 0.5) * STREET_W;
      const [x, y] = r() < 0.5 ? [W(s + o), W(t)] : [W(t), W(s + o)];
      ctx.fillStyle = `rgba(${r() < 0.6 ? '28,33,40' : '96,106,116'},${0.06 + r() * 0.08})`;
      ctx.fillRect(x, y, (0.4 + r()) * k, (0.4 + r()) * k);
    }
    ctx.strokeStyle = 'rgba(28,33,40,0.35)'; ctx.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      const s = STREETS[(r() * 5) | 0], t = (r() - 0.5) * 230, o = (r() - 0.5) * (STREET_W - 3);
      let [x, y] = r() < 0.5 ? [W(s + o), W(t)] : [W(t), W(s + o)];
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 4; j++) { x += (r() - 0.5) * 3 * k; y += (r() - 0.5) * 3 * k; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // Lane markings: yellow dashed center, white edge lines, white crosswalks
    for (const s of STREETS) {
      const runs = s === 0 ? [[-OUTER, -42], [42, OUTER]] : [[-OUTER, OUTER]];
      ctx.strokeStyle = U.yellowLine; ctx.lineWidth = 0.28 * k; ctx.setLineDash([3 * k, 3 * k]);
      for (const [a, b] of runs) {
        ctx.beginPath(); ctx.moveTo(W(s), W(a)); ctx.lineTo(W(s), W(b)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W(a), W(s)); ctx.lineTo(W(b), W(s)); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = U.marking; ctx.globalAlpha = 0.55; ctx.lineWidth = 0.15 * k;
      for (const [a, b] of runs) for (const e of [-hw + 1, hw - 1]) {
        ctx.beginPath(); ctx.moveTo(W(s + e), W(a)); ctx.lineTo(W(s + e), W(b)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W(a), W(s + e)); ctx.lineTo(W(b), W(s + e)); ctx.stroke();
      }
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = U.marking;
      for (const t of STREETS) {
        if (s === 0 && t === 0) continue;
        for (let i = -3; i <= 3; i++) {
          ctx.fillRect(W(s + i * 2 - 0.5), W(t + hw + 0.5), 1 * k, 2.5 * k);
          ctx.fillRect(W(s + i * 2 - 0.5), W(t - hw - 3), 1 * k, 2.5 * k);
          ctx.fillRect(W(t + hw + 0.5), W(s + i * 2 - 0.5), 2.5 * k, 1 * k);
          ctx.fillRect(W(t - hw - 3), W(s + i * 2 - 0.5), 2.5 * k, 1 * k);
        }
      }
      ctx.globalAlpha = 1;
    }
    // Hazard rings under vents: the one place the ground gets loud
    for (const h of hazards) {
      const x = W(h.x), y = W(h.z), rad = (h.r + 1.4) * k;
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#1e2227'; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      ctx.strokeStyle = '#f2a11f'; ctx.lineWidth = 0.55 * k;
      for (let s = -rad * 2; s < rad * 2; s += 1.3 * k) { ctx.beginPath(); ctx.moveTo(x + s, y - rad); ctx.lineTo(x + s + rad, y + rad); ctx.stroke(); }
      ctx.restore();
    }
    // Stencil in the plaza
    ctx.save(); ctx.translate(W(0), W(34));
    ctx.fillStyle = 'rgba(70,78,88,0.25)';
    ctx.font = `900 ${5 * k}px Impact, 'Arial Black', sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('RELAY SQUARE', 0, 0);
    ctx.restore();
  },

  decorate(arena) {
    const g = arena.group;
    // The dead relay pylon in the plaza (solid)
    arena.colliders.push(makeCircle(0, 0, 3.2, 40));
    const steel = mat(0x4a525c, { roughness: 0.45, metalness: 0.75 });
    const pylon = new THREE.Group();
    g.add(pylon);
    const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; pylon.add(o); return o; };
    add(new THREE.CylinderGeometry(3.6, 4, 1.2, 8), mat(URBAN.concrete, { roughness: 0.9 }), 0, 0.6, 0);
    for (const [x, z] of [[-1.6, -1.6], [1.6, 1.6], [1.6, -1.6], [-1.6, 1.6]]) {
      add(new THREE.BoxGeometry(0.35, 18, 0.35), steel, x * 0.7, 9.5, z * 0.7, z * 0.04, -x * 0.04);
    }
    for (let y = 3; y < 18; y += 3) add(new THREE.BoxGeometry(2.6 - y * 0.06, 0.18, 2.6 - y * 0.06), steel, 0, y, 0);
    add(new THREE.BoxGeometry(7, 0.3, 0.3), steel, 0, 16, 0);
    const lanternMat = glow(0x7fd6ff, 1.2);
    const lantern = add(new THREE.OctahedronGeometry(1.1, 0), lanternMat, 0, 19.6, 0);
    lantern.castShadow = false;
    arena.animated.push((dt, t, game) => {
      lantern.rotation.y = t * 0.6;
      // a dying flicker: the relay still catches stray current now and then
      lanternMat.emissiveIntensity = 0.6 + (Math.sin(t * 13) > 0.92 ? 4 : 0) + Math.sin(t * 1.3) * 0.3;
      if (game && Math.random() < 0.02) game.effects.sparks(0, 18.5, 0, 0, 0, 4, 6, new THREE.Color(0x7fd6ff));
    });
    // Distant foundry stacks on the skyline
    const stacks = [[-215, -215], [205, -230], [230, 180], [-225, 205]];
    const hall = mat(URBAN.concreteDark, { roughness: 0.85 });
    for (const [x, z] of stacks) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 50, 10).translate(0, 25, 0), hall);
      s.position.set(x, 0, z); g.add(s);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 0.8, 10).translate(0, 50, 0), glow(0xff5a14, 2));
      rim.position.set(x, 0, z); g.add(rim);
    }
    arena.animated.push((dt, t, game) => {
      if (!game) return;
      for (const [x, z] of stacks) if (Math.random() < 0.2) game.effects.smokePuff(x, 51, z, true, 4);
    });
  },
};

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
