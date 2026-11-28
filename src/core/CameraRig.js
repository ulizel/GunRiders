// Angled top-down chase camera with velocity look-ahead, speed zoom and trauma-based shake.
// Yaw is fixed (screen-up = world -Z) so screen directions map cleanly to touch steering.

import * as THREE from 'three';
import { clamp, damp } from '../util/math.js';

export class CameraRig {
  constructor(camera, settings) {
    this.camera = camera;
    this.settings = settings;
    this.focus = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.trauma = 0;
    this.zoom = 1;
    this.fovKick = 0;
    this.baseFov = camera.fov;
    this.time = 0;
    // High, steep view (~72°): small cars, lots of arena on screen, tall buildings lean in
    this.height = 46;
    this.back = 15;
    this.orbit = 0;
    this.bounds = 1e4; // arena half-size, set by the game
  }

  addTrauma(t) { this.trauma = Math.min(1, this.trauma + t); }

  snap(x, z) {
    this.focus.set(x, 0, z);
    this.look.copy(this.focus);
  }

  /** Follow a vehicle body during play. */
  update(dt, body, boosting) {
    this.time += dt;
    const speed = body.speed;
    const ahead = 0.42; // seconds of look-ahead
    const tx = body.x + clamp(body.vx * ahead, -9, 9);
    const tz = body.z + clamp(body.vz * ahead, -7, 7);
    // Keep the view mostly inside the arena instead of staring at the void past the walls
    const lim = this.bounds - 12;
    this.focus.x = damp(this.focus.x, clamp(tx, -lim, lim), 4.5, dt);
    this.focus.z = damp(this.focus.z, clamp(tz, -lim, lim - 4), 4.5, dt);
    this.focus.y = damp(this.focus.y, body.y * 0.5, 3, dt);

    // Narrow screens (portrait phones) need more distance to see sideways.
    const aspect = this.camera.aspect;
    const fit = aspect < 1 ? clamp(1.1 / aspect, 1, 1.7) : 1;
    const targetZoom = (1 + clamp(speed / 40, 0, 1) * 0.12) * fit;
    this.zoom = damp(this.zoom, targetZoom, 2, dt);
    this.fovKick = damp(this.fovKick, boosting ? 7 : 0, 4, dt);
    this.apply(dt);
  }

  /** Slow cinematic orbit used on the title screen. */
  updateOrbit(dt, cx, cz) {
    this.time += dt;
    this.orbit += dt * 0.06;
    const r = 52;
    this.camera.position.set(cx + Math.sin(this.orbit) * r, 44, cz + Math.cos(this.orbit) * r);
    this.camera.lookAt(cx, 0, cz);
    this.camera.fov = this.baseFov + 8;
    this.camera.updateProjectionMatrix();
  }

  apply(dt) {
    const cam = this.camera;
    const h = this.height * this.zoom, b = this.back * this.zoom;
    cam.position.set(this.focus.x, this.focus.y + h, this.focus.z + b);
    this.look.copy(this.focus);

    // Shake: squared trauma gives small hits subtle motion, big hits a real jolt.
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (this.settings.shake && this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = this.time * 38;
      const ox = (Math.sin(t * 1.13) + Math.sin(t * 2.71) * 0.5) * s * 1.4;
      const oz = (Math.sin(t * 1.47 + 2) + Math.sin(t * 3.1) * 0.5) * s * 1.4;
      cam.position.x += ox; cam.position.z += oz;
      this.look.x += ox * 0.6; this.look.z += oz * 0.6;
    }
    cam.lookAt(this.look);
    const fov = this.baseFov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
