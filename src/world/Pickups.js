// Floating pickups with respawn timers. Add a new pickup type by adding an entry to TYPES.

import * as THREE from 'three';
import { glow, mat } from '../vehicles/parts.js';
import { ARSENAL } from '../weapons/Arsenal.js';

// Weapon pickups are generated from the Arsenal table so names/colors stay in one place.
const weaponPickup = (id) => ({
  label: ARSENAL[id].label, color: ARSENAL[id].color, respawn: 12, weapon: id,
  can: (v) => v.arsenal.canTake(id),
  apply: (v) => { v.arsenal.give(id); v.loadout.onPickup(id); }, // auto-select what you just grabbed
});

export const PICKUP_TYPES = {
  repair: {
    label: 'REPAIR', color: 0x6dff8a, respawn: 14,
    can: (v) => v.health < v.maxHealth,
    apply: (v) => v.heal(v.maxHealth * 0.35),
  },
  cell: {
    label: 'VOLT CELL', color: 0xffd040, respawn: 10,
    can: (v) => v.body.boostMeter < 0.95 || v.energy.energy < v.energy.max * 0.95,
    apply: (v) => { v.body.boostMeter = 1; v.energy.energy = v.energy.max; },
  },
  seekers: weaponPickup('seekers'),
  power: weaponPickup('power'),
  ricochet: weaponPickup('ricochet'),
};

export class Pickups {
  constructor(game, list) {
    this.game = game;
    this.items = [];
    const frame = mat(0x2a2624, { roughness: 0.4, metalness: 0.8 });
    const ringGeo = new THREE.RingGeometry(1.3, 1.6, 6).rotateX(-Math.PI / 2);
    for (const d of list) {
      const t = PICKUP_TYPES[d.type];
      const g = new THREE.Group();
      g.position.set(d.x, game.arena.heightAt(d.x, d.z), d.z);
      const icon = this.icon(d.type, glow(t.color, 2.2), frame);
      icon.position.y = 1.3;
      g.add(icon);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: t.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.position.y = 0.06;
      g.add(ring);
      game.world.add(g);
      this.items.push({ ...d, t, group: g, icon, ring, active: true, timer: 0 });
    }
  }

  icon(type, m, frame) {
    const g = new THREE.Group();
    const b = (w, h, d, x = 0, y = 0, z = 0, mm = m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mm); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    if (type === 'repair') { b(0.9, 0.3, 0.3); b(0.3, 0.9, 0.3); }
    else if (type === 'seekers') { for (const x of [-0.35, 0, 0.35]) { b(0.18, 0.7, 0.18, x, 0, 0); const c = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 6), m); c.position.set(x, 0.49, 0); g.add(c); } }
    else if (type === 'power') { b(0.34, 1.0, 0.34); const c = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.42, 6), m); c.position.y = 0.7; g.add(c); b(0.7, 0.12, 0.12, 0, -0.42, 0, frame); }
    else if (type === 'ricochet') { const t = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.13, 6, 12), m); t.rotation.x = Math.PI / 2.6; g.add(t); }
    else { b(0.55, 0.8, 0.4); b(0.25, 0.15, 0.2, 0, 0.48, 0, frame); }
    const cage = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.25 }));
    g.add(cage);
    return g;
  }

  update(dt, time) {
    const game = this.game;
    for (const p of this.items) {
      if (!p.active) {
        p.timer -= dt;
        if (p.timer <= 0) { p.active = true; p.group.visible = true; p.group.scale.setScalar(0.01); p.grow = 0; }
        continue;
      }
      if (p.grow !== undefined && p.grow < 1) { p.grow = Math.min(1, p.grow + dt * 3); p.group.scale.setScalar(p.grow); }
      p.icon.rotation.y = time * 1.8;
      p.icon.position.y = 1.3 + Math.sin(time * 3 + p.x) * 0.18;
      p.ring.material.opacity = 0.35 + Math.sin(time * 4 + p.z) * 0.2;
      for (const v of game.vehicles) {
        if (!v.alive) continue;
        const b = v.body;
        if (b.y - p.group.position.y < 3 && Math.hypot(b.x - p.x, b.z - p.z) < 2.4 && p.t.can(v)) {
          p.t.apply(v);
          p.active = false;
          p.timer = p.t.respawn;
          p.group.visible = false;
          game.effects.pickupBurst(p.x, 1.2, p.z, p.t.color);
          game.audio.play('pickup', p, v.isLocal ? 1 : 0.4);
          game.events.emit('pickup', { vehicle: v, type: p.type, label: p.t.label });
          break;
        }
      }
    }
  }

  /** Nearest active pickup of a type or list of types (AI uses this). */
  nearest(type, x, z) {
    let best = null, bd = Infinity;
    const types = [].concat(type);
    for (const p of this.items) {
      if (!p.active || !types.includes(p.type)) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
}
