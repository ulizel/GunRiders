// City blocks around an arena: boxes with window facades, parapet roofs and rooftop
// clutter, merged into one mesh (two materials) so a whole skyline is 2 draw calls.
// Window glow is an emissive map whose intensity follows the arena mood.

import * as THREE from 'three';

const MODULE = 24; // meters of facade covered by one texture repeat (8 windows of 3 m)

function facadeTextures(seed) {
  let a = seed;
  const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const size = 512, cell = size / 8;
  const base = document.createElement('canvas'); base.width = base.height = size;
  const glow = document.createElement('canvas'); glow.width = glow.height = size;
  const b = base.getContext('2d'), g = glow.getContext('2d');
  b.fillStyle = '#d8d0c4'; b.fillRect(0, 0, size, size);
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
  // floor slab lines
  b.fillStyle = 'rgba(0,0,0,0.10)';
  for (let y = 0; y < 8; y++) b.fillRect(0, y * cell + cell - 6, size, 6);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const px = x * cell + cell * 0.2, py = y * cell + cell * 0.18, w = cell * 0.6, h = cell * 0.6;
      b.fillStyle = '#2a2c30'; b.fillRect(px - 3, py - 3, w + 6, h + 6);   // frame
      b.fillStyle = '#3c4148'; b.fillRect(px, py, w, h);                    // dark glass
      b.fillStyle = 'rgba(255,255,255,0.08)'; b.fillRect(px, py, w, h * 0.35);
      if (rnd() < 0.42) {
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

function roofTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#c9c1b4'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#8f877c'; x.fillRect(0, 0, 256, 14); x.fillRect(0, 242, 256, 14); x.fillRect(0, 0, 14, 256); x.fillRect(242, 0, 14, 256);
  x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 2; x.strokeRect(26, 26, 204, 204);
  for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; x.fillRect(Math.random() * 256, Math.random() * 256, 6, 6); }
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
    vertexColors: true, roughness: 0.85, metalness: 0.05,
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
