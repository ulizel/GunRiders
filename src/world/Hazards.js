// Environmental hazards: cycling furnace vents and fire pools (from the Ember Mortar).

import * as THREE from 'three';
import { glow, mat } from '../vehicles/parts.js';

const IDLE = 0, WARN = 1, ERUPT = 2;

export class Hazards {
  constructor(game, defs) {
    this.game = game;
    this.vents = [];
    this.pools = [];
    const grate = mat(0x2a2624, { roughness: 0.5, metalness: 0.8 });
    for (const d of defs) {
      if (d.type !== 'vent') continue;
      const g = new THREE.Group();
      g.position.set(d.x, 0, d.z);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(d.r + 0.3, d.r + 0.45, 0.16, 16), grate);
      rim.position.y = 0.08;
      rim.receiveShadow = true;
      g.add(rim);
      const hot = glow(0xff5a14, 0.4);
      const core = new THREE.Mesh(new THREE.CircleGeometry(d.r, 16).rotateX(-Math.PI / 2), hot);
      core.position.y = 0.17;
      g.add(core);
      // grate bars
      for (let i = -2; i <= 2; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, d.r * 1.9 * Math.cos((i / 2.6) * 0.9)), grate);
        bar.position.set(i * d.r * 0.36, 0.2, 0);
        g.add(bar);
      }
      game.world.add(g);
      this.vents.push({ ...d, group: g, mat: hot, state: IDLE, t: 0, launched: new Set() });
    }
  }

  addFirePool(x, z, def, owner) {
    this.pools.push({ x, z, r: def.radius, life: def.duration, max: def.duration, dps: def.dps, owner });
    this.game.effects.scorch(x, 0, z, def.radius * 2);
  }

  update(dt, time) {
    const game = this.game, fx = game.effects;
    for (const v of this.vents) {
      // Phase within this vent's cycle
      const period = v.period;
      const p = (((time + v.offset) % period) + period) % period;
      const warnAt = period - 3.2, eruptAt = period - 1.7;
      const state = p < warnAt ? IDLE : p < eruptAt ? WARN : ERUPT;
      if (state !== v.state) {
        v.state = state;
        if (state === WARN) game.audio.play('warn', v, 0.8);
        if (state === ERUPT) { game.audio.play('vent', v, 1); v.launched.clear(); fx.ring(v.x, 0, v.z, v.r * 2.4, 0.4, 0xff7a20); }
      }
      if (state === IDLE) v.mat.emissiveIntensity = 0.35 + Math.sin(time * 2 + v.offset) * 0.1;
      else if (state === WARN) {
        const k = (p - warnAt) / (eruptAt - warnAt);
        v.mat.emissiveIntensity = 0.5 + k * 3 + Math.sin(time * 30) * 0.4 * k;
        if (Math.random() < 0.5 * k) fx.sparks(v.x + (Math.random() - 0.5) * v.r, 0.3, v.z + (Math.random() - 0.5) * v.r, 0, 0, 1, 5);
        if (Math.random() < 0.3) fx.smokePuff(v.x, 0.3, v.z, false, 1);
      } else {
        v.mat.emissiveIntensity = 5;
        // Fire column
        const n = fx.n(6, v.x, v.z);
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * v.r * 0.8;
          fx.add.spawn(v.x + Math.cos(a) * r, 0.3, v.z + Math.sin(a) * r, (Math.random() - 0.5) * 2, 12 + Math.random() * 10, (Math.random() - 0.5) * 2,
            0.5 + Math.random() * 0.4, 2.4, 0.8, FIRE0, FIRE1, 1, 1.2, 0);
        }
        if (Math.random() < 0.4) fx.smokePuff(v.x, 5 + Math.random() * 4, v.z, true, 2);
        for (const veh of game.vehicles) {
          const b = veh.body;
          if (Math.hypot(b.x - v.x, b.z - v.z) < v.r + 0.8 && b.y < 6) {
            if (veh.alive) game.damage(veh, 28 * dt, null, 'vent');
            if (!v.launched.has(veh)) {
              v.launched.add(veh);
              b.launch(13);
              b.w += (Math.random() - 0.5) * 4;
              if (veh.isLocal) fx.shake(0.4);
            }
          }
        }
      }
    }

    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.life -= dt;
      if (p.life <= 0) { this.pools.splice(i, 1); continue; }
      const k = Math.min(1, p.life / 1.2);
      const n = fx.n(3 * k + 0.5, p.x, p.z);
      for (let j = 0; j < n; j++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * p.r;
        fx.fireLick(p.x + Math.cos(a) * r, 0.15, p.z + Math.sin(a) * r, 1.1 * k + 0.3);
      }
      if (Math.random() < 0.2) fx.smokePuff(p.x, 1, p.z, true, 1.5);
      for (const veh of game.vehicles) {
        if (!veh.alive) continue;
        const b = veh.body;
        if (b.y < 1 && Math.hypot(b.x - p.x, b.z - p.z) < p.r + 1) {
          game.damage(veh, p.dps * dt * (veh === p.owner ? 0.35 : 1), p.owner, 'fire');
        }
      }
    }
  }

  clear() { this.pools.length = 0; }
}

const FIRE0 = new THREE.Color(0xffd27a);
const FIRE1 = new THREE.Color(0xc02a10);
