// A combat vehicle: physics body + procedural model + weapons + health.
// Driven by a controller (player input or AI) that fills a control intent each frame.

import * as THREE from 'three';
import { VehicleBody } from '../physics/VehicleBody.js';
import { WEAPONS } from '../weapons/index.js';
import { Arsenal } from '../weapons/Arsenal.js';
import { EnergyMoves } from '../weapons/EnergyMoves.js';
import { Loadout } from '../weapons/Loadout.js';
import { makeHeadlightCone } from '../fx/Lightmaps.js';
import { applyRim } from './rimLight.js';
import { clamp, damp, wrapAngle } from '../util/math.js';

const CHARRED = new THREE.MeshStandardMaterial({ color: 0x1b1715, roughness: 0.95, metalness: 0.1, flatShading: true });
const _v = { x: 0, y: 0, z: 0 };

// Control intent shared by every controller (local input, AI, future remote peers).
// fire = guns, use = selected item, prev/next = switch item, ultimate = vehicle ultimate.
// `select` lets AI (or a future remote peer) pick an item by id directly.
export const emptyControls = () => ({
  throttle: 0, steer: 0, handbrake: false, boost: false,
  fire: false, use: false, prev: false, next: false, ultimate: false, select: null, move: null,
});

let nextId = 1;

export class Vehicle {
  constructor(def, game, opts = {}) {
    this.id = opts.id ?? nextId++;  // stable id: future network messages refer to vehicles by this
    this.def = def;
    this.game = game;
    this.name = opts.name || def.name;
    this.team = opts.team ?? 0;
    this.isPlayer = !!opts.isPlayer; // a human rider (local or, later, remote)
    this.maxHealth = def.health * (opts.healthMult || 1);
    this.damageMult = opts.damageMult || 1;
    this.controller = opts.controller || null;
    this.controls = emptyControls();

    this.body = new VehicleBody({ ...def.physics, ...(opts.physics || {}) });
    this.body.owner = this;

    const model = def.build(opts.palette || {});
    this.model = model;
    this.root = model.root;
    game.scene.add(this.root);
    // Fake headlight beam on the ground (no real light: cheap, readable at night)
    this.headlights = makeHeadlightCone(def.physics.length / 2 - 0.1);
    this.root.add(this.headlights);
    // Remember original materials so wrecks can be charred and later restored
    this.meshes = [];
    this.root.traverse((o) => { if (o.isMesh) { applyRim(o.material); this.meshes.push({ mesh: o, material: o.material }); } });

    this.primary = new WEAPONS[def.weapons.primary](this);
    this.ultimate = new WEAPONS[def.weapons.ultimate](this);
    this.arsenal = new Arsenal(this);
    this.energy = new EnergyMoves(this);
    this.loadout = new Loadout(this);
    this.frozen = 0;   // seconds left frozen (no control)
    this.shield = 0;   // seconds left shielded (no damage)
    this.buildShieldBubble();

    this.health = this.maxHealth;
    this.alive = true;
    this.invuln = 0;
    this.hitFlash = 0;
    this.recoil = 0;
    this.jolt = 0; // body shake from hits (0..1), decays fast
    this.wreckTimer = 0;
    this.lastAttacker = null;
    this.lastAttackTime = 0;
    this.roll = 0; this.pitch = 0; this.bob = 0;
    this.wheelSpin = 0;
    this.skidPrev = model.wheels.map(() => null);
    this.wasBoosting = false;
    this.landed = 0;
    this.prev = { x: 0, y: 0, z: 0, h: 0 };
  }

  buildShieldBubble() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    mat.userData.glow = true;
    this.bubble = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 1), mat);
    this.bubble.scale.set(1, 0.6, 1.3);
    this.bubble.position.y = 0.9;
    this.bubble.visible = false;
    this.root.add(this.bubble);
    this.shieldHit = 0;
  }

  /** Frozen by an energy bolt: no steering, throttle or weapons for `seconds`. */
  freeze(seconds) {
    if (this.shield > 0 || !this.alive) return;
    this.frozen = Math.max(this.frozen, seconds);
  }

  /** True when this vehicle is controlled from this device (camera, HUD, full-volume audio). */
  get isLocal() { return !!this.controller?.isLocal; }

  localToWorld(lx, ly, lz) {
    const b = this.body, c = Math.cos(b.h), s = Math.sin(b.h);
    _v.x = b.x + lx * c + lz * s;
    _v.y = b.y + ly;
    _v.z = b.z - lx * s + lz * c;
    return _v;
  }

  spawn(x, z, h) {
    this.body.reset(x, z, h, this.game.arena.heightAt(x, z));
    this.health = this.maxHealth;
    this.alive = true;
    this.invuln = 2;
    this.frozen = 0; this.shield = 0;
    this.energy.energy = this.energy.max;
    for (const k in this.arsenal.ammo) this.arsenal.ammo[k] = 0;
    this.wreckTimer = 0;
    this.primary.heat = 0; this.primary.overheated = false;
    this.root.visible = true;
    this.root.position.y = 0;
    for (const m of this.meshes) m.mesh.material = m.material;
    this.skidPrev.fill(null);
    this.savePrev();
    this.syncModel(0);
  }

  applyDamage(amount, source) {
    if (!this.alive || this.invuln > 0) return 0;
    if (this.shield > 0) { this.shieldHit = 1; return 0; }
    this.health -= amount;
    // flash strength is set by Effects.hitReaction, scaled to the hit
    if (source && source !== this) { this.lastAttacker = source; this.lastAttackTime = this.game.time; }
    if (this.health <= 0) { this.health = 0; return -1; }
    return amount;
  }

  heal(amount) { this.health = Math.min(this.maxHealth, this.health + amount); }

  wreck() {
    this.alive = false;
    this.wreckTimer = 0;
    const b = this.body;
    b.launch(11);
    b.w += (Math.random() - 0.5) * 8;
    b.drifting = false;
    for (const m of this.meshes) if (!m.material.userData.glow) m.mesh.material = CHARRED;
    this.controls = emptyControls();
  }

  /** Store the previous tick's transform for render interpolation. */
  savePrev() {
    const b = this.body;
    this.prev.x = b.x; this.prev.y = b.y; this.prev.z = b.z; this.prev.h = b.h;
  }

  /** Physics integration for one fixed tick. */
  physicsStep(dt) {
    const c = this.alive && this.frozen <= 0 ? this.controls : emptyControls();
    if (!this.alive) c.handbrake = true;
    if (this.frozen > 0) { const k = Math.exp(-1.6 * dt); this.body.vx *= k; this.body.vz *= k; this.body.w *= k; } // iced: slide to a stop
    this.body.step(dt, c, this.game.arena.heightAt);
  }

  /** Simulation logic for one fixed tick: weapons and timers (host-authoritative). */
  tick(dt) {
    const game = this.game, b = this.body;
    this.invuln = Math.max(0, this.invuln - dt);
    this.frozen = Math.max(0, this.frozen - dt);
    this.shield = Math.max(0, this.shield - dt);
    if (this.alive) {
      const live = this.frozen > 0 ? emptyControls() : this.controls; // frozen: nothing works
      this.primary.update(dt, live.fire, game);
      this.ultimate.update(dt, live.ultimate, game);
      this.arsenal.update(dt);
      this.energy.update(dt);
      this.loadout.update(dt, live, game);
      if (b.boosting && !this.wasBoosting) game.audio.play('boost', b, this.isLocal ? 1 : 0.4);
      this.wasBoosting = b.boosting;
    } else {
      this.wreckTimer += dt;
    }
    if (b.landImpact > 6) this.landed = Math.max(this.landed, b.landImpact);
  }

  /** Per-frame cosmetics: smoke, flames, tire marks, model transform. */
  updateVisuals(dt, alpha) {
    const game = this.game, b = this.body, fx = game.effects;
    const k = dt * 60; // emission probabilities are tuned per 60Hz frame
    this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
    this.recoil = Math.max(0, this.recoil - dt * 10);
    if (this.alive) {
      const hp = this.health / this.maxHealth;
      const sm = this.def.mounts.smoke;
      if (hp < 0.5 && Math.random() < (0.6 - hp) * 0.8 * k) {
        const p = this.localToWorld(sm[0], sm[1], sm[2]);
        fx.smokePuff(p.x, p.y, p.z, hp < 0.3, 0.8);
      }
      if (hp < 0.25 && Math.random() < 0.5 * k) {
        const p = this.localToWorld(sm[0], sm[1], sm[2]);
        fx.fireLick(p.x, p.y, p.z, 0.8);
      }
      if (b.boosting) {
        for (const e of this.def.mounts.exhaust) {
          const p = this.localToWorld(e[0], e[1], e[2]);
          fx.boostFlame(p.x, p.y, p.z, b.fx, b.fz);
        }
      }
    } else {
      if (Math.random() < 0.7 * k) fx.fireLick(b.x, b.y + 1.2, b.z, 1.4);
      if (Math.random() < 0.5 * k) fx.smokePuff(b.x, b.y + 1.5, b.z, true, 1.5);
    }
    if (this.landed > 0) {
      fx.dust(b.x, b.y, b.z, 8, 1.2);
      if (this.landed > 10) fx.shake(this.isLocal ? 0.25 : 0.1, b.x, b.z);
      game.audio.play('land', b, Math.min(1, this.landed / 18));
      this.landed = 0;
    }
    this.updateTires(dt);
    this.syncModel(dt, alpha);
  }

  updateTires(dt) {
    const b = this.body, fx = this.game.effects;
    if (!b.grounded) { this.skidPrev.fill(null); return; }
    const slipping = b.drifting || Math.abs(b.vL) > 4 || (this.controls.throttle > 0.5 && b.vF < 6 && b.vF > -1 && this.alive);
    const intensity = clamp((Math.abs(b.vL) - 2) / 8, 0, 1) + (b.drifting ? 0.4 : 0);
    this.skidAmount = slipping ? clamp(intensity, 0.2, 1) : 0;
    const wheels = this.model.wheels;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const p = this.localToWorld(w.x, 0, w.z);
      const prev = this.skidPrev[i];
      if (slipping && (w.z < 0 || b.drifting)) {
        if (prev) fx.skids.add(prev.x, prev.y, prev.z, p.x, p.y, p.z, 0.42, 0.45 * this.skidAmount + 0.15);
        this.skidPrev[i] = { x: p.x, y: p.y, z: p.z };
        if (w.z < 0 && Math.random() < 0.35 * this.skidAmount * fx.density) fx.tireSmoke(p.x, p.y, p.z, b.vx, b.vz);
      } else {
        this.skidPrev[i] = null;
      }
    }
  }

  syncModel(dt, alpha = 1) {
    const b = this.body, m = this.model, pv = this.prev;
    const a = alpha;
    this.root.position.set(pv.x + (b.x - pv.x) * a, pv.y + (b.y - pv.y) * a, pv.z + (b.z - pv.z) * a);
    this.root.rotation.y = pv.h + wrapAngle(b.h - pv.h) * a;

    // Chassis lean from lateral motion/steering and pitch from throttle + ground slope
    const heightAt = this.game.arena.heightAt;
    let slope = 0, bank = 0;
    if (b.grounded) {
      const L = this.def.physics.length * 0.45;
      const hf = heightAt(b.x + b.fx * L, b.z + b.fz * L), hb = heightAt(b.x - b.fx * L, b.z - b.fz * L);
      slope = -Math.atan2(hf - hb, L * 2);
      // Side slope: sample left/right of the car so it leans with dunes and hills
      const Wd = this.def.physics.width * 0.5, rxv = Math.cos(b.h), rzv = -Math.sin(b.h);
      bank = Math.atan2(heightAt(b.x + rxv * Wd, b.z + rzv * Wd) - heightAt(b.x - rxv * Wd, b.z - rzv * Wd), Wd * 2);
    } else {
      slope = clamp(-b.vy * 0.025, -0.35, 0.35);
    }
    const lean = clamp(b.w * b.vF * 0.009, -0.16, 0.16) + bank;
    const squat = clamp((this.controls.throttle > 0 ? -0.04 : 0) + (this.controls.throttle < 0 && b.vF > 2 ? 0.05 : 0) + (b.boosting ? -0.05 : 0), -0.08, 0.08);
    const k = dt > 0 ? 1 : 0;
    this.roll = k ? damp(this.roll, lean, 8, dt) : lean;
    this.pitch = k ? damp(this.pitch, slope + squat, 10, dt) : slope;
    m.chassis.rotation.set(this.pitch, 0, this.roll);
    m.chassis.position.z = -this.recoil * 0.06;
    // Hit jolt: a quick, decaying shudder of the body (wheels stay planted)
    if (this.jolt > 0.01) {
      const j = this.jolt * this.jolt, t = this.game.time * 70;
      m.chassis.position.x = Math.sin(t) * 0.14 * j;
      m.chassis.position.y = Math.abs(Math.sin(t * 1.3)) * 0.1 * j;
      m.chassis.rotation.z += Math.sin(t * 0.9) * 0.08 * j;
      m.chassis.rotation.x += Math.cos(t * 1.1) * 0.05 * j;
      this.jolt *= Math.exp(-(dt || 0) * 9);
    } else { m.chassis.position.x = 0; m.chassis.position.y = 0; }
    if (!this.alive) m.chassis.rotation.z += this.wreckTimer * 0.3;

    // Wheels: spin by forward speed, front wheels steer
    this.wheelSpin += (b.vF * dt) / 0.5;
    const steerAngle = this.controls.steer * -0.45;
    for (const w of m.wheels) {
      w.mesh.rotation.x = this.wheelSpin * (0.5 / w.radius);
      if (w.steers) w.pivot.rotation.y = damp(w.pivot.rotation.y, steerAngle, 14, dt || 1);
    }

    // Lights and hit flash
    const braking = this.controls.throttle < 0 && b.vF > 1;
    m.tailMaterial.emissiveIntensity = braking ? 4 : 1.2;
    m.glowMaterial.emissiveIntensity = 2.2 + (b.boosting ? 2.5 : 0) + (this.ultimate.ready ? Math.sin(this.game.time * 6) * 0.8 + 0.8 : 0);
    for (const mat of m.bodyMaterials) {
      // hit flash (warm white) + frozen tint (icy blue)
      const ice = this.frozen > 0 ? 0.35 + Math.sin(this.game.time * 20) * 0.05 : 0;
      mat.emissive.setRGB(this.hitFlash * 0.9 + ice * 0.35, this.hitFlash * 0.75 + ice * 0.8, this.hitFlash * 0.6 + ice);
    }
    this.headlights.visible = this.alive && b.grounded && b.y < 0.1; // flat ground only: the beam is a ground decal
    // Shield bubble: pulses, flares when it absorbs a hit
    this.shieldHit = Math.max(0, this.shieldHit - dt * 4);
    this.bubble.visible = this.shield > 0;
    if (this.bubble.visible) this.bubble.material.opacity = 0.18 + Math.sin(this.game.time * 14) * 0.05 + this.shieldHit * 0.4 + (this.shield < 0.6 ? Math.sin(this.game.time * 40) * 0.1 : 0);
    if (this.frozen > 0 && dt > 0 && Math.random() < 0.4) this.game.effects.iceSparkle(this.body.x, this.body.y + 1.2, this.body.z);
    // Spawn protection blink
    this.root.visible = this.invuln > 0 ? Math.floor(this.invuln * 12) % 2 === 0 : true;
  }

  /**
   * Compact state for future host -> peer snapshots. Clients would apply these and
   * interpolate; only the host runs gameplay rules (damage, wrecks, pickups).
   */
  snapshot() {
    const b = this.body;
    return {
      id: this.id, x: b.x, y: b.y, z: b.z, h: b.h, vx: b.vx, vy: b.vy, vz: b.vz, w: b.w,
      hp: this.health, alive: this.alive, boost: b.boostMeter, drift: b.drifting, boosting: b.boosting,
      heat: this.primary.heat, ultimate: this.ultimate.charge, ammo: { ...this.arsenal.ammo }, item: this.loadout.selected,
      energy: this.energy.energy, frozen: this.frozen, shield: this.shield,
    };
  }

  dispose() {
    this.game.scene.remove(this.root);
  }
}

