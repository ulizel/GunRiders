// Generic arena builder. Reads an arena definition (see arenas/) and produces the
// ground, perimeter, static cover, ramps, decor and the collider list + heightAt().

import * as THREE from 'three';
import { makeBox, makeCircle } from '../physics/collision.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();

/** Build one InstancedMesh from a list of {x,y,z,rot,sx,sy,sz}. */
export function instanced(scene, geo, mat, list, { cast = true, receive = true } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => {
    _p.set(t.x, t.y ?? 0, t.z);
    _q.setFromEuler(_e.set(t.rx || 0, t.rot || 0, 0));
    _s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
  });
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  scene.add(mesh);
  return mesh;
}

export class Arena {
  constructor(def, scene, quality) {
    this.def = def;
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.colliders = [];
    this.half = def.half;
    this.ramps = def.ramps.map((r) => ({ ...r, c: Math.cos(r.rot), s: Math.sin(r.rot) }));
    this.heightAt = this.heightAt.bind(this);
    this.animated = [];

    this.buildGround(quality.groundTex);
    this.buildPerimeter();
    this.buildBlocks();
    this.buildRamps();
    // Arena-specific set dressing & landmarks
    def.decorate?.(this, scene);
  }

  /** Ground height at a point (ramps only; the arena floor is y=0). */
  heightAt(x, z) {
    let h = 0;
    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      const dx = x - r.x, dz = z - r.z;
      const lx = dx * r.c - dz * r.s;
      const lz = dx * r.s + dz * r.c;
      if (lx > -r.w / 2 && lx < r.w / 2 && lz > 0 && lz < r.l) {
        const y = (lz / r.l) * r.h;
        if (y > h) h = y;
      }
    }
    return h;
  }

  buildGround(texSize) {
    const def = this.def;
    const extent = def.groundExtent;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = texSize;
    const ctx = canvas.getContext('2d');
    const k = texSize / extent;
    // World (x,z) -> canvas pixels
    const W = (x) => (x + extent / 2) * k;
    def.paintGround(ctx, texSize, W, k);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(extent, extent);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.05 });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Far backdrop floor so the fog never reveals an edge
    const far = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: def.palette.outerGround }));
    far.position.y = -0.05;
    this.group.add(far);
  }

  buildPerimeter() {
    const def = this.def, h = this.half, t = 2;
    const wallH = def.wallHeight;
    const add = (x, z, hx, hz) => this.colliders.push(makeBox(x, z, hx, hz, 0, wallH + 10));
    add(0, -h - t / 2, h + t, t / 2);
    add(0, h + t / 2, h + t, t / 2);
    add(-h - t / 2, 0, t / 2, h + t);
    add(h + t / 2, 0, t / 2, h + t);
    // Visual wall segments
    const seg = 6, list = [], caps = [];
    for (let i = -h; i < h; i += seg) {
      const c = i + seg / 2;
      list.push({ x: c, z: -h - t / 2, rot: 0 }, { x: c, z: h + t / 2, rot: 0 }, { x: -h - t / 2, z: c, rot: Math.PI / 2 }, { x: h + t / 2, z: c, rot: Math.PI / 2 });
    }
    for (let i = -h; i <= h; i += seg) {
      caps.push({ x: i, z: -h - t / 2 }, { x: i, z: h + t / 2 }, { x: -h - t / 2, z: i }, { x: h + t / 2, z: i });
    }
    const wallGeo = new THREE.BoxGeometry(seg - 0.25, wallH, t);
    wallGeo.translate(0, wallH / 2, 0);
    instanced(this.group, wallGeo, def.materials.wall, list);
    const capGeo = new THREE.BoxGeometry(t + 0.5, wallH + 0.8, t + 0.5);
    capGeo.translate(0, (wallH + 0.8) / 2, 0);
    instanced(this.group, capGeo, def.materials.wallCap, caps);
    // Hazard stripe band along the inner wall face
    const bandGeo = new THREE.BoxGeometry(seg - 0.25, 0.5, 0.05);
    const bands = list.map((w) => {
      const inward = w.rot === 0 ? -Math.sign(w.z) : -Math.sign(w.x);
      return w.rot === 0
        ? { x: w.x, y: 0.6, z: w.z + inward * (t / 2 + 0.03), rot: 0 }
        : { x: w.x + inward * (t / 2 + 0.03), y: 0.6, z: w.z, rot: Math.PI / 2 };
    });
    instanced(this.group, bandGeo, def.materials.stripe, bands, { cast: false });
  }

  buildBlocks() {
    const def = this.def;
    const byMat = new Map();
    for (const b of def.blocks) {
      this.colliders.push(makeBox(b.x, b.z, b.w / 2, b.d / 2, b.rot || 0, b.h));
      const key = b.mat || 'steel';
      if (!byMat.has(key)) byMat.set(key, []);
      byMat.get(key).push(b);
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    unit.translate(0, 0.5, 0);
    for (const [key, list] of byMat) {
      instanced(this.group, unit, def.materials[key], list.map((b) => ({ x: b.x, z: b.z, rot: b.rot || 0, sx: b.w, sy: b.h, sz: b.d })));
    }
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    cyl.translate(0, 0.5, 0);
    if (def.pillars.length) {
      for (const p of def.pillars) this.colliders.push(makeCircle(p.x, p.z, p.r, p.h));
      instanced(this.group, cyl, def.materials.pillar, def.pillars.map((p) => ({ x: p.x, z: p.z, sx: p.r, sy: p.h, sz: p.r })));
    }
  }

  buildRamps() {
    const mats = this.def.materials;
    for (const r of this.ramps) {
      const g = new THREE.BoxGeometry(r.w, r.h, r.l);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getZ(i) < 0) p.setY(i, -r.h / 2 + 0.02);
      g.computeVertexNormals();
      g.translate(0, r.h / 2, r.l / 2);
      const m = new THREE.Mesh(g, mats.ramp);
      m.position.set(r.x, 0, r.z);
      m.rotation.y = r.rot;
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      // Glowing lip marks the launch edge
      const lip = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.12, 0.25), mats.rampLip);
      lip.position.set(0, r.h, r.l - 0.12);
      m.add(lip);
      // Side rails
      for (const sx of [-1, 1]) {
        const rg = new THREE.BoxGeometry(0.25, 0.3, r.l);
        const rp = rg.attributes.position;
        for (let i = 0; i < rp.count; i++) {
          const z = rp.getZ(i) + r.l / 2;
          rp.setY(i, rp.getY(i) + (z / r.l) * r.h + 0.15);
        }
        rg.computeVertexNormals();
        const rail = new THREE.Mesh(rg, mats.stripe);
        rail.position.set(sx * (r.w / 2 - 0.12), 0, r.l / 2);
        m.add(rail);
      }
    }
  }

  update(dt, time, game) {
    for (const a of this.animated) a(dt, time, game);
  }
}
