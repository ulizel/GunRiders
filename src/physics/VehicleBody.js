// Arcade vehicle dynamics: a 2D rigid body on the XZ plane plus a simple vertical
// channel for ramps, jumps and explosions. Tuned for feel, not realism.
//
// Heading h: forward = (sin h, cos h). Positive yaw rate turns left (counter-clockwise from above).

import { GRAVITY } from '../config.js';
import { clamp, damp } from '../util/math.js';

export class VehicleBody {
  constructor(p) {
    this.p = p;
    this.mass = p.mass;
    this.inertia = (p.mass * (p.length * p.length + p.width * p.width)) / 12;
    // Two circles approximate the chassis for collisions; gives natural spin on off-center hits.
    const r = p.width * 0.52;
    this.circles = [
      { off: p.length / 2 - r, r },
      { off: -(p.length / 2 - r), r },
    ];
    this.boundRadius = p.length / 2;
    this.reset(0, 0, 0);
  }

  reset(x, z, h, y = 0) {
    this.x = x; this.z = z; this.y = y; this.h = h;
    this.vx = 0; this.vz = 0; this.vy = 0; this.w = 0;
    this.grounded = true;
    this.drifting = false;
    this.boosting = false;
    this.boostMeter = 1;
    this.slip = 0;
    this.vF = 0; this.vL = 0;
    this.stun = 0;          // seconds of reduced control after big hits
    this.airTime = 0;
    this.landImpact = 0;    // set on the frame we land (downward speed)
    this.driftTime = 0;
    this.pivoting = false;
    this.blocked = false;
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fx() { return Math.sin(this.h); }
  get fz() { return Math.cos(this.h); }

  /** Velocity of a point offset (rx, rz) from the center of mass. */
  pointVelX(rz) { return this.vx + this.w * rz; }
  pointVelZ(rx) { return this.vz - this.w * rx; }

  applyImpulse(jx, jz, rx = 0, rz = 0) {
    this.vx += jx / this.mass;
    this.vz += jz / this.mass;
    this.w += (rz * jx - rx * jz) / this.inertia;
  }

  /** Throw the vehicle upward (explosions, vents, big rams). */
  launch(vy) {
    if (vy <= 0) return;
    this.vy = Math.max(this.vy, vy);
    this.grounded = false;
  }

  step(dt, c, heightAt) {
    const p = this.p;
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const rx = fz, rz = -fx;
    let vF = this.vx * fx + this.vz * fz;
    let vL = this.vx * rx + this.vz * rz;
    const speed = Math.hypot(vF, vL);
    this.stun = Math.max(0, this.stun - dt);
    this.landImpact = 0;

    if (this.grounded) {
      this.airTime = 0;
      // --- Boost ---
      this.boosting = c.boost && this.boostMeter > 0.02 && c.throttle > -0.5;
      let top = p.topSpeed, acc = p.accel;
      if (this.boosting) {
        top = p.boostSpeed;
        acc += p.boostAccel;
        this.boostMeter = Math.max(0, this.boostMeter - dt / p.boostDuration);
      } else {
        this.boostMeter = Math.min(1, this.boostMeter + dt * p.boostRegen);
      }
      // Handbrake turns trade straight-line pull for rotation: less throttle while sliding or pivoting
      let thr = this.boosting ? 1 : c.throttle;
      if (c.handbrake && thr > 0) thr *= this.drifting ? p.driftThrottle : p.pivotThrottle;

      // --- Longitudinal ---
      if (thr > 0) {
        if (vF < -1) vF += p.brake * thr * dt;
        else if (vF < top) vF += acc * thr * Math.max(0.08, 1 - (vF / top) ** 2) * dt;
      } else if (thr < 0) {
        if (vF > 1) vF += p.brake * thr * dt;
        else if (vF > -p.reverseSpeed) vF += p.reverseAccel * thr * dt;
      } else {
        vF -= Math.sign(vF) * Math.min(Math.abs(vF), p.coastDecel * dt);
      }
      if (vF > top) vF = damp(vF, top, 1.2, dt); // bleed off excess after boost
      if (c.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), p.handbrakeDecel * dt);

      // --- Drift state ---
      if (c.handbrake && speed > p.driftMinSpeed && Math.abs(c.steer) > 0.15) this.drifting = true;
      const slip = Math.atan2(vL, Math.max(Math.abs(vF), 0.5));
      this.slip = slip;
      const wasDrifting = this.drifting;
      if (this.drifting && !c.handbrake && Math.abs(slip) < 0.12) this.drifting = false;
      if (speed < p.driftMinSpeed * 0.6) this.drifting = false;
      // Low-speed handbrake + steer: pivot nearly on the spot (combat about-face)
      const pivoting = c.handbrake && !this.drifting && Math.abs(c.steer) > 0.15 && (speed > 0.8 || c.throttle > 0);
      this.pivoting = pivoting;
      // Coming out of a committed slide gives a small kick of speed: drift -> exit -> attack
      if (wasDrifting && !this.drifting && this.driftTime > 0.35) vF += Math.sign(vF || 1) * p.driftExitKick * Math.min(1, this.driftTime / 1.2);

      // --- Lateral grip ---
      const grip = this.drifting ? (c.handbrake ? p.driftGrip : p.driftGrip * 1.8) : p.grip;
      const newL = vL * Math.exp(-grip * dt);
      if (this.drifting) vF += Math.sign(vF) * Math.abs(vL - newL) * p.driftSpeedKeep;
      vL = newL;

      // --- Steering ---
      const sp = Math.abs(vF);
      let steerFactor = clamp(sp / p.steerFullSpeed, 0, 1) * (1 - p.highSpeedSteerLoss * clamp(sp / p.topSpeed, 0, 1));
      if (pivoting) steerFactor = Math.max(steerFactor, 0.9) * p.pivotSteerMult;
      const dir = vF >= -0.5 ? 1 : -1;
      let targetW = -c.steer * p.steerRate * steerFactor * dir;
      if (this.drifting) {
        targetW *= p.driftSteerMult;
        // Hold the slide near a target angle: yaw that deepens the slip fades out past it,
        // counter-steer stays at full strength so the player can always catch the car.
        if (targetW * slip < 0) targetW *= 1 - clamp((Math.abs(slip) - p.driftMaxSlip * 0.6) / (p.driftMaxSlip * 0.4), 0, 0.92);
      }
      const sharp = this.drifting || pivoting ? p.driftResponseMult : 1; // snappier rotation when sliding
      const response = this.stun > 0 ? p.steerResponse * 0.15 : p.steerResponse * sharp;
      this.w = damp(this.w, targetW, response, dt);

      // Drifting with real slip angle feeds the boost meter: reward style.
      if (this.drifting && Math.abs(slip) > 0.22 && speed > p.driftMinSpeed) {
        this.driftTime += dt;
        this.boostMeter = Math.min(1, this.boostMeter + dt * p.driftBoostGain);
      } else if (!this.drifting) {
        this.driftTime = 0;
      }

      // Quadratic air drag keeps top speed honest
      vF -= vF * Math.abs(vF) * p.drag * dt;

      this.vx = fx * vF + rx * vL;
      this.vz = fz * vF + rz * vL;
    } else {
      // Airborne: keep momentum, slight air control and drag
      this.airTime += dt;
      this.boosting = false;
      this.w = damp(this.w, -c.steer * 1.2, 1.5, dt);
      this.vx *= Math.exp(-0.15 * dt);
      this.vz *= Math.exp(-0.15 * dt);
    }
    this.vF = vF; this.vL = vL;

    this.h += this.w * dt;

    // --- Integrate position & resolve vertical channel ---
    const px = this.x, pz = this.z;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    let gh = heightAt(this.x, this.z);
    this.blocked = false;
    if (gh > this.y + p.maxStep) {
      // Wall of a ramp/platform: treat like a solid edge.
      this.x = px; this.z = pz;
      this.vx *= -0.25; this.vz *= -0.25;
      gh = heightAt(this.x, this.z);
      this.blocked = true;
    }
    if (this.grounded) {
      if (gh < this.y - 0.35) {
        this.grounded = false; // leave a ramp lip with the vy we had while climbing
      } else {
        this.vy = (gh - this.y) / dt;
        if (this.vy < 0) this.vy = 0;
        this.y = gh;
      }
    }
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= gh) {
        this.landImpact = -this.vy;
        this.y = gh;
        this.vy = 0;
        this.grounded = true;
      }
    }
  }
}
