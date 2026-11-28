// GPU point-sprite particle system with CPU simulation. Two instances are used:
// additive (fire, sparks, muzzle flashes) and alpha-blended (smoke, dust).
// Everything lives in flat typed arrays; dead particles are swap-removed.

import * as THREE from 'three';

const VERT = /* glsl */ `
  attribute float size;
  attribute vec4 color;
  varying vec4 vColor;
  uniform float uScale;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

const FRAG = /* glsl */ `
  varying vec4 vColor;
  uniform float uSoft;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = dot(p, p);
    if (d > 1.0) discard;
    float a = mix(1.0 - d, smoothstep(1.0, 0.0, d), uSoft);
    gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  }`;

export class Particles {
  constructor(scene, max, additive) {
    this.max = max;
    this.count = 0;
    const n = max;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.s0 = new Float32Array(n);
    this.s1 = new Float32Array(n);
    this.c0 = new Float32Array(n * 3);
    this.c1 = new Float32Array(n * 3);
    this.a0 = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.grav = new Float32Array(n);

    this.posAttr = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.posAttr);
    g.setAttribute('color', this.colAttr);
    g.setAttribute('size', this.sizeAttr);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 800 }, uSoft: { value: additive ? 0.3 : 1 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
    this.budget = 1;
  }

  /**
   * Spawn one particle. o = { x,y,z, vx,vy,vz, life, size, size1, color, color1, alpha, drag, gravity }
   * Colors are THREE.Color instances (linear).
   */
  spawn(x, y, z, vx, vy, vz, life, size, size1, c0, c1, alpha = 1, drag = 1, gravity = 0) {
    if (this.count >= this.max) return;
    const i = this.count++;
    const i3 = i * 3;
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z;
    this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.s0[i] = size; this.s1[i] = size1;
    this.c0[i3] = c0.r; this.c0[i3 + 1] = c0.g; this.c0[i3 + 2] = c0.b;
    this.c1[i3] = c1.r; this.c1[i3 + 1] = c1.g; this.c1[i3 + 2] = c1.b;
    this.a0[i] = alpha; this.drag[i] = drag; this.grav[i] = gravity;
  }

  kill(i) {
    const last = --this.count;
    if (i === last) return;
    const i3 = i * 3, l3 = last * 3;
    for (let k = 0; k < 3; k++) {
      this.p[i3 + k] = this.p[l3 + k]; this.v[i3 + k] = this.v[l3 + k];
      this.c0[i3 + k] = this.c0[l3 + k]; this.c1[i3 + k] = this.c1[l3 + k];
    }
    this.life[i] = this.life[last]; this.maxLife[i] = this.maxLife[last];
    this.s0[i] = this.s0[last]; this.s1[i] = this.s1[last];
    this.a0[i] = this.a0[last]; this.drag[i] = this.drag[last]; this.grav[i] = this.grav[last];
  }

  update(dt, pixelScale) {
    this.material.uniforms.uScale.value = pixelScale;
    const pos = this.posAttr.array, col = this.colAttr.array, siz = this.sizeAttr.array;
    for (let i = 0; i < this.count; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); i--; continue; }
      const i3 = i * 3;
      const dk = Math.exp(-this.drag[i] * dt);
      this.v[i3] *= dk; this.v[i3 + 1] = this.v[i3 + 1] * dk - this.grav[i] * dt; this.v[i3 + 2] *= dk;
      this.p[i3] += this.v[i3] * dt;
      this.p[i3 + 1] += this.v[i3 + 1] * dt;
      this.p[i3 + 2] += this.v[i3 + 2] * dt;
      if (this.p[i3 + 1] < 0.05 && this.v[i3 + 1] < 0) { this.p[i3 + 1] = 0.05; this.v[i3 + 1] *= -0.4; }
    }
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3, i4 = i * 4;
      const t = 1 - this.life[i] / this.maxLife[i];
      pos[i3] = this.p[i3]; pos[i3 + 1] = this.p[i3 + 1]; pos[i3 + 2] = this.p[i3 + 2];
      col[i4] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * t;
      col[i4 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * t;
      col[i4 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * t;
      // fade in quickly, out smoothly
      col[i4 + 3] = this.a0[i] * Math.min(1, t * 8) * (1 - t * t);
      siz[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.count);
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.posAttr.clearUpdateRanges(); this.posAttr.addUpdateRange(0, this.count * 3);
    this.colAttr.clearUpdateRanges(); this.colAttr.addUpdateRange(0, this.count * 4);
    this.sizeAttr.clearUpdateRanges(); this.sizeAttr.addUpdateRange(0, this.count);
  }
}
