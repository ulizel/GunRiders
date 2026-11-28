// City blocks around an arena: boxes with window facades, parapet roofs and rooftop
// clutter, merged into one mesh (two materials) so a whole skyline is 2 draw calls.
// Window glow is an emissive map whose intensity follows the arena mood.

import * as THREE from 'three';

const MODULE = 24; // meters of facade covered by one texture repeat (8 windows of 3 m)

// Textures are drawn so that, multiplied by a building's wall tint (~#D4D0C6), the frames
// and ledges land on the accent color (#788B9D) and the glass on the window color (#29394C).
const FACADE = {
  wall: '#f2f2f2',
  accent: '#91a9c4',   // ≈ accent / wall tint
  glass: '#33465f',    // ≈ window / wall tint
  glassHi: '#4a6080',  // sky reflection on the upper pane
  sill: '#e6e8ea',
};

function facadeTextures(seed) {
  let a = seed;
  const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const size = 512, cell = size / 8;
  const base = document.createElement('canvas'); base.width = base.height = size;
  const glow = document.createElement('canvas'); glow.width = glow.height = size;
  const b = base.getContext('2d'), g = glow.getContext('2d');
  b.fillStyle = FACADE.wall; b.fillRect(0, 0, size, size);
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
  // Subtle weathering: a few faint vertical streaks (kept low-contrast to avoid noise)
  for (let i = 0; i < 18; i++) {
    b.fillStyle = `rgba(90,96,104,${0.03 + rnd() * 0.04})`;
    b.fillRect(rnd() * size, 0, 2 + rnd() * 6, size);
  }
  // Floor ledges in the accent color
  b.fillStyle = FACADE.accent;
  for (let y = 0; y < 8; y++) b.fillRect(0, y * cell + cell - 5, size, 5);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const px = x * cell + cell * 0.2, py = y * cell + cell * 0.2, w = cell * 0.6, h = cell * 0.55;
      b.fillStyle = FACADE.accent; b.fillRect(px - 3, py - 3, w + 6, h + 6);    // frame
      b.fillStyle = FACADE.glass; b.fillRect(px, py, w, h);                     // dark glass
      b.fillStyle = FACADE.glassHi; b.fillRect(px, py, w, h * 0.3);             // reflection
      b.fillStyle = FACADE.accent; b.fillRect(px + w / 2 - 1.5, py, 3, h);      // mullion
      b.fillStyle = FACADE.sill; b.fillRect(px - 3, py + h + 3, w + 6, 3);      // sill catches light
      if (rnd() < 0.42) { // lit at night only (emissive intensity follows the mood)
        const warm = rnd();
        g.fillStyle = warm < 0.75 ? '#ffd9a0' : warm < 0.92 ? '#ffb070' : '#a8d8ff';
        g.fillRect(px, py, w, h);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + w / 2 - 1, py, 2, h); g.fillRect(px, py + h / 2 - 1, w, 2);
      }
    }
  }
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: mk(base, true), emissiveMap: mk(glow, true) };
}

/** Roof: concrete field a step darker than the walls, light parapet rim, accent inner line. */
function roofTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#a9adb0'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(60,66,72,${Math.random() * 0.05})`; x.fillRect(Math.random() * 256, Math.random() * 256, 8, 8); }
  x.fillStyle = '#e8e8e6'; x.fillRect(0, 0, 256, 12); x.fillRect(0, 244, 256, 12); x.fillRect(0, 0, 12, 256); x.fillRect(244, 0, 12, 256);
  x.strokeStyle = FACADE.accent; x.lineWidth = 3; x.strokeRect(14, 14, 228, 228);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * list: [{ x, z, w, d, h, rot, color }]. Returns { mesh, wallMaterial }.
 */
export function buildBuildings(list, { seed = 11, roofColor = 0xffffff } = {}) {
  const tex = facadeTextures(seed);
  const wallMat = new THREE.MeshStandardMaterial({
    map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1,
    vertexColors: true, roughness: 0.82, metalness: 0.02,
  });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTexture(), color: roofColor, vertexColors: true, roughness: 0.9, metalness: 0 });

  const pos = [], nor = [], uv = [], col = [], wallIdx = [], roofIdx = [];
  const c = new THREE.Color();
  const quad = (pts, n, uvs, target) => {
    const base = pos.length / 3;
    for (let i = 0; i < 4; i++) { pos.push(...pts[i]); nor.push(...n); uv.push(...uvs[i]); col.push(c.r, c.g, c.b); }
    target.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const b of list) {
    c.set(b.color ?? 0xffffff);
    const cs = Math.cos(b.rot || 0), sn = Math.sin(b.rot || 0);
    const P = (lx, y, lz) => [b.x + lx * cs + lz * sn, y, b.z - lx * sn + lz * cs];
    const N = (lx, lz) => [lx * cs + lz * sn, 0, -lx * sn + lz * cs];
    const hw = b.w / 2, hd = b.d / 2, h = b.h;
    // random facade offset so neighbours don't share the same window pattern
    const ou = (Math.abs(Math.floor(b.x * 7 + b.z * 13)) % 8) / 8, ov = 0;
    const su = (len) => len / MODULE, sv = h / MODULE;
    // corners as (lx, lz)
    const fl = [-hw, hd], fr = [hw, hd], br = [hw, -hd], bl = [-hw, -hd];
    const wallQ = (p, q, n, len) => {
      const a = P(p[0], 0, p[1]), bq = P(q[0], 0, q[1]);
      quad([[a[0], 0, a[2]], [bq[0], 0, bq[2]], [bq[0], h, bq[2]], [a[0], h, a[2]]], N(n[0], n[1]),
        [[ou, ov], [ou + su(len), ov], [ou + su(len), ov + sv], [ou, ov + sv]], wallIdx);
    };
    wallQ(fl, fr, [0, 1], b.w);
    wallQ(fr, br, [1, 0], b.d);
    wallQ(br, bl, [0, -1], b.w);
    wallQ(bl, fl, [-1, 0], b.d);
    const r = [P(-hw, h, hd), P(hw, h, hd), P(hw, h, -hd), P(-hw, h, -hd)];
    quad(r, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], roofIdx);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex([...wallIdx, ...roofIdx]);
  g.addGroup(0, wallIdx.length, 0);
  g.addGroup(wallIdx.length, roofIdx.length, 1);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, [wallMat, roofMat]);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return { mesh, wallMaterial: wallMat };
}
