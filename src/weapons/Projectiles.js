// All in-flight projectiles. Bullets are instanced tracers (one draw call); shells and
// rockets are pooled meshes with particle trails. Collision is swept in small steps.

import * as THREE from 'three';
import { GRAVITY } from '../config.js';
import { pointInCollider } from '../physics/collision.js';
import { FX_COLORS } from '../fx/Effects.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const ROCKET_TRAIL = new THREE.Color(0.35, 1.4, 2.0);  // HDR: ribbons glow under bloom
const SHELL_TRAIL = new THREE.Color(2.2, 0.8, 0.2);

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

    // Pools for heavier projectiles
    this.pools = { shell: [], rocket: [] };
    this.shellGeo = new THREE.IcosahedronGeometry(0.38, 0);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0x1a1210, emissive: 0xff5a10, emissiveIntensity: 2.4, flatShading: true });
    this.rocketGeo = new THREE.ConeGeometry(0.16, 0.9, 6).rotateX(Math.PI / 2);
    this.rocketMat = new THREE.MeshStandardMaterial({ color: 0xd8dde0, emissive: 0x45e0ff, emissiveIntensity: 0.6, flatShading: true });
  }

  takeMesh(kind) {
    const pool = this.pools[kind];
    let m = pool.pop();
    if (!m) {
      m = new THREE.Mesh(kind === 'shell' ? this.shellGeo : this.rocketGeo, kind === 'shell' ? this.shellMat : this.rocketMat);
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

  shell(owner, x, y, z, vx, vy, vz, def) {
    this.items.push({ kind: 'shell', owner, x, y, z, vx, vy, vz, life: 4, def, mesh: this.takeMesh('shell'),
      trail: this.game.effects.vfx.trailStart(x, y, z, 0.55, SHELL_TRAIL) });
  }

  rocket(owner, x, y, z, h, target, def) {
    const s = def.speed;
    this.items.push({ kind: 'rocket', owner, x, y, z, h, vx: Math.sin(h) * s, vy: 0, vz: Math.cos(h) * s, life: def.life, def, target, mesh: this.takeMesh('rocket'), arm: 0.12,
      trail: this.game.effects.vfx.trailStart(x, y, z, 0.32, ROCKET_TRAIL) });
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
      let dead = p.life <= 0;

      if (p.kind === 'rocket' && !dead) this.steerRocket(p, dt);
      if (p.kind === 'shell') p.vy -= GRAVITY * 0.85 * dt;

      // Swept movement in ~0.7m steps
      const dist = Math.hypot(p.vx, p.vy, p.vz) * dt;
      const steps = Math.max(1, Math.ceil(dist / 0.7));
      const sdt = dt / steps;
      for (let s = 0; s < steps && !dead; s++) {
        p.x += p.vx * sdt; p.y += p.vy * sdt; p.z += p.vz * sdt;
        const ground = game.arena.heightAt(p.x, p.z);
        const v = this.hitVehicle(p.owner, p.x, p.y, p.z, p.kind === 'bullet' ? 0.1 : 0.3);
        const col = v ? null : this.hitCollider(p.x, p.y, p.z);
        const hitGround = p.y <= ground + 0.05;
        if (!v && !col && !hitGround) continue;
        if (p.kind === 'rocket' && p.arm > 0 && !v) continue;
        dead = true;

        const sp = Math.hypot(p.vx, p.vz) || 1;
        const nx = -p.vx / sp, nz = -p.vz / sp;
        if (p.kind === 'bullet') {
          if (v) {
            game.damage(v, p.damage, p.owner, 'bullet', p.x, p.z);
            v.body.applyImpulse(-nx * p.damage * 14, -nz * p.damage * 14);
            fx.bulletImpact(p.x, p.y, p.z, nx, nz, true);
            game.audio.play('hit', p, 0.6);
          } else {
            if (col) game.props.damageCollider(col, p.damage, p.owner);
            fx.bulletImpact(p.x, Math.max(p.y, ground + 0.1), p.z, nx, nz, false);
          }
        } else {
          const d = p.def;
          game.explode(p.x, Math.max(p.y, ground), p.z, { ...d.blast, owner: p.owner, direct: v, kind: p.kind });
          if (p.kind === 'shell' && d.firePool) game.hazards.addFirePool(p.x, p.z, d.firePool, p.owner);
        }
      }

      if (p.kind === 'rocket') {
        if (p.arm > 0) p.arm -= dt;
        fx.vfx.trailMove(p.trail, p.x, p.y, p.z);
        fx.trailPuff(p.x, p.y, p.z, p.vx, p.vz, FX_COLORS.cyan, 0.7, 0.6);
      } else if (p.kind === 'shell') {
        fx.vfx.trailMove(p.trail, p.x, p.y, p.z);
        fx.trailPuff(p.x, p.y, p.z, p.vx, p.vz, FX_COLORS.ember, 1.1, 0.5);
      }

      if (dead) {
        fx.vfx.trailEnd(p.trail);
        if (p.mesh) this.releaseMesh(p.kind, p.mesh);
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
      }
    }
    this.syncVisuals();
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
      p.vy = (1.1 - p.y) * 2;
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
        if (p.kind === 'rocket') p.mesh.rotation.set(0, p.h, 0);
        else p.mesh.rotation.x += 0.3;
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
