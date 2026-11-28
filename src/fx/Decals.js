// Soft ground decals (scorch marks) in one instanced draw call, ring-buffered.

import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function scorchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 128, 128); // alphaMap reads green: paint grayscale
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, '#f2f2f2');
  g.addColorStop(0.45, '#999');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // ragged splatter so marks don't look like perfect discs
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 20;
    const v = (50 + Math.random() * 80) | 0;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath(); ctx.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + Math.random() * 6, 0, Math.PI * 2); ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

export class Decals {
  constructor(scene, max = 48) {
    this.max = max;
    this.next = 0;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0b0806, alphaMap: scorchTexture(), transparent: true, opacity: 0.8, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  add(x, y, z, size) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    _q.setFromAxisAngle(_up, Math.random() * Math.PI * 2);
    _m.compose(_p.set(x, y + 0.04, z), _q, _s.set(size, 1, size));
    this.mesh.setMatrixAt(i, _m);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
