// All in-flight projectiles. Bullets are instanced tracers (one draw call); everything else
// is a pooled mesh with a ribbon trail and particle puffs. Collision is swept in small steps.
//
// Kinds (spawned through spawn(kind, ...)):
//   bullet    autocannon tracer
//   shell     lobbed mortar (gravity, fire pool)
//   rocket    homing seeker
//   power     heavy unguided missile, big blast
//   ricochet  bouncing disc: reflects off walls, damage grows with every bounce
//   freeze    energy bolt: freezes the vehicle it hits
//   mine      dropped proximity mine (stationary)

import * as THREE from 'three';
import { GRAVITY } from '../config.js';
import { pointInCollider, circleVsCollider } from '../physics/collision.js';
import { FX_COLORS } from '../fx/Effects.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const _hit = { nx: 0, nz: 0, depth: 0 };

// HDR ribbon colors (they glow under bloom)
const TRAIL = {
  shell: new THREE.Color(2.2, 0.8, 0.2),
  rocket: new THREE.Color(0.35, 1.4, 2.0),
  power: new THREE.Color(2.4, 1.0, 0.45),
  ricochet: new THREE.Color(1.8, 0.6, 2.2),
  freeze: new THREE.Color(0.7, 1.7, 2.4),
};
const PUFF = {
  rocket: FX_COLORS.cyan, power: new THREE.Color(0xffb060), shell: FX_COLORS.ember,
  ricochet: new THREE.Color(0xd890ff), freeze: new THREE.Color(0xbfefff),
};

export class Projectiles {
  constructor(game) {
    this.game = game;
    this.items = [];
    const scene = game.scene;
    this.maxTracers = 240;
    const tracerGeo = new THREE.BoxGeometry(0.14, 0.14, 2.2);
    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false });
    this.tracers = new THREE.InstancedMesh(tracerGeo, tracerMat, this.maxTracers);
    this.tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracers.frustumCulled = false;
    this.tracers.count = 0;
    scene.add(this.tracers);
    this.tracerColor = new THREE.Color();
    this.tracers.setColorAt(0, this.tracerColor);

    // Mesh templates for pooled projectiles
    const std = (color, emissive, ei) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, flatShading: true });
    this.looks = {
      shell: [new THREE.IcosahedronGeometry(0.38, 0), std(0x1a1210, 0xff5a10, 2.4)],
      rocket: [new THREE.ConeGeometry(0.16, 0.9, 6).rotateX(Math.PI / 2), std(0xd8dde0, 0x45e0ff, 0.6)],
      power: [new THREE.ConeGeometry(0.26, 1.4, 6).rotateX(Math.PI / 2), std(0xf4f1ea, 0xff6a20, 0.8)],
      ricochet: [new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), std(0x2a1a33, 0xd070ff, 2.2)],
      freeze: [new THREE.OctahedronGeometry(0.42, 0), std(0xdff8ff, 0x7fdcff, 2.6)],
      mine: [new THREE.CylinderGeometry(0.55, 0.65, 0.3, 8), std(0x2a2e33, 0xff2a1a, 0.4)],
    };
    this.pools = Object.fromEntries(Object.keys(this.looks).map((k) => [k, []]));
  }

  takeMesh(kind) {
    let m = this.pools[kind].pop();
    if (!m) {
      const [geo, mat] = this.looks[kind];
      // Mines blink individually, so they get their own material instance
      m = new THREE.Mesh(geo, kind === 'mine' ? mat.clone() : mat);
      m.castShadow = true;
      this.game.scene.add(m);
    }
    m.visible = true;
    return m;
  }

  releaseMesh(kind, m) { m.visible = false; this.pools[kind].push(m); }

  bullet(owner, x, y, z, dx, dz, speed, damage, color = 0xffd27a) {
    this.items.push({ kind: 'bullet', owner, x, y, z, vx: dx * speed + owner.body.vx * 0.5, vy: 0, vz: dz * speed + owner.body.vz * 0.5, life: 0.9, damage, color: new THREE.Color(color) });
  }

  shell(owner, x, y, z, vx, vy, vz, def) { this.spawn('shell', owner, x, y, z, vx, vy, vz, def, { life: 4 }); }

  rocket(owner, x, y, z, h, target, def) {
    const s = def.speed;
    this.spawn('rocket', owner, x, y, z, Math.sin(h) * s, 0, Math.cos(h) * s, def, { h, target, life: def.life, arm: 0.12 });
  }

  /** Straight-flying projectile along heading h (power, ricochet, freeze). */
  launch(kind, owner, x, y, z, h, def) {
    const s = def.speed;
    const b = owner.body;
    this.spawn(kind, owner, x, y, z, Math.sin(h) * s + b.vx * 0.3, 0, Math.cos(h) * s + b.vz * 0.3, def, { h, life: def.life, arm: def.arm ?? 0.08, bounces: 0 });
  }

  mine(owner, x, z, def) {
    this.spawn('mine', owner, x, this.game.arena.heightAt(x, z) + 0.18, z, 0, 0, 0, def, { life: def.life, arm: def.arm, trail: null });
  }

  spawn(kind, owner, x, y, z, vx, vy, vz, def, extra = {}) {
    const width = { shell: 0.55, rocket: 0.32, power: 0.5, ricochet: 0.36, freeze: 0.45 }[kind];
    const trail = kind in TRAIL ? this.game.effects.vfx.trailStart(x, y, z, width, TRAIL[kind]) : null;
    this.items.push({ kind, owner, x, y, z, vx, vy, vz, def, mesh: this.takeMesh(kind), trail, h: Math.atan2(vx, vz), ...extra });
  }

  /** Returns the first vehicle overlapping the point (excluding owner). */
  hitVehicle(owner, x, y, z, pad = 0) {
    for (const v of this.game.vehicles) {
      if (v === owner || !v.alive) continue;
      const b = v.body;
      if (y < b.y - 0.3 || y > b.y + 2.4) continue;
      const fx = Math.sin(b.h), fz = Math.cos(b.h);
      for (const c of b.circles) {
        const cx = b.x + fx * c.off, cz = b.z + fz * c.off;
        const r = c.r + pad;
        if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return v;
      }
    }
    return null;
  }

  hitCollider(x, y, z) {
    const cols = this.game.arena.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.active && y < c.top && pointInCollider(x, z, c)) return c;
    }
    return null;
  }

  update(dt) {
    const game = this.game;
    const fx = game.effects;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const p = this.items[i];
      p.life -= dt;
      if (p.arm > 0) p.arm -= dt;
      let dead = p.life <= 0;

      if (p.kind === 'mine') dead = this.updateMine(p, dt) || dead;
      else {
        if (p.kind === 'rocket' && !dead) this.steerRocket(p, dt);
        if (p.kind === 'power' && !dead) this.accelerate(p, dt);
        if (p.kind === 'ricochet') p.y = this.game.arena.heightAt(p.x, p.z) + 1.0; // skims over the terrain
        if (p.kind === 'shell') p.vy -= GRAVITY * 0.85 * dt;
        dead = this.sweep(p, dt) || dead;
      }

      if (p.trail) fx.vfx.trailMove(p.trail, p.x, p.y, p.z);
      if (PUFF[p.kind]) fx.trailPuff(p.x, p.y, p.z, p.vx, p.vz, PUFF[p.kind], p.kind === 'power' ? 1.2 : p.kind === 'shell' ? 1.1 : 0.7, p.kind === 'freeze' ? 0 : 0.5);

      if (dead) {
        if (p.kind !== 'bullet' && p.life <= 0 && p.kind !== 'mine') this.fizzle(p);
        fx.vfx.trailEnd(p.trail);
        if (p.mesh) this.releaseMesh(p.kind, p.mesh);
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
      }
    }
    this.syncVisuals();
  }

  /** Swept movement in ~0.7 m steps. Returns true when the projectile is consumed. */
  sweep(p, dt) {
    const game = this.game, fx = game.effects;
    const dist = Math.hypot(p.vx, p.vy, p.vz) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.7));
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      p.x += p.vx * sdt; p.y += p.vy * sdt; p.z += p.vz * sdt;
      const ground = game.arena.heightAt(p.x, p.z);
      const v = this.hitVehicle(p.owner, p.x, p.y, p.z, p.kind === 'bullet' ? 0.1 : 0.3);
      const col = v ? null : this.hitCollider(p.x, p.y, p.z);
      const hitGround = p.y <= ground + 0.05;
      if (!v && !col && !hitGround) continue;
      if ((p.kind === 'rocket' || p.kind === 'power') && p.arm > 0 && !v) continue;

      // Ricochet: bounce off walls and ramps, keep flying
      if (p.kind === 'ricochet' && !v) {
        if (this.bounce(p, col, sdt)) continue;
        return true;
      }

      const sp = Math.hypot(p.vx, p.vz) || 1;
      const nx = -p.vx / sp, nz = -p.vz / sp;
      const d = p.def;
      switch (p.kind) {
        case 'bullet':
          if (v) {
            game.damage(v, p.damage, p.owner, 'bullet');
            v.body.applyImpulse(-nx * p.damage * 14, -nz * p.damage * 14);
            fx.bulletImpact(p.x, p.y, p.z, nx, nz, true);
            game.audio.play('hit', p, 0.6);
          } else {
            if (col) game.props.damageCollider(col, p.damage, p.owner);
            fx.bulletImpact(p.x, Math.max(p.y, ground + 0.1), p.z, nx, nz, false);
          }
          break;
        case 'freeze':
          if (v) {
            game.damage(v, d.damage * (p.owner?.damageMult || 1), p.owner, 'freeze');
            v.freeze(d.duration);
          }
          fx.iceBurst(p.x, p.y, p.z, v ? 1 : 0.6);
          game.audio.play('freeze', p, 1);
          break;
        case 'ricochet': {
          const dmg = (d.damage + d.perBounce * p.bounces) * (p.owner?.damageMult || 1);
          game.explode(p.x, p.y, p.z, { ...d.blast, damage: 0, owner: p.owner, kind: 'ricochet' });
          if (v) game.damage(v, dmg, p.owner, 'ricochet');
          break;
        }
        default: // shell, rocket, power
          game.explode(p.x, Math.max(p.y, ground), p.z, { ...d.blast, owner: p.owner, direct: v, kind: p.kind });
          if (p.kind === 'shell' && d.firePool) game.hazards.addFirePool(p.x, p.z, d.firePool, p.owner);
      }
      return true;
    }
    return false;
  }

  /** Reflect a ricochet disc off the collider (or ramp) it entered. */
  bounce(p, col, sdt) {
    const d = p.def;
    if (p.bounces >= d.maxBounces) return false;
    // Step back out, then find the surface normal
    p.x -= p.vx * sdt; p.z -= p.vz * sdt;
    let nx, nz;
    if (col && circleVsCollider(p.x + p.vx * sdt, p.z + p.vz * sdt, 0.3, col, _hit)) { nx = _hit.nx; nz = _hit.nz; }
    else { const sp = Math.hypot(p.vx, p.vz) || 1; nx = -p.vx / sp; nz = -p.vz / sp; } // ramp face: straight back
    const dot = p.vx * nx + p.vz * nz;
    p.vx -= 2 * dot * nx; p.vz -= 2 * dot * nz;
    p.bounces++;
    const k = 1.08; // each bounce adds a little speed
    p.vx *= k; p.vz *= k;
    p.h = Math.atan2(p.vx, p.vz);
    this.game.effects.sparks(p.x, p.y, p.z, nx, nz, 8, 10, PUFF.ricochet);
    this.game.audio.play('ricochet', p, 0.8);
    return true;
  }

  updateMine(p, dt) {
    const game = this.game;
    p.blink = (p.blink || 0) + dt * (p.arm > 0 ? 2 : 6);
    p.mesh.material.emissiveIntensity = p.arm > 0 ? 0.3 : (Math.sin(p.blink * Math.PI) > 0 ? 3 : 0.3);
    if (p.arm > 0) return false;
    for (const v of game.vehicles) {
      if (!v.alive || v === p.owner || (p.owner && v.team === p.owner.team)) continue;
      if (Math.hypot(v.body.x - p.x, v.body.z - p.z) < p.def.trigger && v.body.y - p.y < 2) {
        game.explode(p.x, p.y + 0.1, p.z, { ...p.def.blast, owner: p.owner, direct: v, kind: 'mine' });
        return true;
      }
    }
    return false;
  }

  /** Projectile ran out of life mid-air: small pop instead of vanishing. */
  fizzle(p) {
    if (p.kind === 'power' || p.kind === 'rocket') this.game.explode(p.x, p.y, p.z, { ...p.def.blast, damage: p.def.blast.damage * 0.5, owner: p.owner, kind: p.kind });
    else this.game.effects.sparks(p.x, p.y, p.z, 0, 0, 6, 6);
  }

  accelerate(p, dt) {
    const d = p.def;
    const s = Math.min(d.maxSpeed, Math.hypot(p.vx, p.vz) + d.accel * dt);
    p.vx = Math.sin(p.h) * s; p.vz = Math.cos(p.h) * s;
    p.vy = (this.game.arena.heightAt(p.x, p.z) + 1.1 - p.y) * 2; // hug the ground
  }

  steerRocket(p, dt) {
    const t = p.target;
    const d = p.def;
    if (t && t.alive) {
      const want = Math.atan2(t.body.x - p.x, t.body.z - p.z);
      let diff = want - p.h;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      p.h += Math.max(-d.turn * dt, Math.min(d.turn * dt, diff));
      p.vy = (t.body.y + 0.9 - p.y) * 3;
    } else {
      p.vy = (this.game.arena.heightAt(p.x, p.z) + 1.1 - p.y) * 2;
    }
    const s = Math.min(d.maxSpeed, Math.hypot(p.vx, p.vz) + d.accel * dt);
    p.vx = Math.sin(p.h) * s; p.vz = Math.cos(p.h) * s;
  }

  syncVisuals() {
    let n = 0;
    for (const p of this.items) {
      if (p.kind === 'bullet') {
        if (n >= this.maxTracers) continue;
        _p.set(p.x, p.y, p.z);
        _q.setFromEuler(_e.set(0, Math.atan2(p.vx, p.vz), 0));
        _s.set(1, 1, 1);
        _m.compose(_p, _q, _s);
        this.tracers.setMatrixAt(n, _m);
        this.tracers.setColorAt(n, p.color);
        n++;
      } else {
        p.mesh.position.set(p.x, p.y, p.z);
        if (p.kind === 'rocket' || p.kind === 'power') p.mesh.rotation.set(0, p.h, 0);
        else if (p.kind === 'ricochet') p.mesh.rotation.y += 0.5;
        else if (p.kind !== 'mine') { p.mesh.rotation.x += 0.3; p.mesh.rotation.y += 0.2; }
      }
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const p of this.items) { if (p.mesh) this.releaseMesh(p.kind, p.mesh); this.game.effects.vfx.trailEnd(p.trail); }
    this.items.length = 0;
    this.syncVisuals();
  }
}
