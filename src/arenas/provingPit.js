// THE PROVING PIT — Cinderhalt Foundry.
// A gutted steelworks where the furnaces never cooled. New riders earn their place
// on the Ashline here, against the Lamplighters' sentry drones.

import * as THREE from 'three';
import { mat, glow } from '../vehicles/parts.js';
import { instanced } from '../world/Arena.js';
import { makeCircle } from '../physics/collision.js';
import { buildBuildings } from '../world/Buildings.js';
import { DAY, NIGHT } from './moods.js';
import { URBAN } from './urbanPalette.js';

const HALF = 60;

export default {
  id: 'provingPit',
  name: 'THE PROVING PIT',
  location: 'Cinderhalt Foundry',
  lore: 'Every rider starts here. The Lamplighters gutted Cinderhalt\'s steelworks and turned it into a qualifying ground — the central crucible still burns, and its floor vents still breathe fire. Survive the sentry drones and the Pit will let you onto the Ashline.',
  hazardsText: 'Floor vents erupt on a cycle. Red drums explode. The crucible is solid steel.',

  half: HALF,
  groundExtent: 200,
  wallHeight: 3.2,

  // Lighting presets. The menu lets the rider pick one; everything visual keys off these.
  moods: {
    day: DAY,
    night: NIGHT,
  },
  defaultMood: 'day',

  // Street lamps: inside the pit (corners/sides) and along the ring road outside the walls.
  lamps: [
    ...[[-56, -20, Math.PI / 2], [-56, 20, Math.PI / 2], [56, -20, -Math.PI / 2], [56, 20, -Math.PI / 2],
      [-20, -56, 0], [20, -56, 0], [-20, 56, Math.PI], [20, 56, Math.PI]].map(([x, z, rot]) => ({ x, z, rot })),
    ...ringLamps(),
  ],

  materials: {
    wall: mat(URBAN.concrete, { roughness: 0.9, metalness: 0 }),
    wallCap: mat(URBAN.accent, { roughness: 0.55, metalness: 0.35 }),
    stripe: mat(0xf2a11f, { roughness: 0.55 }),
    steel: mat(URBAN.steel, { roughness: 0.4, metalness: 0.7 }),
    rust: mat(URBAN.accent, { roughness: 0.6, metalness: 0.3 }),
    concrete: mat(URBAN.concrete, { roughness: 0.95, metalness: 0 }),
    pillar: mat(URBAN.concreteDark, { roughness: 0.7, metalness: 0.2 }),
    ramp: mat(URBAN.steel, { roughness: 0.45, metalness: 0.6 }),
    rampLip: glow(0xffa53a, 2.5),
  },

  // Launch ramps: (x,z) is the low edge center; rot is the heading of the climb.
  ramps: [
    { x: -44, z: 30, rot: Math.PI / 2, w: 7, l: 11, h: 2.3 },
    { x: 44, z: -30, rot: -Math.PI / 2, w: 7, l: 11, h: 2.3 },
    { x: 0, z: 50, rot: Math.PI, w: 8, l: 11, h: 2.1 },
    { x: 0, z: -50, rot: 0, w: 8, l: 11, h: 2.1 },
  ],

  // Static cover (solid)
  blocks: [
    // L-shaped steel walls in each quadrant
    { x: -32, z: -32, w: 14, d: 1.6, h: 2.6, mat: 'steel' }, { x: -38.2, z: -26, w: 1.6, d: 10.4, h: 2.6, mat: 'steel' },
    { x: 32, z: 32, w: 14, d: 1.6, h: 2.6, mat: 'steel' }, { x: 38.2, z: 26, w: 1.6, d: 10.4, h: 2.6, mat: 'steel' },
    { x: 32, z: -32, w: 14, d: 1.6, h: 2.6, mat: 'rust' }, { x: 38.2, z: -38, w: 1.6, d: 10.4, h: 2.6, mat: 'rust' },
    { x: -32, z: 32, w: 14, d: 1.6, h: 2.6, mat: 'rust' }, { x: -38.2, z: 38, w: 1.6, d: 10.4, h: 2.6, mat: 'rust' },
    // Slag ingots near the crucible
    { x: -18, z: 8, w: 5, d: 2.4, h: 1.8, rot: 0.4, mat: 'rust' },
    { x: 18, z: -8, w: 5, d: 2.4, h: 1.8, rot: 0.4, mat: 'rust' },
  ],
  pillars: [
    { x: -24, z: -6, r: 1.3, h: 7 }, { x: 24, z: 6, r: 1.3, h: 7 },
    { x: 8, z: -26, r: 1.3, h: 7 }, { x: -8, z: 26, r: 1.3, h: 7 },
  ],

  props: [
    // Jersey barriers behind side ramps (jump over them)
    ...[-3, 0, 3].map((dz) => ({ type: 'barrier', x: -24, z: 30 + dz, rot: Math.PI / 2 })),
    ...[-3, 0, 3].map((dz) => ({ type: 'barrier', x: 24, z: -30 + dz, rot: Math.PI / 2 })),
    // Crate stacks in corners
    ...[[-50, -50], [-47, -52], [-52, -46], [50, 50], [47, 52], [52, 46], [50, -46], [-50, 46], [46, -52], [-46, 52]].map(([x, z]) => ({ type: 'crate', x, z, rot: Math.random() })),
    ...[[-28, 14], [-30, 16.5], [28, -14], [30, -16.5], [14, 30], [-14, -30], [16.5, 32], [-16.5, -32]].map(([x, z]) => ({ type: 'crate', x, z, rot: Math.random() })),
    // Explosive drums: near vents and walls (chain-reaction bait)
    ...[[-9, -9], [9, 9], [-10.5, -7.5], [10.5, 7.5], [-56, 10], [-56, 13], [56, -10], [56, -13], [-26, -46], [26, 46], [42, 18], [-42, -18]].map(([x, z]) => ({ type: 'barrel', x, z })),
  ],

  hazards: [
    { type: 'vent', x: 0, z: -15, r: 2.6, period: 9, offset: 0 },
    { type: 'vent', x: 0, z: 15, r: 2.6, period: 9, offset: 4.5 },
    { type: 'vent', x: -15, z: 0, r: 2.6, period: 9, offset: 2.2 },
    { type: 'vent', x: 15, z: 0, r: 2.6, period: 9, offset: 6.7 },
    { type: 'vent', x: -40, z: 0, r: 2.2, period: 11, offset: 1 },
    { type: 'vent', x: 40, z: 0, r: 2.2, period: 11, offset: 6.5 },
  ],

  pickups: [
    { type: 'repair', x: -50, z: 0 }, { type: 'repair', x: 50, z: 0 },
    { type: 'seekers', x: -22, z: -22 }, { type: 'seekers', x: 22, z: 22 },
    { type: 'cell', x: 22, z: -22 }, { type: 'cell', x: -22, z: 22 },
    { type: 'seekers', x: 0, z: 0 + 32 }, { type: 'repair', x: 0, z: -32 },
  ],

  spawns: [
    { x: 0, z: 56, h: Math.PI },
    { x: 0, z: -56, h: 0 },
    { x: -52, z: -52, h: Math.PI / 4 },
    { x: 52, z: 52, h: -Math.PI * 0.75 },
    { x: 52, z: -52, h: -Math.PI / 4 },
    { x: -52, z: 52, h: Math.PI * 0.75 },
    { x: -54, z: 22, h: Math.PI / 2 },
    { x: 54, z: -22, h: -Math.PI / 2 },
  ],

  /** Paint the foundry floor onto a canvas. W maps world units to pixels. */
  paintGround(ctx, size, W, k) {
    const rnd = mulberry(7);
    ctx.fillStyle = URBAN.sidewalk;
    ctx.fillRect(0, 0, size, size);
    // Ring road outside the walls
    const r0 = W(-HALF - 12), r1 = W(HALF + 12);
    ctx.fillStyle = URBAN.asphalt; ctx.fillRect(r0, r0, r1 - r0, r1 - r0);
    ctx.strokeStyle = URBAN.yellowLine; ctx.lineWidth = 0.3 * k; ctx.setLineDash([3 * k, 3 * k]);
    const mid = HALF + 7;
    ctx.strokeRect(W(-mid), W(-mid), W(mid) - W(-mid), W(mid) - W(-mid));
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(229,227,219,0.55)'; ctx.lineWidth = 0.18 * k;
    ctx.strokeRect(W(-HALF - 11.5), W(-HALF - 11.5), W(HALF + 11.5) - W(-HALF - 11.5), W(HALF + 11.5) - W(-HALF - 11.5));
    // Inner floor
    const a = W(-HALF), b = W(HALF);
    ctx.fillStyle = '#6c747c';
    ctx.fillRect(a, a, b - a, b - a);
    // Mottled grime: soft-edged blotches so nothing reads as a pattern
    for (let i = 0; i < 900; i++) {
      const x = a + rnd() * (b - a), y = a + rnd() * (b - a), r = (1 + rnd() * 6) * k;
      const dark = rnd() < 0.6;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, dark ? `rgba(36,42,50,${0.02 + rnd() * 0.035})` : `rgba(150,158,166,${0.02 + rnd() * 0.03})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Fine grit
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(30,36,44,0.16)' : 'rgba(170,178,186,0.1)';
      ctx.fillRect(a + rnd() * (b - a), a + rnd() * (b - a), 1 + rnd() * 2, 1 + rnd() * 2);
    }
    // Floor plates
    ctx.strokeStyle = 'rgba(40,46,54,0.35)';
    ctx.lineWidth = Math.max(1, 0.12 * k);
    for (let v = -HALF; v <= HALF; v += 10) {
      ctx.beginPath(); ctx.moveTo(W(v), a); ctx.lineTo(W(v), b); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(a, W(v)); ctx.lineTo(b, W(v)); ctx.stroke();
    }
    // Oil stains
    for (let i = 0; i < 40; i++) {
      const x = W((rnd() - 0.5) * 110), y = W((rnd() - 0.5) * 110), r = (1.5 + rnd() * 4) * k;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(20,24,30,0.22)'); g.addColorStop(1, 'rgba(20,24,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // Scorched ring around the crucible
    const c = W(0);
    let g = ctx.createRadialGradient(c, c, 5 * k, c, c, 22 * k);
    g.addColorStop(0, 'rgba(26,28,32,0.75)'); g.addColorStop(0.4, 'rgba(40,40,42,0.35)'); g.addColorStop(1, 'rgba(40,40,42,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, 22 * k, 0, Math.PI * 2); ctx.fill();
    // Painted circuit ring + lane arrows
    ctx.strokeStyle = URBAN.yellowLine;
    ctx.lineWidth = 0.5 * k;
    ctx.setLineDash([3 * k, 2 * k]);
    ctx.beginPath(); ctx.arc(c, c, 30 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // Hazard hatching under vents
    for (const h of this.hazards) {
      const x = W(h.x), y = W(h.z), r = (h.r + 1.6) * k;
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#1e2227'; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.strokeStyle = '#f2a11f'; ctx.lineWidth = 0.55 * k;
      for (let s = -r * 2; s < r * 2; s += 1.4 * k) { ctx.beginPath(); ctx.moveTo(x + s, y - r); ctx.lineTo(x + s + r, y + r); ctx.stroke(); }
      ctx.restore();
    }
    // Ramp approach chevrons
    ctx.fillStyle = 'rgba(229,227,219,0.75)';
    for (const r of this.ramps) {
      for (let i = 1; i <= 3; i++) {
        const d = -i * 2.6;
        const cx = r.x + Math.sin(r.rot) * d, cz = r.z + Math.cos(r.rot) * d;
        ctx.save(); ctx.translate(W(cx), W(cz)); ctx.rotate(-r.rot);
        ctx.beginPath();
        ctx.moveTo(-2.2 * k, -0.4 * k); ctx.lineTo(0, 0.8 * k); ctx.lineTo(2.2 * k, -0.4 * k);
        ctx.lineTo(2.2 * k, -1.1 * k); ctx.lineTo(0, 0.1 * k); ctx.lineTo(-2.2 * k, -1.1 * k);
        ctx.fill(); ctx.restore();
      }
    }
    // Stenciled town name
    ctx.save();
    ctx.translate(c, W(42));
    ctx.fillStyle = 'rgba(229,227,219,0.22)';
    ctx.font = `900 ${5.5 * k}px Impact, 'Arial Black', sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CINDERHALT', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(c, W(-42));
    ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(229,227,219,0.22)';
    ctx.font = `900 ${4 * k}px Impact, 'Arial Black', sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('PROVING PIT', 0, 0);
    ctx.restore();
  },

  /** Landmarks and set dressing unique to this arena. */
  decorate(arena, scene) {
    const g = arena.group;
    const M = this.materials;
    // --- The Crucible: central furnace stack (solid) ---
    arena.colliders.push(makeCircle(0, 0, 5.6, 30));
    const crucible = new THREE.Group();
    g.add(crucible);
    const shell = mat(0x4a525c, { roughness: 0.5, metalness: 0.65 });
    const band = glow(0xff6a14, 2.2);
    const add = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = true; o.receiveShadow = true; crucible.add(o); return o; };
    add(new THREE.CylinderGeometry(5.6, 6.2, 2.4, 14), shell, 1.2);
    add(new THREE.CylinderGeometry(4.8, 5.6, 5, 14), M.rust, 4.9);
    const b1 = add(new THREE.CylinderGeometry(4.85, 4.85, 0.35, 14), band, 3.4);
    add(new THREE.CylinderGeometry(3.6, 4.8, 3, 14), shell, 8.9);
    const b2 = add(new THREE.CylinderGeometry(3.7, 3.7, 0.3, 14), band, 10.6);
    add(new THREE.CylinderGeometry(3.9, 3.6, 0.9, 14), M.steel, 11.2);
    const mouth = add(new THREE.CircleGeometry(3.3, 14).rotateX(-Math.PI / 2), glow(0xffa040, 3.5), 11.66);
    b1.castShadow = b2.castShadow = mouth.castShadow = false;
    // Support struts
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7, 0.7), M.steel);
      s.position.set(Math.cos(a) * 5.9, 3.5, Math.sin(a) * 5.9);
      s.rotation.z = Math.cos(a) * 0.12; s.rotation.x = -Math.sin(a) * 0.12;
      s.castShadow = true;
      crucible.add(s);
    }
    const glowLight = new THREE.PointLight(0xff7a2a, 40, 30, 1.4);
    glowLight.position.set(0, 13, 0);
    crucible.add(glowLight);
    arena.animated.push((dt, t, game) => {
      const f = 0.85 + Math.sin(t * 2.1) * 0.08 + Math.sin(t * 7.3) * 0.05;
      band.emissiveIntensity = 2.2 * f;
      glowLight.intensity = 40 * f;
      if (game && Math.random() < 0.5) game.effects.smokePuff((Math.random() - 0.5) * 3, 12, (Math.random() - 0.5) * 3, true, 2.2);
      if (game && Math.random() < 0.3) game.effects.fireLick((Math.random() - 0.5) * 2.5, 11.8, (Math.random() - 0.5) * 2.5, 1.6);
    });

    // --- Cinderhalt itself: a ring road, then city blocks rising around the pit ---
    const rnd = mulberry(3);
    const tints = URBAN.wallVariants;
    const blocks = [];
    const ROAD = HALF + 12; // inner edge of the first building row
    for (let side = 0; side < 4; side++) {
      for (let row = 0; row < 2; row++) {
        let along = -HALF - 30;
        while (along < HALF + 30) {
          const w = 10 + rnd() * 12, gap = rnd() < 0.3 ? 6 : 1.2;
          const d = 12 + rnd() * 8;
          const h = row === 0 ? 9 + rnd() * 12 : 18 + rnd() * 20;
          const out = ROAD + row * 22 + d / 2;
          const c = along + w / 2;
          const x = side === 0 ? c : side === 1 ? out : side === 2 ? -c : -out;
          const z = side === 0 ? -out : side === 1 ? c : side === 2 ? out : -c;
          blocks.push({ x, z, w, d, h, rot: side % 2 ? Math.PI / 2 : 0, color: tints[(rnd() * tints.length) | 0] });
          along += w + gap;
        }
      }
    }
    const city = buildBuildings(blocks, { seed: 7 });
    g.add(city.mesh);
    arena.windowMaterial = city.wallMaterial;
    // Rooftop clutter (vents, water tanks)
    const clutter = [];
    for (const b of blocks) {
      const n = (rnd() * 3) | 0;
      for (let i = 0; i < n; i++) {
        clutter.push({ x: b.x + (rnd() - 0.5) * b.w * 0.6, y: b.h, z: b.z + (rnd() - 0.5) * b.d * 0.6, rot: b.rot, sx: 1.5 + rnd() * 2.5, sy: 0.8 + rnd() * 1.6, sz: 1.5 + rnd() * 2.5 });
      }
    }
    const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    instanced(g, unit, mat(URBAN.concreteDark, { roughness: 0.8 }), clutter, { cast: true });
    // Smokestacks with glowing rims
    const stacks = [[-78, -70], [70, -82], [84, 64], [-70, 80], [-92, 10], [92, -20]];
    const stackGeo = new THREE.CylinderGeometry(2.2, 3, 36, 10).translate(0, 18, 0);
    const rimGeo = new THREE.CylinderGeometry(2.3, 2.3, 0.6, 10).translate(0, 36, 0);
    instanced(g, stackGeo, mat(URBAN.concreteDark, { roughness: 0.85, metalness: 0.1 }), stacks.map(([x, z]) => ({ x, z })), { cast: false });
    instanced(g, rimGeo, glow(0xff5a14, 2), stacks.map(([x, z]) => ({ x, z })), { cast: false });
    arena.animated.push((dt, t, game) => {
      if (!game) return;
      for (const [x, z] of stacks) if (Math.random() < 0.25) game.effects.smokePuff(x, 37, z, true, 3.5);
    });
  },
};

/** Lamps every ~20 m along the outer ring road, facing the road. */
function ringLamps() {
  const out = [], d = HALF + 3.2;
  for (let v = -HALF; v <= HALF; v += 20) {
    out.push({ x: v, z: -d, rot: Math.PI }, { x: v, z: d, rot: 0 }, { x: -d, z: v, rot: -Math.PI / 2 }, { x: d, z: v, rot: Math.PI / 2 });
  }
  return out;
}

/** Deterministic PRNG so the floor looks the same every visit. */
function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
