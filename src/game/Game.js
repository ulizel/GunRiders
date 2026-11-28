// Top-level orchestrator: owns systems, runs a fixed-tick simulation and a per-frame
// presentation pass.
//
// Multiplayer-ready layout (networking not implemented yet):
//   * tick() is the authoritative simulation. On a future WebRTC host it runs as-is;
//     remote riders are just players whose controller is fed by received input packets.
//   * Gameplay outcomes (damage, wrecks, pickups, scoring) only happen inside tick()
//     through damage()/explode()/wreck() and are announced on the event bus, which is
//     what a host would forward to peers. Clients would apply Vehicle.snapshot() data
//     instead of simulating, and keep the presentation pass unchanged.

import * as THREE from 'three';
import { Events } from '../core/events.js';
import { Renderer } from '../core/Renderer.js';
import { CameraRig } from '../core/CameraRig.js';
import { Input } from '../core/Input.js';
import { Audio } from '../core/Audio.js';
import { Effects } from '../fx/Effects.js';
import { Weather } from '../fx/Weather.js';
import { HEADLIGHT_MATERIAL } from '../fx/Lightmaps.js';
import { setRim } from '../entities/rimLight.js';
import { Arena } from '../world/Arena.js';
import { Props } from '../world/Props.js';
import { Hazards } from '../world/Hazards.js';
import { Pickups } from '../world/Pickups.js';
import { Projectiles } from '../weapons/Projectiles.js';
import { resolveStatic, resolvePair } from '../physics/contacts.js';
import { emptyControls } from '../entities/Vehicle.js';
import { LocalController } from '../controllers/LocalController.js';
import { BotController } from '../controllers/BotController.js';
import { Match } from './Match.js';
import { HUD } from '../ui/HUD.js';
import { Menu } from '../ui/Menu.js';
import { ARENAS } from '../arenas/index.js';
import { loadSettings, saveSettings } from '../config.js';

export const TICK = 1 / 60;
/** Online-play revision of this file; must equal NET_PROTOCOL in src/net/config.js (stale-cache check). */
export const NET_PROTOCOL = 3;
const PHYSICS_SUBSTEPS = 2;

export class Game {
  constructor(canvas, uiRoot) {
    this.settings = loadSettings();
    this.events = new Events();
    this.gfx = new Renderer(canvas, this.settings);
    this.gfx.game = this; // Ultra (when selected) reads vehicles/effects for visuals only
    this.scene = this.gfx.scene;
    this.cameraRig = new CameraRig(this.gfx.camera, this.settings);
    this.audio = new Audio(this.settings);
    this.input = new Input(canvas.parentElement, this.events);
    this.effects = new Effects(this.scene, this.gfx, this.cameraRig, this.audio);
    this.effects.game = this; // hit reactions may add a tiny hitstop
    this.weather = new Weather(this.effects);

    this.time = 0;
    this.acc = 0;
    this.hitstop = 0;
    this.state = 'menu'; // menu | countdown | playing | paused
    this.vehicles = [];
    this.frozen = false;

    this.loadArena(ARENAS[this.settings.arena] ? this.settings.arena : 'provingPit');
    this.projectiles = new Projectiles(this);
    this.match = new Match(this);

    this.hud = new HUD(uiRoot, this);
    this.gfx.onNotice = (msg) => this.hud.toast(msg);
    this.menu = new Menu(uiRoot, this);
    this.bindEvents();
    this.startAttract();

    this.last = performance.now();
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }

  /** Build an arena. Everything arena-specific lives under this.world so it can be swapped. */
  loadArena(id) {
    if (this.world) this.unloadArena();
    const def = ARENAS[id];
    this.arenaId = id;
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.arena = new Arena(def, this.world, this.gfx.preset);
    this.cameraRig.bounds = this.arena.half;
    this.effects.debris.heightAt = this.arena.heightAt; // debris lands on terrain
    if (!this.gfx.sun) this.gfx.setupLights();
    this.props = new Props(this, def.props);
    this.hazards = new Hazards(this, def.hazards);
    this.pickups = new Pickups(this, def.pickups);
    this.effects.density = this.gfx.preset.particles;
    this.setMood(def.moods[this.settings.mood] ? this.settings.mood : def.defaultMood);
  }

  unloadArena() {
    this.match?.clear();
    this.projectiles?.clear();
    this.hazards?.clear();
    this.scene.remove(this.world);
    this.world.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.world = null;
  }

  /** Swap arenas from the title screen (keeps the demo brawl running). */
  switchArena(id) {
    if (id === this.arenaId) return;
    this.loadArena(id);
    this.settings.arena = id;
    saveSettings(this.settings);
    this.startAttract();
  }

  /** Switch the arena's lighting preset (also used live from the title screen). */
  setMood(id) {
    const m = this.arena.def.moods[id];
    this.moodId = id;
    this.gfx.applyMood(m);
    this.arena.applyMood(m);
    HEADLIGHT_MATERIAL.opacity = m.headlights;
    setRim(m.rim?.color ?? 0xffe0c0, m.rim?.strength ?? 0.4);
    this.weather.setMood(m.haze);
    if (this.settings.mood !== id) { this.settings.mood = id; saveSettings(this.settings); }
  }

  bindEvents() {
    const ev = this.events;
    ev.on('input:pause', () => {
      if (this.state === 'playing' || this.state === 'countdown') this.pause();
      else if (this.state === 'paused') this.resume();
    });
    ev.on('input:mode', (m) => this.hud.setInputMode(m));
    ev.on('match:end', (r) => {
      if (this.state !== 'playing') return;
      this.state = 'results';
      this.audio.play(r.win ? 'win' : 'lose');
      this.hud.hide();
      this.menu.showResults(r);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); });
  }

  // ---------------------------------------------------------------- flow

  /** Title-screen demo: drones brawl while the camera orbits. */
  startAttract() {
    this.match.clear();
    this.match = new Match(this, { lives: false });
    for (let i = 0; i < 4; i++) {
      this.match.addPlayer({ name: `DEMO ${i}`, team: 10 + i, vehicleId: 'emberjack', controller: new BotController(0.6), palette: i === 0 ? undefined : [{ body: 0x2979ff, accent: 0xf2efe8 }, { body: 0x8dd936, accent: 0x1b1d21 }, { body: 0x9754e8, accent: 0xf2efe8 }][i - 1] });
    }
    this.state = 'menu';
    this.audio.sfxVolume = 0.25;
  }

  /** `setup(match, localController)` lets an online match fill the roster instead. */
  startMatch(vehicleId = 'emberjack', setup = null) {
    this.match.clear();
    this.projectiles.clear();
    this.hazards.clear();
    this.match = new Match(this);
    this.localController = new LocalController(this.input);
    if (setup) setup(this.match, this.localController);
    else this.match.start(this.localController, vehicleId);
    this.local = this.match.local.vehicle;
    this.cameraRig.snap(this.local.body.x, this.local.body.z);
    this.cameraRig.camera.fov = this.cameraRig.baseFov;
    this.state = 'countdown';
    this.hud.reset();
    this.countdown = 3.2;
    this.frozen = true;
    this.audio.sfxVolume = 1;
    this.audio.unlock();
    this.input.touch.reset();
  }

  pause() {
    this.prevState = this.state;
    this.state = 'paused';
    this.menu.showPause();
  }

  resume() {
    this.state = this.prevState || 'playing';
    this.menu.hide();
    this.last = performance.now();
  }

  quitToTitle() {
    const net = this.net;
    this.net = null;
    net?.end(); // online: leave the room and close every connection
    this.local = null;
    this.projectiles.clear();
    this.startAttract();
    this.menu.showTitle();
    this.hud.hide();
  }

  setSetting(key, value) {
    this.settings[key] = value;
    saveSettings(this.settings);
    if (key === 'quality') { this.gfx.setQuality(value); this.effects.density = this.gfx.preset.particles; }
    if (key === 'sound') this.audio.setEnabled(value);
  }

  // ---------------------------------------------------------------- authority (host-side rules)

  damage(v, amount, source, kind) {
    if (this.net?.client) return; // online guests only show what the host decides
    if (!v.alive || amount <= 0) return;
    if (source && source !== v && source.team === v.team) return; // no friendly fire
    const r = v.applyDamage(amount, source);
    if (r === 0) { if (v.shield > 0 && amount >= 4) this.events.emit('blocked', { vehicle: v, amount }); return; }
    if (source && source !== v && source.ultimate) source.ultimate.addCharge(amount * source.ultimate.d.perDamage); // aggression charges the ultimate
    this.events.emit('damage', { vehicle: v, amount, source, kind });
    this.effects.hitReaction(v, amount, kind, source);
    if (r === -1) {
      const recent = this.time - v.lastAttackTime < 5 ? v.lastAttacker : null;
      this.wreck(v, source && source !== v ? source : recent);
    }
  }

  wreck(v, killer) {
    const b = v.body;
    v.wreck();
    this.effects.explosion(b.x, b.y + 0.5, b.z, 1.7, { debrisColors: [0x1b1715, 0x2a2522, v.model.bodyMaterials[0].color.getHex()] });
    this.effects.carBurst(v);
    this.explode(b.x, b.y, b.z, { radius: 6, damage: 18, force: 12, lift: 6, owner: killer, scale: 0, quiet: true });
    if (v.isLocal || killer?.isLocal) this.hitstop = 0.14;
    if (killer && killer !== v && killer.ultimate) killer.ultimate.addCharge(killer.ultimate.d.perWreck);
    this.match.onWreck(v, killer);
  }

  explode(x, y, z, o) {
    const R = o.radius;
    for (const v of this.vehicles) {
      const b = v.body;
      const dx = b.x - x, dz = b.z - z, dy = b.y - y;
      const d = Math.hypot(dx, dz, dy * 0.5);
      if (d > R + 1.2) continue;
      const k = 1 - Math.min(1, d / (R + 1.2));
      let dmg = v === o.direct ? o.damage : o.damage * (0.35 + 0.65 * k);
      if (v === o.owner) dmg *= 0.4;
      if (v.alive) this.damage(v, dmg * (o.owner?.damageMult || 1), o.owner, o.kind || 'blast');
      const l = Math.hypot(dx, dz) || 1;
      const f = o.force * k;
      b.vx += (dx / l) * f; b.vz += (dz / l) * f;
      b.launch(o.lift * k);
      b.w += (Math.random() - 0.5) * 6 * k;
      b.stun = Math.max(b.stun, 0.4 * k);
    }
    this.props.blast(x, z, R, o.damage * 0.8, o.owner);
    if (o.scale) this.effects.explosion(x, y, z, o.scale);
  }

  onStaticImpact = (col, impact, x, z, nx, nz, body) => {
    const v = body.owner;
    if (col.owner) {
      const r = this.props.onRam(col, impact, v);
      if (r) return r;
    }
    if (impact > 4) this.effects.sparks(x, body.y + 0.6, z, nx, nz, Math.min(14, impact * 0.8), 9);
    if (impact > 8) {
      this.audio.play('crash', { x, z }, Math.min(1, impact / 26));
      if (v.isLocal) this.effects.shake(Math.min(0.45, impact * 0.018));
    }
    if (impact > 17 && v.alive) this.damage(v, (impact - 17) * 0.8, null, 'crash');
    return null;
  };

  onPairImpact = (a, b, impact, x, z, aFront, bFront, nx, nz) => {
    const va = a.owner, vb = b.owner;
    if (impact > 3) this.effects.sparks(x, Math.max(a.y, b.y) + 0.7, z, nz, -nx, Math.min(20, impact), 11);
    if (impact > 6) {
      this.audio.play('crash', { x, z }, Math.min(1.2, impact / 20));
      if (va.isLocal || vb.isLocal) this.effects.shake(Math.min(0.6, impact * 0.025));
    }
    if (impact > 7) {
      const base = (impact - 7) * 1.15;
      // The rammer's nose takes far less than the side it hits.
      this.damage(va, base * (aFront && !bFront ? 0.25 : 1) * vb.damageMult, vb, 'ram');
      this.damage(vb, base * (bFront && !aFront ? 0.25 : 1) * va.damageMult, va, 'ram');
      if (impact > 18) (aFront ? b : a).launch(impact * 0.22);
    }
  };

  // ---------------------------------------------------------------- simulation

  tick(dt) {
    if (this.net?.client) return this.net.tick(dt); // online guest: apply host state instead
    this.time += dt;
    const vs = this.vehicles;
    for (const v of vs) {
      v.savePrev();
      if (this.frozen) Object.assign(v.controls, emptyControls(), { handbrake: true });
      else if (v.alive && v.controller) v.controller.update(dt, v, this);
    }
    const h = this.arena.half - 1;
    const sdt = dt / PHYSICS_SUBSTEPS;
    for (let s = 0; s < PHYSICS_SUBSTEPS; s++) {
      for (const v of vs) {
        v.physicsStep(sdt);
        resolveStatic(v.body, this.arena.colliders, this.onStaticImpact);
        const b = v.body; // failsafe: never leave the arena
        if (b.x < -h) b.x = -h; if (b.x > h) b.x = h; if (b.z < -h) b.z = -h; if (b.z > h) b.z = h;
      }
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) resolvePair(vs[i].body, vs[j].body, this.onPairImpact);
    }
    for (const v of vs) v.tick(dt);
    this.projectiles.update(dt);
    this.hazards.update(dt, this.time);
    this.pickups.update(dt, this.time);
    this.props.update(dt);
    this.match.update(dt);
    this.net?.afterTick(dt); // online host: send state to guests
  }

  frame(now) {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.gfx.monitor(dt);

    const running = this.state !== 'paused' || !!this.net; // online: the world never pauses
    if (running) {
      if (this.state === 'countdown') {
        const before = Math.ceil(this.countdown);
        this.countdown -= dt;
        const after = Math.ceil(this.countdown);
        if (after !== before) {
          this.hud.countdown(after);
          this.audio.play(after > 0 ? 'count' : 'go');
        }
        if (this.countdown <= 0) { this.state = 'playing'; this.frozen = false; }
      }
      let scale = 1;
      if (this.hitstop > 0) { this.hitstop -= dt; scale = 0.18; }
      this.acc += dt * scale;
      let n = 0;
      while (this.acc >= TICK && n++ < 6) { this.tick(TICK); this.acc -= TICK; }
      if (n >= 6) this.acc = 0;
    }
    const alpha = running ? this.acc / TICK : 1;
    const vdt = running ? dt : 0;

    for (const v of this.vehicles) v.updateVisuals(vdt, alpha);
    this.arena.update(vdt, this.time, running ? this : null);

    // Camera & listener
    const lv = this.local;
    if (this.state === 'menu') {
      this.gfx.followHeadlight(null);
      this.cameraRig.updateOrbit(dt, 0, 0);
      this.effects.focus.x = 0; this.effects.focus.z = 0;
    } else if (lv) {
      const b = lv.body, p = lv.root.position;
      this.cameraRig.update(vdt, { x: p.x, y: p.y, z: p.z, vx: b.vx, vz: b.vz, speed: b.speed }, b.boosting && lv.alive);
      this.effects.focus.x = p.x; this.effects.focus.z = p.z;
      this.gfx.followHeadlight(lv);
      this.audio.listener.x = p.x; this.audio.listener.z = p.z;
      const active = this.state === 'playing' || this.state === 'countdown';
      this.audio.updateEngine(b.speed / b.p.boostSpeed, lv.controls.throttle, b.boosting, lv.alive ? lv.skidAmount || 0 : 0, active && lv.alive, b.vF, b.grounded);
    }
    if (this.state === 'menu' || this.state === 'paused') this.audio.updateEngine(0, 0, false, 0, false);
    this.weather.update(vdt, this.effects.focus.x, this.effects.focus.z, this.effects.density);
    this.effects.update(vdt);
    this.gfx.followShadow(this.effects.focus.x, this.effects.focus.z);
    if (this.state === 'playing' || this.state === 'countdown' || this.state === 'paused') this.hud.update(dt);
    this.gfx.render(dt);
  }
}
