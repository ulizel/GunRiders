// Destructible props: crates (smash through), explosive drums, concrete barriers.
// Each prop owns a collider registered with the arena; destroying it deactivates the
// collider, throws debris and (for drums) triggers an explosion. Props rebuild later.

import * as THREE from 'three';
import { makeBox, makeCircle } from '../physics/collision.js';
import { mat, glow } from '../vehicles/parts.js';

const TYPES = {
  crate: {
    hp: 16, breakSpeed: 5, slow: 0.88, size: [1.7, 1.7, 1.7], respawn: 35,
    debris: [0x9c8466, 0x7d6a52, 0x4a525c], debrisCount: 7,
  },
  barrel: {
    hp: 8, breakSpeed: 9, slow: 0.92, radius: 0.65, height: 1.4, respawn: 30,
    debris: [0xd8321e, 0x2a2e33], debrisCount: 4,
    explode: { radius: 6, damage: 34, force: 15, lift: 9, scale: 1.2 },
  },
  wreck: { // dead parked cars: heavy cover that eventually gives
    hp: 70, breakSpeed: 30, slow: 0.6, size: [2.1, 1.3, 4.3], respawn: 60,
    debris: [0x8c9096, 0x6f7883, 0x2a2e33, 0x5e666e], debrisCount: 9,
    explode: { radius: 5, damage: 22, force: 12, lift: 7, scale: 1.0 },
  },
  barrier: {
    hp: 50, breakSpeed: 24, slow: 0.7, size: [3.4, 1.15, 0.95], respawn: 40,
    debris: [0xb9b8b1, 0x8e9094, 0xf2a11f], debrisCount: 8,
  },
};

export class Props {
  constructor(game, list) {
    this.game = game;
    this.items = [];
    this.buildAssets();
    for (const d of list) this.add(d);
  }

  buildAssets() {
    const crateMat = mat(0x9c8466, { roughness: 0.9, metalness: 0 });   // muted: crates are secondary
    const crateTrim = mat(0x4a525c, { roughness: 0.5, metalness: 0.5 });
    const drum = mat(0xd8321e, { roughness: 0.45, metalness: 0.25 });  // explosive = loud red
    const drumBand = mat(0xf2a11f, { roughness: 0.5 });
    const concrete = mat(0xb9b8b1, { roughness: 0.95, metalness: 0 });
    const stripe = mat(0xf2a11f, { roughness: 0.55 });
    const warn = glow(0xff3010, 1.5);
    // Dead cars are dusty and desaturated so they never read as live vehicles
    const wreckColors = [0x8c9096, 0x6f7883, 0x9c9a92, 0x5e666e, 0x7d857a, 0xa5a198].map((c) => mat(c, { roughness: 0.85, metalness: 0.1 }));
    const glassDark = mat(0x2e3640, { roughness: 0.5, metalness: 0.3 });
    const tire = mat(0x151414, { roughness: 1, metalness: 0 });
    this.assets = {
      wreck: () => {
        const g = new THREE.Group();
        const body = wreckColors[(Math.random() * wreckColors.length) | 0];
        add(g, new THREE.BoxGeometry(2.0, 0.6, 4.2), body, 0, 0.55, 0);
        const cab = new THREE.BoxGeometry(1.7, 0.5, 2.0);
        const p = cab.attributes.position;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.7);
        cab.computeVertexNormals();
        add(g, cab, glassDark, 0, 1.1, -0.2);
        add(g, new THREE.BoxGeometry(1.5, 0.06, 1.3), body, 0, 1.38, -0.25, false);
        for (const [x, z] of [[-0.95, 1.3], [0.95, 1.3], [-0.95, -1.3], [0.95, -1.3]]) add(g, new THREE.BoxGeometry(0.3, 0.6, 0.6), tire, x, 0.3, z, false);
        g.rotation.z = (Math.random() - 0.5) * 0.06;
        return g;
      },
      crate: () => {
        const g = new THREE.Group();
        const [w, h, d] = TYPES.crate.size;
        add(g, new THREE.BoxGeometry(w, h, d), crateMat, 0, h / 2, 0);
        for (const y of [0.12, h - 0.12]) add(g, new THREE.BoxGeometry(w + 0.06, 0.18, d + 0.06), crateTrim, 0, y, 0);
        add(g, new THREE.BoxGeometry(0.16, h * 0.9, d + 0.07), crateTrim, 0, h / 2, 0);
        return g;
      },
      barrel: () => {
        const g = new THREE.Group();
        const { radius: r, height: h } = TYPES.barrel;
        add(g, new THREE.CylinderGeometry(r, r, h, 10), drum, 0, h / 2, 0);
        for (const y of [0.3, h - 0.3]) add(g, new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.12, 10), drumBand, 0, y, 0);
        add(g, new THREE.CylinderGeometry(r * 0.35, r * 0.35, 0.05, 8), warn, 0, h + 0.02, 0, false);
        return g;
      },
      barrier: () => {
        const g = new THREE.Group();
        const [w, h, d] = TYPES.barrier.size;
        const geo = new THREE.BoxGeometry(w, h, d);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.45);
        geo.computeVertexNormals();
        add(g, geo, concrete, 0, h / 2, 0);
        add(g, new THREE.BoxGeometry(w * 0.98, 0.18, d * 0.6), stripe, 0, h * 0.62, 0, false);
        return g;
      },
    };
  }

  add(d) {
    const t = TYPES[d.type];
    const mesh = this.assets[d.type]();
    const gy = this.game.arena.heightAt(d.x, d.z);
    mesh.position.set(d.x, gy, d.z);
    mesh.rotation.y = d.rot || 0;
    this.game.world.add(mesh);
    const top = gy + (t.size ? t.size[1] : t.height); // collider tops are absolute heights
    const col = t.size
      ? makeBox(d.x, d.z, t.size[0] / 2, t.size[2] / 2, d.rot || 0, top)
      : makeCircle(d.x, d.z, t.radius, top);
    const prop = { def: d, type: t, kind: d.type, mesh, col, hp: t.hp, alive: true, timer: 0 };
    col.owner = prop;
    this.game.arena.colliders.push(col);
    this.items.push(prop);
  }

  /** Vehicle rammed a prop collider. Returns 'pass' if it smashed through. */
  onRam(col, impact, vehicle) {
    const prop = col.owner;
    if (!prop || !prop.alive) return null;
    if (impact >= prop.type.breakSpeed) {
      this.destroy(prop, vehicle, impact);
      const b = vehicle.body;
      b.vx *= prop.type.slow; b.vz *= prop.type.slow;
      return 'pass';
    }
    return null;
  }

  damageCollider(col, amount, source) {
    const prop = col.owner;
    if (!prop || !prop.alive) return;
    prop.hp -= amount;
    if (prop.hp <= 0) this.destroy(prop, source);
  }

  /** Explosion damage in radius (called by game.explode). */
  blast(x, z, radius, damage, source) {
    for (const p of this.items) {
      if (!p.alive) continue;
      const d = Math.hypot(p.col.x - x, p.col.z - z);
      if (d < radius + 1) {
        p.hp -= damage * (1 - Math.min(1, d / (radius + 1)));
        // Delay chained drum explosions slightly for a satisfying cascade
        if (p.hp <= 0) { p.pending = 0.12 + Math.random() * 0.1; p.pendingSource = source; }
      }
    }
  }

  destroy(prop, source, impact = 0) {
    if (!prop.alive) return;
    const game = this.game, t = prop.type;
    prop.alive = false;
    prop.pending = 0;
    prop.timer = t.respawn;
    prop.col.active = false;
    prop.mesh.visible = false;
    const { x, z } = prop.col;
    game.effects.debris.burst(x, 0.8, z, game.effects.n(t.debrisCount), 6 + impact * 0.25, 0.55, t.debris);
    game.effects.dust(x, 0, z, 5, 1.2);
    game.audio.play('break', { x, z }, 0.8);
    if (t.explode) game.explode(x, 0.6, z, { ...t.explode, owner: source || null, kind: 'barrel' });
    game.events.emit('prop:destroyed', { prop, source });
  }

  update(dt) {
    for (const p of this.items) {
      if (p.alive) {
        if (p.pending > 0) { p.pending -= dt; if (p.pending <= 0) this.destroy(p, p.pendingSource); }
        continue;
      }
      p.timer -= dt;
      if (p.timer <= 0) {
        // Only rebuild when nobody is parked on the spot
        const blocked = this.game.vehicles.some((v) => Math.hypot(v.body.x - p.col.x, v.body.z - p.col.z) < 4);
        if (blocked) { p.timer = 2; continue; }
        p.alive = true;
        p.hp = p.type.hp;
        p.col.active = true;
        p.mesh.visible = true;
        p.mesh.scale.setScalar(0.01);
        p.grow = 0;
      }
    }
    for (const p of this.items) {
      if (p.alive && p.grow !== undefined && p.grow < 1) {
        p.grow = Math.min(1, p.grow + dt * 3);
        const e = 1 - (1 - p.grow) ** 3;
        p.mesh.scale.setScalar(e);
      }
    }
  }
}

function add(g, geo, m, x, y, z, shadow = true) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = shadow;
  o.receiveShadow = true;
  g.add(o);
  return o;
}
