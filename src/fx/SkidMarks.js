// Ring buffer of tire-mark quads laid on the ground. One draw call for all vehicles.

import * as THREE from 'three';

export class SkidMarks {
  constructor(scene, maxSegments = 700) {
    this.max = maxSegments;
    this.next = 0;
    this.pos = new Float32Array(maxSegments * 4 * 3);
    this.col = new Float32Array(maxSegments * 4 * 4);
    const idx = new Uint32Array(maxSegments * 6);
    for (let i = 0; i < maxSegments; i++) {
      const v = i * 4, k = i * 6;
      idx[k] = v; idx[k + 1] = v + 2; idx[k + 2] = v + 1;
      idx[k + 3] = v + 1; idx[k + 4] = v + 2; idx[k + 5] = v + 3;
    }
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('color', this.colAttr);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.dirty = false;
  }

  /** Add a segment from (ax,az) to (bx,bz) at height y. */
  add(ax, ay, az, bx, by, bz, width, alpha, r = 0.03, g = 0.03, b = 0.03) {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    const nx = (-dz / len) * width * 0.5, nz = (dx / len) * width * 0.5;
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const p = this.pos, o = i * 12;
    p[o] = ax + nx; p[o + 1] = ay + 0.03; p[o + 2] = az + nz;
    p[o + 3] = ax - nx; p[o + 4] = ay + 0.03; p[o + 5] = az - nz;
    p[o + 6] = bx + nx; p[o + 7] = by + 0.03; p[o + 8] = bz + nz;
    p[o + 9] = bx - nx; p[o + 10] = by + 0.03; p[o + 11] = bz - nz;
    const c = this.col, q = i * 16;
    for (let k = 0; k < 4; k++) { c[q + k * 4] = r; c[q + k * 4 + 1] = g; c[q + k * 4 + 2] = b; c[q + k * 4 + 3] = alpha; }
    this.dirty = true;
  }

  update() {
    if (!this.dirty) return;
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.dirty = false;
  }
}
