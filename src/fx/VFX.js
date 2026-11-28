// Particle VFX on three.quarks: named presets (sparks, fire, smoke, ...) rendered through one
// BatchedRenderer (one draw call per preset). Gameplay code never touches quarks directly;
// it calls emit(preset, position, velocity, life, size, color) through the Effects facade.
// Textures are generated on canvas, so there are no image files to download.

import * as THREE from 'three';
import { BatchedRenderer, ParticleSystem, RenderMode } from 'three.quarks';
import {
  ConstantValue, IntervalValue, ConstantColor, ColorOverLife, SizeOverLife, SpeedOverLife, RotationOverLife,
  FrameOverLife, ApplyForce, Gradient, PiecewiseBezier, Bezier, PointEmitter, Vector3 as QV3, Vector4 as QV4,
} from 'quarks.core';

const IDENTITY = new THREE.Matrix4();

// ---------- procedural textures ----------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function rngFrom(seed) { let a = seed; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; }

function softTexture() {
  const [c, x] = canvas(64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return tex(c);
}

function flashTexture() {
  const [c, x] = canvas(128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) { // star spikes
    x.save(); x.translate(64, 64); x.rotate((i / 6) * Math.PI);
    const s = x.createLinearGradient(-64, 0, 64, 0);
    s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(0.5, 'rgba(255,255,255,0.9)'); s.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = s; x.fillRect(-64, -2.5, 128, 5); x.restore();
  }
  return tex(c);
}

/** Puffy blob made of overlapping soft circles; `breakup` erodes it (for flipbook frames). */
function puff(x, cx, cy, r, rnd, breakup) {
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.55, rr = r * (0.3 + rnd() * 0.35);
    const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
    const g = x.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, `rgba(255,255,255,${0.55 * (1 - breakup * 0.6)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill();
  }
  if (breakup > 0) { // punch holes as the puff dissipates
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 10 * breakup; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * r * 0.8, rr = r * (0.1 + rnd() * 0.25) * breakup;
      x.fillStyle = 'rgba(0,0,0,0.8)'; x.beginPath(); x.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr, 0, Math.PI * 2); x.fill();
    }
    x.globalCompositeOperation = 'source-over';
  }
}

/** 4x4 flipbook of a flame puff: a hot soft core that loosens and thins over its frames. */
function fireTexture() {
  const [c, x] = canvas(256, 256);
  const rnd = rngFrom(17);
  for (let i = 0; i < 16; i++) {
    const t = i / 15, cx = (i % 4) * 64 + 32, cy = ((i / 4) | 0) * 64 + 32;
    const core = x.createRadialGradient(cx, cy, 0, cx, cy, 30);
    core.addColorStop(0, `rgba(255,255,255,${0.9 - t * 0.5})`); core.addColorStop(0.5, `rgba(255,255,255,${0.45 - t * 0.25})`); core.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = core; x.fillRect(cx - 32, cy - 32, 64, 64);
    for (let k = 0; k < 6; k++) { // soft lobes drifting outward as the flame breaks up
      const a = rnd() * Math.PI * 2, d = 6 + t * 12 + rnd() * 6, rr = 10 + rnd() * 8;
      const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
      const g = x.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, `rgba(255,255,255,${0.5 - t * 0.3})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }
  }
  return tex(c);
}

/** 2x2 smoke puff variants. */
function smokeTexture() {
  const [c, x] = canvas(256, 256);
  const rnd = rngFrom(5);
  for (let i = 0; i < 4; i++) puff(x, (i % 2) * 128 + 64, ((i / 2) | 0) * 128 + 64, 52, rnd, 0.15);
  return tex(c);
}

// ---------- small helpers ----------
const grad = (stops, alpha) => new Gradient(stops.map(([hex, t]) => { const c = new THREE.Color(hex); return [new QV3(c.r, c.g, c.b), t]; }), alpha);
const curve = (a, b, c, d) => new PiecewiseBezier([[new Bezier(a, b, c, d), 0]]);

/** Sparks and embers skip off the floor instead of sinking through it. */
class GroundBounce {
  constructor(floor = 0.05, damping = 0.4) { this.type = 'GroundBounce'; this.floor = floor; this.damping = damping; }
  initialize() {}
  update(p) {
    if (p.position.y < this.floor && p.velocity.y < 0) {
      p.position.y = this.floor; p.velocity.y *= -this.damping; p.velocity.x *= 0.6; p.velocity.z *= 0.6;
    }
  }
  frameUpdate() {}
  reset() {}
  clone() { return new GroundBounce(this.floor, this.damping); }
  toJSON() { return { type: this.type }; }
}

export class VFX {
  constructor(scene) {
    this.scene = scene;
    this.batch = new BatchedRenderer();
    scene.add(this.batch);
    this.systems = {};
    this.density = 1;
    const soft = softTexture(), flash = flashTexture(), fire = fireTexture(), smoke = smokeTexture();
    const add = (blending, map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending, side: THREE.DoubleSide });
    const ADD = THREE.AdditiveBlending, NORM = THREE.NormalBlending;
    const gravity = (g) => new ApplyForce(new QV3(0, -1, 0), new ConstantValue(g));

    // name: [max, material, renderMode, behaviors, extra]
    this.define('spark', 1200, add(ADD, soft), RenderMode.StretchedBillBoard, [
      new ColorOverLife(grad([[0xffffff, 0], [0xffd080, 0.3], [0xff5010, 1]], [[1, 0], [1, 0.6], [0, 1]])),
      new SizeOverLife(curve(1, 0.9, 0.6, 0.2)), gravity(22), new GroundBounce(),
    ], { speedFactor: 0.045, renderOrder: 4 });
    this.define('ember', 600, add(ADD, soft), RenderMode.BillBoard, [
      new ColorOverLife(grad([[0xffe0a0, 0], [0xff7020, 0.5], [0x801000, 1]], [[1, 0], [1, 0.7], [0, 1]])),
      new SizeOverLife(curve(1, 0.9, 0.7, 0.3)), gravity(10), new GroundBounce(0.05, 0.3),
    ], { renderOrder: 4 });
    this.define('fire', 900, add(ADD, fire), RenderMode.BillBoard, [
      new ColorOverLife(grad([[0xfff2c8, 0], [0xffa63a, 0.22], [0xff5a14, 0.5], [0x3a0c02, 1]], [[0, 0], [1, 0.06], [0.55, 0.45], [0, 0.85]])),
      new SizeOverLife(curve(0.55, 1.0, 1.15, 1.0)),
      new FrameOverLife(curve(0, 5, 10, 15)),
      new RotationOverLife(new IntervalValue(-1.5, 1.5)),
      new SpeedOverLife(curve(1, 0.5, 0.25, 0.1)),
      new ApplyForce(new QV3(0, 1, 0), new ConstantValue(4)),
    ], { uTileCount: 4, vTileCount: 4, renderOrder: 3 });
    this.define('flash', 80, add(ADD, flash), RenderMode.BillBoard, [
      new ColorOverLife(grad([[0xffffff, 0], [0xffc070, 1]], [[1, 0], [0, 1]])),
      new SizeOverLife(curve(0.6, 1.1, 1.2, 1.25)),
    ], { renderOrder: 5 });
    this.define('glow', 800, add(ADD, soft), RenderMode.BillBoard, [ // generic additive dot (trails, boost, pickups)
      new ColorOverLife(grad([[0xffffff, 0], [0xffffff, 1]], [[1, 0], [0.8, 0.4], [0, 1]])),
      new SizeOverLife(curve(1, 0.8, 0.5, 0.1)),
    ], { renderOrder: 4 });
    this.define('smoke', 1100, add(NORM, smoke), RenderMode.BillBoard, [
      new ColorOverLife(grad([[0xffffff, 0], [0xb0aaa4, 1]], [[0, 0], [1, 0.12], [0.75, 0.5], [0, 1]])),
      new SizeOverLife(curve(0.35, 0.75, 0.95, 1.0)),
      new RotationOverLife(new IntervalValue(-0.4, 0.4)),
      new SpeedOverLife(curve(1, 0.4, 0.2, 0.1)),
      new ApplyForce(new QV3(0, 1, 0), new ConstantValue(1.2)),
    ], { uTileCount: 2, vTileCount: 2, startTileIndex: new IntervalValue(0, 3.99), renderOrder: 2 });
    this.define('trail', 64, add(ADD, soft), RenderMode.Trail, [
      new ColorOverLife(grad([[0xffffff, 0], [0xffffff, 1]], [[1, 0], [1, 1]])),
    ], { rendererEmitterSettings: { startLength: new ConstantValue(18), followLocalOrigin: false }, renderOrder: 4 });
  }

  define(name, max, material, renderMode, behaviors, extra = {}) {
    const ps = new ParticleSystem({
      duration: 1, looping: true, worldSpace: true, autoDestroy: false,
      startLife: new ConstantValue(1), startSpeed: new ConstantValue(0), startSize: new ConstantValue(1),
      startColor: new ConstantColor(new QV4(1, 1, 1, 1)), startRotation: new IntervalValue(0, Math.PI * 2),
      emissionOverTime: new ConstantValue(0), shape: new PointEmitter(),
      material, renderMode, behaviors, ...extra,
    });
    this.scene.add(ps.emitter);
    this.batch.addSystem(ps);
    this.systems[name] = { ps, max };
  }

  /** Spawn one particle of a preset. Returns it (trails keep the handle). */
  emit(name, x, y, z, vx, vy, vz, life, size, r = 1, g = 1, b = 1, a = 1) {
    if (name === 'fire') { r *= 1.8; g *= 1.8; b *= 1.8; } // HDR so bloom picks flames up
    const s = this.systems[name];
    const ps = s.ps;
    if (ps.particleNum >= s.max * (name === 'trail' ? 1 : this.density)) return null;
    ps.spawn(1, ps.emissionState, IDENTITY);
    const p = ps.particles[ps.particleNum - 1];
    p.position.set(x, y, z);
    p.velocity.set(vx, vy, vz);
    p.life = life; p.age = 0;
    p.startSize.set(size, size, size); p.size.set(size, size, size);
    p.startColor.set(r, g, b, a); p.color.set(r, g, b, a);
    return p;
  }

  // ----- ribbon trails that follow a projectile -----
  trailStart(x, y, z, width, color) {
    const p = this.emit('trail', x, y, z, 0, 0, 0, 1e6, width, color.r, color.g, color.b, 1);
    return p;
  }
  trailMove(p, x, y, z) { if (p) p.position.set(x, y, z); }
  /** Stop following; the ribbon shrinks away over the next frames. */
  trailEnd(p) { if (p) p.life = p.age; }

  count() { let n = 0; for (const k in this.systems) n += this.systems[k].ps.particleNum; return n; }

  update(dt) { if (dt > 0) this.batch.update(dt); }
}
