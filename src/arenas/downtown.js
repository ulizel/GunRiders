// CINDERHALT DOWNTOWN — a large street-grid arena (236 m across).
// The blocks the Lamplighters cut off first. Streets, alleys, parking lots, a foundry
// yard and the plaza around the dead relay pylon that once carried the Lantern's power.

import * as THREE from 'three';
import { mat, glow } from '../vehicles/parts.js';
import { makeCircle } from '../physics/collision.js';
import { DUSK, NIGHT } from './moods.js';

const HALF = 118;
const STREETS = [-100, -50, 0, 50, 100]; // street center lines (both axes)
const STREET_W = 16;
const BLOCKS = [-75, -25, 25, 75];       // block centers (both axes)
const BLOCK = 34;                         // block size between street edges
const MAX_H = 22;                         // keeps streets visible from the high camera

const rnd = mulberry(21);
const kind = (bx, bz) => {
  if (Math.abs(bx) === 25 && Math.abs(bz) === 25) return 'plaza';
  if ((bx === -75 && bz === -75) || (bx === 75 && bz === 75)) return 'lot';
  if ((bx === 75 && bz === -75) || (bx === -75 && bz === 75)) return 'yard';
  return 'build';
};
const TINTS = [0xffffff, 0xf2e6d6, 0xe8dccb, 0xd9cfc4, 0xf5ece0, 0xd2c8bb, 0xe0d4c0];
const tint = () => TINTS[(rnd() * TINTS.length) | 0];

// ---------- layout generation (deterministic) ----------
const buildings = [];
const props = [];
const hazards = [];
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
      // dumpster-ish crates and a drum in the alley
      props.push({ type: 'crate', x: bx + (alongX ? -8 : 0), z: bz + (alongX ? 0 : -8), rot: rnd() });
      props.push({ type: 'barrel', x: bx + (alongX ? 9 : 1.6), z: bz + (alongX ? 1.6 : 9) });
    } else if (k === 'lot') {
      // Parking lot: rows of dead cars, a ramp, drums
      for (let r = -1; r <= 1; r += 2) {
        for (let i = -2; i <= 2; i++) {
          if (rnd() < 0.35) continue;
          props.push({ type: 'wreck', x: bx + i * 5.5, z: bz + r * 8, rot: (r > 0 ? Math.PI : 0) + (rnd() - 0.5) * 0.3 });
        }
      }
      props.push({ type: 'barrel', x: bx - 12, z: bz }, { type: 'barrel', x: bx + 12, z: bz + 1.5 });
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
    const out = 108 + 3 + 8;
    const x = side === 0 ? c : side === 1 ? out : side === 2 ? c : -out;
    const z = side === 0 ? -out : side === 1 ? c : side === 2 ? out : c;
    buildings.push({ x, z, w: side % 2 ? 16 : w, d: side % 2 ? w : 16, h, color: tint() });
    along += w + 0.8;
  }
}
// Street furniture: parked wrecks along curbs, barrier chicanes, manhole steam vents
for (const s of STREETS) {
  for (const b of BLOCKS) {
    if (rnd() < 0.45) props.push({ type: 'wreck', x: s + 6, z: b + (rnd() - 0.5) * 16, rot: (rnd() - 0.5) * 0.2 });
    if (rnd() < 0.45) props.push({ type: 'wreck', x: b + (rnd() - 0.5) * 16, z: s - 6, rot: Math.PI / 2 + (rnd() - 0.5) * 0.2 });
    if (rnd() < 0.2) props.push({ type: 'barrel', x: s - 6.5, z: b + (rnd() - 0.5) * 20 });
  }
}
for (const [x, z] of [[-50, -50], [50, 50], [50, -50], [-50, 50]]) hazards.push({ type: 'vent', x, z, r: 1.9, period: 12, offset: rnd() * 12 });
for (const [x, z, rot] of [[-50, -100, 0], [50, 100, 0], [100, -50, Math.PI / 2], [-100, 50, Math.PI / 2]]) {
  for (const d of [-3.5, 0, 3.5]) props.push({ type: 'barrier', x: x + (rot ? 0 : d), z: z + (rot ? d : 0), rot: rot + (rnd() - 0.5) * 0.3 });
}
// Plaza planters (low cover around the pylon)
const blocks = [];
for (const [x, z] of [[-18, -18], [18, 18], [18, -18], [-18, 18]]) blocks.push({ x, z, w: 7, d: 7, h: 1.1, mat: 'planter' });
for (const [x, z] of [[-34, -34], [34, 34], [34, -34], [-34, 34]]) blocks.push({ x, z, w: 3, d: 3, h: 1.1, mat: 'planter' });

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
  hazardsText: 'Big map. Steam vents at crossings and in the foundry yards. Parked wrecks explode. Alleys cut through every block.',

  half: HALF,
  groundExtent: 300,
  wallHeight: 3.2,
  drones: 5,
  citySeed: 9,

  moods: {
    dusk: { ...DUSK, fogNear: 70, fogFar: 200 },
    night: { ...NIGHT, fogNear: 70, fogFar: 180 },
  },
  defaultMood: 'dusk',

  materials: {
    wall: mat(0x6e655c, { roughness: 0.9, metalness: 0.05 }),
    wallCap: mat(0x3a3836, { roughness: 0.6, metalness: 0.5 }),
    stripe: mat(0xe0a72a, { roughness: 0.6 }),
    steel: mat(0x4f5559, { roughness: 0.45, metalness: 0.7 }),
    planter: mat(0x8f877c, { roughness: 0.9 }),
    pillar: mat(0x5c5753, { roughness: 0.7, metalness: 0.4 }),
    ramp: mat(0x5d6266, { roughness: 0.5, metalness: 0.6 }),
    rampLip: glow(0xffa53a, 2.5),
  },

  ramps: [
    { x: -90, z: -75, rot: Math.PI / 2, w: 7, l: 10, h: 2.2 },
    { x: 90, z: 75, rot: -Math.PI / 2, w: 7, l: 10, h: 2.2 },
    { x: -42, z: 0, rot: Math.PI / 2, w: 8, l: 10, h: 2.0 },
    { x: 42, z: 0, rot: -Math.PI / 2, w: 8, l: 10, h: 2.0 },
    { x: 0, z: -78, rot: 0, w: 7, l: 10, h: 2.0 },
  ],
  blocks,
  pillars: [],
  buildings,
  props,
  hazards,
  lamps,
  nav,

  pickups: [
    { type: 'repair', x: 0, z: -25 }, { type: 'repair', x: 0, z: 25 }, { type: 'repair', x: -100, z: -100 }, { type: 'repair', x: 100, z: 100 },
    { type: 'seekers', x: -75, z: -75 }, { type: 'seekers', x: 75, z: 75 }, { type: 'seekers', x: -50, z: 25 }, { type: 'seekers', x: 50, z: -25 },
    { type: 'cell', x: 75, z: -75 }, { type: 'cell', x: -75, z: 75 }, { type: 'cell', x: -100, z: 50 }, { type: 'cell', x: 100, z: -50 },
  ],

  spawns: [
    // on the outer streets, facing along the street toward the middle
    ...[-100, 100].flatMap((s) => [-75, -25, 25, 75].map((b) => ({ x: s, z: b, h: b < 0 ? 0 : Math.PI }))),
    ...[-100, 100].flatMap((s) => [-75, -25, 25, 75].map((b) => ({ x: b, z: s, h: b < 0 ? Math.PI / 2 : -Math.PI / 2 }))),
  ],

  paintGround(ctx, size, W, k) {
    const r = mulberry(4);
    const span = (a, b) => W(b) - W(a);
    // Sidewalk concrete everywhere
    ctx.fillStyle = '#8b8378'; ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 5000; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.06})`; ctx.fillRect(r() * size, r() * size, 2 + r() * 4, 2 + r() * 4); }
    // Sidewalk slab grid
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1;
    for (let v = -150; v <= 150; v += 3) { ctx.beginPath(); ctx.moveTo(W(v), 0); ctx.lineTo(W(v), size); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, W(v)); ctx.lineTo(size, W(v)); ctx.stroke(); }
    // Blocks: lots, yards, plaza
    for (const bx of BLOCKS) for (const bz of BLOCKS) {
      const kd = kind(bx, bz), h = BLOCK / 2 - 1.5;
      if (kd === 'lot') {
        ctx.fillStyle = '#4a4541'; ctx.fillRect(W(bx - h), W(bz - h), span(-h, h), span(-h, h));
        ctx.strokeStyle = 'rgba(235,230,215,0.7)'; ctx.lineWidth = 0.18 * k;
        for (const rr of [-1, 1]) for (let i = -3; i <= 3; i++) {
          const x = W(bx + i * 5.5 - 2.75); ctx.beginPath(); ctx.moveTo(x, W(bz + rr * 5)); ctx.lineTo(x, W(bz + rr * 11)); ctx.stroke();
        }
      } else if (kd === 'yard') {
        ctx.fillStyle = '#3e3630'; ctx.fillRect(W(bx - h), W(bz - h), span(-h, h), span(-h, h));
        for (let i = 0; i < 60; i++) {
          const x = W(bx + (r() - 0.5) * 30), y = W(bz + (r() - 0.5) * 30), rad = (1 + r() * 3) * k;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(10,6,4,0.5)'); g.addColorStop(1, 'rgba(10,6,4,0)');
          ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
      } else if (kd === 'plaza') {
        ctx.fillStyle = '#a39a8c'; ctx.fillRect(W(bx - h), W(bz - h), span(-h, h), span(-h, h));
      }
    }
    // Plaza paving across the center crossing
    ctx.fillStyle = '#a39a8c'; ctx.fillRect(W(-42), W(-42), span(-42, 42), span(-42, 42));
    ctx.strokeStyle = 'rgba(80,70,60,0.25)'; ctx.lineWidth = 1;
    for (let v = -42; v <= 42; v += 2) { ctx.beginPath(); ctx.moveTo(W(v), W(-42)); ctx.lineTo(W(v), W(42)); ctx.stroke(); ctx.beginPath(); ctx.moveTo(W(-42), W(v)); ctx.lineTo(W(42), W(v)); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(70,60,50,0.4)'; ctx.lineWidth = 0.6 * k;
    ctx.beginPath(); ctx.arc(W(0), W(0), 12 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(W(0), W(0), 26 * k, 0, Math.PI * 2); ctx.stroke();
    // Streets (skip the plaza crossing)
    ctx.fillStyle = '#3b3734';
    const hw = STREET_W / 2;
    for (const s of STREETS) {
      for (const [a, b] of s === 0 ? [[-150, -42], [42, 150]] : [[-150, 150]]) {
        ctx.fillRect(W(s - hw), W(a), span(s - hw, s + hw), span(a, b));
        ctx.fillRect(W(a), W(s - hw), span(a, b), span(s - hw, s + hw));
      }
    }
    // Asphalt wear
    for (let i = 0; i < 900; i++) {
      const s = STREETS[(r() * 5) | 0], t = (r() - 0.5) * 240, o = (r() - 0.5) * STREET_W;
      const [x, y] = r() < 0.5 ? [W(s + o), W(t)] : [W(t), W(s + o)];
      ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '120,110,100'},${0.05 + r() * 0.08})`;
      ctx.beginPath(); ctx.arc(x, y, (0.5 + r() * 2) * k, 0, Math.PI * 2); ctx.fill();
    }
    // Lane markings and crosswalks
    for (const s of STREETS) {
      ctx.strokeStyle = 'rgba(232,190,90,0.75)'; ctx.lineWidth = 0.25 * k; ctx.setLineDash([3 * k, 3 * k]);
      for (const [a, b] of s === 0 ? [[-118, -42], [42, 118]] : [[-118, 118]]) {
        ctx.beginPath(); ctx.moveTo(W(s), W(a)); ctx.lineTo(W(s), W(b)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W(a), W(s)); ctx.lineTo(W(b), W(s)); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(235,230,220,0.6)';
      for (const t of STREETS) {
        if (s === 0 && t === 0) continue;
        for (let i = -3; i <= 3; i++) {
          ctx.fillRect(W(s + i * 2 - 0.5), W(t + hw + 0.5), 1 * k, 2.5 * k);
          ctx.fillRect(W(s + i * 2 - 0.5), W(t - hw - 3), 1 * k, 2.5 * k);
          ctx.fillRect(W(t + hw + 0.5), W(s + i * 2 - 0.5), 2.5 * k, 1 * k);
          ctx.fillRect(W(t - hw - 3), W(s + i * 2 - 0.5), 2.5 * k, 1 * k);
        }
      }
    }
    // Hazard rings under vents
    for (const h of hazards) {
      const x = W(h.x), y = W(h.z), rad = (h.r + 1.4) * k;
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#1b1512'; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      ctx.strokeStyle = '#d99a26'; ctx.lineWidth = 0.5 * k;
      for (let s = -rad * 2; s < rad * 2; s += 1.3 * k) { ctx.beginPath(); ctx.moveTo(x + s, y - rad); ctx.lineTo(x + s + rad, y + rad); ctx.stroke(); }
      ctx.restore();
    }
    // Stencil in the plaza
    ctx.save(); ctx.translate(W(0), W(34));
    ctx.fillStyle = 'rgba(60,50,40,0.22)';
    ctx.font = `900 ${5 * k}px Impact, 'Arial Black', sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('RELAY SQUARE', 0, 0);
    ctx.restore();
  },

  decorate(arena) {
    const g = arena.group;
    // The dead relay pylon in the plaza (solid)
    arena.colliders.push(makeCircle(0, 0, 3.2, 40));
    const steel = mat(0x3d4044, { roughness: 0.5, metalness: 0.7 });
    const pylon = new THREE.Group();
    g.add(pylon);
    const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; pylon.add(o); return o; };
    add(new THREE.CylinderGeometry(3.6, 4, 1.2, 8), mat(0x7d756b, { roughness: 0.9 }), 0, 0.6, 0);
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
    const stacks = [[-150, -150], [140, -170], [170, 120], [-160, 150]];
    const hall = mat(0x3d3330, { roughness: 0.85 });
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
