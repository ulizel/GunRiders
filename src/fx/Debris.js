// Pooled physical debris chunks (instanced). Used for wrecks, broken props and impacts.

import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export class Debris {
  constructor(scene, max = 220) {
    this.max = max;
    this.lifeScale = 1; // Ultra lets debris linger
    const geo = new THREE.IcosahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.2, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.items = [];
    this.color = new THREE.Color();
    // ensure instanceColor exists
    this.mesh.setColorAt(0, this.color);
  }

  spawn(x, y, z, vx, vy, vz, size, color, life = 3) {
    life *= this.lifeScale;
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      x, y, z, vx, vy, vz, size, life, maxLife: life,
      rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
      wx: (Math.random() - 0.5) * 14, wy: (Math.random() - 0.5) * 14, wz: (Math.random() - 0.5) * 14,
      color: color instanceof THREE.Color ? color.clone() : new THREE.Color(color),
      sx: 0.6 + Math.random() * 0.8, sy: 0.5 + Math.random() * 0.6, sz: 0.6 + Math.random() * 0.8,
    });
  }

  burst(x, y, z, count, speed, size, colors, upward = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
      this.spawn(x, y, z, Math.cos(a) * s, (4 + Math.random() * 8) * upward, Math.sin(a) * s,
        size * (0.5 + Math.random() * 0.8), colors[(Math.random() * colors.length) | 0], 2.5 + Math.random() * 2);
    }
  }

  update(dt) {
    const items = this.items;
    let n = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      const d = items[i];
      d.life -= dt;
      if (d.life <= 0) { items.splice(i, 1); continue; }
      d.vy -= 28 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      const floor = (this.heightAt ? this.heightAt(d.x, d.z) : 0) + d.size * 0.3;
      if (d.y < floor) {
        d.y = floor;
        d.vy = Math.abs(d.vy) > 2 ? -d.vy * 0.35 : 0;
        d.vx *= 0.7; d.vz *= 0.7; d.wx *= 0.7; d.wy *= 0.7; d.wz *= 0.7;
      }
      d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
    }
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      const k = Math.min(1, d.life / 0.6) * d.size;
      _p.set(d.x, d.y, d.z);
      _q.setFromEuler(_e.set(d.rx, d.ry, d.rz));
      _s.set(d.sx * k, d.sy * k, d.sz * k);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, d.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
