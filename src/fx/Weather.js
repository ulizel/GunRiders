// Ambient air: occasional low haze banks (big soft smoke) rolling across the floor
// around the camera, tinted per mood.

import * as THREE from 'three';

export class Weather {
  constructor(effects) {
    this.effects = effects;
    this.timer = 0;
    this.haze = null;
  }

  /** haze = { color, alpha, wind: [x, z] } or null */
  setMood(haze) {
    this.haze = haze || null;
    this.color = haze ? new THREE.Color(haze.color) : null;
  }

  update(dt, cx, cz, density) {
    if (dt <= 0 || !this.haze) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.35 / Math.max(0.3, density);
    const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 40;
    const [wx, wz] = this.haze.wind || [1.5, 0.5];
    this.effects.smoke.spawn(cx + Math.cos(a) * r, 1 + Math.random() * 2, cz + Math.sin(a) * r,
      wx * 1.5, 0.1, wz * 1.5, 7 + Math.random() * 4, 14, 26, this.color, this.color, this.haze.alpha, 0, 0);
  }
}
