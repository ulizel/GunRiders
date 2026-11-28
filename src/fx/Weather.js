// Ambient air: drifting dust motes or falling ash, wrapped in a box that follows the
// camera so the count stays fixed. Plus occasional low haze banks (big soft smoke).

import * as THREE from 'three';

const VERT = /* glsl */ `
  uniform float uScale; uniform float uSize;
  attribute float seed;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * (0.6 + seed) * uScale / -mv.z;
    vA = 0.45 + seed * 0.55;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uAlpha; varying float vA;
  void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float d = dot(p, p); if (d > 1.0) discard; gl_FragColor = vec4(uColor, (1.0 - d) * uAlpha * vA); }`;

const BOX = { x: 120, y: 22, z: 100 }; // stays well below the camera so flakes never balloon

export class Weather {
  constructor(scene, effects, max = 900) {
    this.effects = effects;
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    const seed = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * BOX.x;
      this.pos[i * 3 + 1] = Math.random() * BOX.y;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * BOX.z;
      seed[i] = Math.random();
    }
    this.seed = seed;
    const g = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr);
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 800 }, uSize: { value: 0.3 }, uColor: { value: new THREE.Color() }, uAlpha: { value: 0.8 } },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.hazeTimer = 0;
    this.time = 0;
    this.setMood({ type: 'none' });
  }

  /** w = { type: 'dust' | 'ash' | 'none', color, count, size, alpha, fall, wind:[x,z] }, haze = { color, alpha } */
  setMood(w, haze) {
    this.w = { count: 0, size: 0.3, alpha: 0.8, fall: 0, wind: [0, 0], ...w };
    this.haze = haze || null;
    this.points.visible = this.w.type !== 'none';
    this.mat.uniforms.uColor.value.set(this.w.color ?? 0xffffff);
    this.mat.uniforms.uSize.value = this.w.size;
    this.mat.uniforms.uAlpha.value = this.w.alpha;
    this.hazeColor = haze ? new THREE.Color(haze.color) : null;
    for (let i = 0; i < this.max; i++) {
      const s = this.seed[i];
      this.vel[i * 3] = this.w.wind[0] * (0.6 + s * 0.8);
      this.vel[i * 3 + 1] = -this.w.fall * (0.6 + s * 0.8);
      this.vel[i * 3 + 2] = this.w.wind[1] * (0.6 + s * 0.8);
    }
  }

  update(dt, cx, cz, pixelScale, density) {
    if (dt <= 0) return;
    this.time += dt;
    const n = Math.min(this.max, Math.round(this.w.count * density));
    this.points.geometry.setDrawRange(0, n);
    this.mat.uniforms.uScale.value = pixelScale;
    const p = this.pos, v = this.vel, t = this.time;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const wob = Math.sin(t * (0.7 + this.seed[i]) + i) * 0.6;
      p[k] += (v[k] + wob) * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += (v[k + 2] + wob * 0.5) * dt;
      // wrap around the camera focus
      let dx = p[k] - cx, dz = p[k + 2] - cz;
      if (dx > BOX.x / 2) p[k] -= BOX.x; else if (dx < -BOX.x / 2) p[k] += BOX.x;
      if (dz > BOX.z / 2) p[k + 2] -= BOX.z; else if (dz < -BOX.z / 2) p[k + 2] += BOX.z;
      if (p[k + 1] < 0) p[k + 1] += BOX.y; else if (p[k + 1] > BOX.y) p[k + 1] -= BOX.y;
    }
    this.attr.needsUpdate = true;
    this.attr.clearUpdateRanges(); this.attr.addUpdateRange(0, n * 3);

    // Low haze banks rolling across the floor
    if (this.haze) {
      this.hazeTimer -= dt;
      if (this.hazeTimer <= 0) {
        this.hazeTimer = 0.35 / Math.max(0.3, density);
        const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 40;
        const c = this.hazeColor, wind = this.w.wind;
        this.effects.smoke.spawn(cx + Math.cos(a) * r, 1 + Math.random() * 2, cz + Math.sin(a) * r,
          wind[0] * 1.5, 0.1, wind[1] * 1.5, 7 + Math.random() * 4, 14, 26, c, c, this.haze.alpha, 0, 0);
      }
    }
  }
}
