// THE ASHLINE DUNES — big open desert (~420 m): rolling hills, dune fields, a flat salt pan
// in the middle for high-speed fights, scattered rock clusters for cover, wrecked trucks with
// fuel drums, gas vents and a rusted water tower as a landmark. Terrain is a heightfield
// (world/Terrain.js) shared by physics, rendering and line of sight.

import * as THREE from 'three';
import { mat, glow } from '../vehicles/parts.js';
import { makeCircle } from '../physics/collision.js';
import { fbm, smoothstep } from '../world/Terrain.js';
import { DAY, NIGHT } from './moods.js';
import { decorateDesertGround, bakeDesertSun } from './desertGround.js';

const HALF = 210;

/** Ground height: rolling hills + dune ridges in patches, flattened in the middle, rim at the edge. */
function height(x, z) {
  const r = Math.hypot(x, z);
  let h = fbm(x / 95, z / 95, 3, 3) * 9 - 2.5;                         // rolling hills
  const warp = fbm(x / 60, z / 60, 2, 9) * 6;
  const ridge = (Math.sin((x * 0.8 + z * 0.6) / 13 + warp) + 1) / 2;   // dune crests
  h += ridge ** 2.2 * 3.4 * smoothstep(0.42, 0.62, fbm(x / 130, z / 130, 2, 21));
  h *= 0.2 + 0.8 * smoothstep(28, 75, r);                               // salt pan in the middle
  h += smoothstep(HALF - 28, HALF + 25, Math.max(Math.abs(x), Math.abs(z))) * 18; // dune rim
  return Math.max(0, h);
}

// Deterministic placement
function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry(77);
const spot = (minR, maxR) => { const a = rnd() * Math.PI * 2, d = minR + rnd() * (maxR - minR); return [Math.cos(a) * d, Math.sin(a) * d]; };

// Rock clusters: the main cover out here
const rocks = [];
for (let c = 0; c < 16; c++) {
  const [cx, cz] = spot(45, 175);
  const n = 2 + ((rnd() * 4) | 0);
  for (let i = 0; i < n; i++) rocks.push({ x: cx + (rnd() - 0.5) * 12, z: cz + (rnd() - 0.5) * 12, r: 1.4 + rnd() * 2.6 });
}
const TOWER = { x: 64, z: -72 };

// Wrecked trucks with fuel drums nearby (explosive), plus a few lone drums
const props = [];
for (let i = 0; i < 9; i++) {
  const [x, z] = spot(35, 170);
  props.push({ type: 'wreck', x, z, rot: rnd() * Math.PI });
  for (let k = 0; k < 3; k++) props.push({ type: 'barrel', x: x + 3 + rnd() * 2, z: z + (rnd() - 0.5) * 4 });
}
for (let i = 0; i < 8; i++) { const [x, z] = spot(20, 180); props.push({ type: 'crate', x, z, rot: rnd() }); }

const hazards = [];
for (let i = 0; i < 6; i++) { const [x, z] = spot(50, 165); hazards.push({ type: 'vent', x, z, r: 2.6, period: 10 + rnd() * 4, offset: rnd() * 10 }); }

const pickups = [];
const ptypes = ['repair', 'repair', 'repair', 'seekers', 'seekers', 'seekers', 'power', 'power', 'ricochet', 'ricochet', 'cell', 'cell', 'cell', 'seekers'];
ptypes.forEach((type, i) => {
  const a = (i / ptypes.length) * Math.PI * 2 + rnd() * 0.3, d = i % 2 ? 60 + rnd() * 30 : 120 + rnd() * 40;
  pickups.push({ type, x: Math.cos(a) * d, z: Math.sin(a) * d });
});

const spawns = [];
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * Math.PI * 2, d = 165;
  const x = Math.cos(a) * d, z = Math.sin(a) * d;
  spawns.push({ x, z, h: Math.atan2(-x, -z) }); // face the middle
}

export default {
  id: 'desert',
  name: 'THE ASHLINE DUNES',
  location: 'The open waste south of Cinderhalt',
  lore: 'Nothing out here but sand, wrecks and the occasional gas pocket.',
  hazardsText: 'Wide open: hills, dunes, rocks for cover. Gas vents and fuel drums.',

  half: HALF,
  groundExtent: 520,
  wallHeight: 3.2,
  wallTop: 80,          // boundary sits under the dune rim
  perimeter: 'hidden',
  drones: 6,
  terrain: { size: 520, res: 260, height },
  terrainShade: 8,
  terrainShadeRange: [0.8, 1.1], // valleys darker, crests lighter
  decorateGround: decorateDesertGround, // ripples, tint, terrain shadows (arenas/desertGround.js)
  onMood: (arena, m) => bakeDesertSun(arena, m.sunDir), // terrain shadows follow the sun

  moods: {
    // Low sun + softer sky fill so hills and dunes read through light and shade
    day: { ...DAY, sunDir: [-0.75, 0.5, 0.45], sunIntensity: 2.6, hemiIntensity: 0.65, fog: 0xd6d3cc, fogNear: 130, fogFar: 330, outerGround: 0xc9b28a },
    night: { ...NIGHT, fogNear: 90, fogFar: 230, outerGround: 0x141720 },
  },
  defaultMood: 'day',

  materials: {
    wall: mat(0xb9a27c, { roughness: 0.95 }),
    wallCap: mat(0x8a7a64, { roughness: 0.8 }),
    stripe: mat(0xf2a11f, { roughness: 0.55 }),
    steel: mat(0x6c7682, { roughness: 0.4, metalness: 0.7 }),
    pillar: mat(0x9c6b4a, { roughness: 0.9 }),
    ramp: mat(0x7d6a52, { roughness: 0.7, metalness: 0.2 }),
    rampLip: glow(0xffa53a, 2.0),
  },

  // A few kicker ramps on the salt pan for high-speed jumps
  ramps: [
    { x: -30, z: 6, rot: Math.PI / 2, w: 7, l: 10, h: 2.2 },
    { x: 30, z: -6, rot: -Math.PI / 2, w: 7, l: 10, h: 2.2 },
    { x: 4, z: 34, rot: Math.PI, w: 7, l: 10, h: 2.0 },
  ],
  blocks: [],
  pillars: [],
  props,
  hazards,
  pickups,
  spawns,

  paintGround(ctx, size, W, k) {
    const r = mulberry(5);
    const span = (a, b) => W(b) - W(a);
    ctx.fillStyle = '#c9b48d'; ctx.fillRect(0, 0, size, size);
    // Broad light/dark sand patches (soft, low contrast)
    for (let i = 0; i < 260; i++) {
      const x = W((r() - 0.5) * 520), y = W((r() - 0.5) * 520), rad = (8 + r() * 30) * k;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const dark = r() < 0.5;
      // faint now: the terrain tint carries the color variation
      g.addColorStop(0, dark ? 'rgba(150,120,85,0.08)' : 'rgba(235,220,190,0.1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // Wind ripples: short faint strokes all leaning the same way
    ctx.strokeStyle = 'rgba(120,95,65,0.06)'; ctx.lineWidth = 1;
    for (let i = 0; i < 2600; i++) {
      const x = r() * size, y = r() * size, l = (1.5 + r() * 3) * k;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + l * 0.5, y - l * 0.25, x + l, y + l * 0.1); ctx.stroke();
    }
    // Salt pan in the middle: pale crust with crack lines
    const c = W(0), sr = 48 * k;
    let g = ctx.createRadialGradient(c, c, 0, c, c, sr);
    g.addColorStop(0, 'rgba(232,226,212,0.95)'); g.addColorStop(0.7, 'rgba(226,216,196,0.8)'); g.addColorStop(1, 'rgba(226,216,196,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, sr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(150,140,120,0.14)'; ctx.lineWidth = 1;
    for (let i = 0; i < 120; i++) {
      let x = c + (r() - 0.5) * sr * 1.4, y = c + (r() - 0.5) * sr * 1.4;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 3; j++) { x += (r() - 0.5) * 3 * k; y += (r() - 0.5) * 3 * k; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // Old tire trails crossing the waste
    ctx.strokeStyle = 'rgba(110,85,60,0.18)'; ctx.lineWidth = 0.35 * k;
    for (let i = 0; i < 7; i++) {
      let x = W((r() - 0.5) * 400), y = W((r() - 0.5) * 400), a = r() * Math.PI * 2;
      for (const off of [0, 1.6 * k]) {
        let px = x + off, py = y, pa = a;
        ctx.beginPath(); ctx.moveTo(px, py);
        for (let j = 0; j < 30; j++) { pa += (r() - 0.5) * 0.25; px += Math.cos(pa) * 6 * k; py += Math.sin(pa) * 6 * k; ctx.lineTo(px, py); }
        ctx.stroke();
      }
    }
    // Hazard rings under vents
    for (const h of hazards) {
      const x = W(h.x), y = W(h.z), rad = (h.r + 1.4) * k;
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#3a2f26'; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      ctx.strokeStyle = '#f2a11f'; ctx.lineWidth = 0.55 * k;
      for (let s = -rad * 2; s < rad * 2; s += 1.3 * k) { ctx.beginPath(); ctx.moveTo(x + s, y - rad); ctx.lineTo(x + s + rad, y + rad); ctx.stroke(); }
      ctx.restore();
    }
    void span;
  },

  decorate(arena) {
    const g = arena.group, H = arena.heightAt;
    // Rocks: faceted boulders, half-sunk into the sand, solid cover
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMats = [mat(0x9c6b4a, { roughness: 0.95 }), mat(0x86593c, { roughness: 0.95 }), mat(0xa8806a, { roughness: 0.95 })];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const groups = rockMats.map(() => []);
    for (const rk of rocks) {
      const y = H(rk.x, rk.z);
      arena.colliders.push(makeCircle(rk.x, rk.z, rk.r * 0.9, y + rk.r * 1.3));
      groups[(rnd() * groups.length) | 0].push({ ...rk, y });
    }
    groups.forEach((list, i) => {
      const im = new THREE.InstancedMesh(rockGeo, rockMats[i], Math.max(1, list.length));
      list.forEach((rk, j) => {
        pos.set(rk.x, rk.y + rk.r * 0.35, rk.z);
        q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3));
        sc.set(rk.r, rk.r * (0.8 + rnd() * 0.5), rk.r * (0.9 + rnd() * 0.3));
        im.setMatrixAt(j, m4.compose(pos, q, sc));
      });
      im.count = list.length;
      im.castShadow = true; im.receiveShadow = true;
      g.add(im);
    });
    // Rusted water tower: the landmark you can see from anywhere
    const ty = H(TOWER.x, TOWER.z);
    arena.colliders.push(makeCircle(TOWER.x, TOWER.z, 3.4, ty + 20));
    const rust = mat(0x8a4f36, { roughness: 0.8, metalness: 0.3 }), steel = mat(0x5c5652, { roughness: 0.6, metalness: 0.5 });
    const tower = new THREE.Group();
    tower.position.set(TOWER.x, ty, TOWER.z);
    for (const [x, z] of [[-2.4, -2.4], [2.4, 2.4], [2.4, -2.4], [-2.4, 2.4]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 14, 0.4), steel);
      leg.position.set(x, 7, z); leg.castShadow = true; tower.add(leg);
    }
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 5, 12), rust);
    tank.position.y = 16.5; tank.castShadow = true; tower.add(tank);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.5, 2, 12), steel);
    roof.position.y = 20; tower.add(roof);
    g.add(tower);
  },
};
