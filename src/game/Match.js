// Game mode rules: LAST RIDER STANDING, a free-for-all. Every sentry drone rides for itself
// (its own team), so drones fight each other as well as you. Each rider has a few lives;
// run out and you're eliminated. Outlast everyone to win.
// The match deals in *players* (slots with a controller and a vehicle), not in
// "the player" vs "enemies", so remote human riders can join as extra slots later.

import { Vehicle } from '../entities/Vehicle.js';

/** Online-play revision of this file; must equal NET_PROTOCOL in src/net/config.js (stale-cache check). */
export const NET_PROTOCOL = 2;
import { BotController } from '../controllers/BotController.js';
import { VEHICLES } from '../vehicles/index.js';

// Each drone in the brawl gets its own livery so you can tell them apart.
const DRONE_PALETTES = [
  { body: 0x2979ff, accent: 0xf2efe8, glow: 0x7fb0ff }, // blue
  { body: 0x8dd936, accent: 0x1b1d21, glow: 0xc6ff7a }, // lime
  { body: 0x9754e8, accent: 0xf2efe8, glow: 0xc9a0ff }, // violet
  { body: 0xffc52e, accent: 0x1b1d21, glow: 0xffe08a }, // yellow
  { body: 0x00c5b3, accent: 0x1b1d21, glow: 0x7ff5e8 }, // teal
].map((p) => ({ trim: 0x1b1d21, metal: 0xc9ced4, glass: 0x0f141b, ...p }));

export const RULES = {
  playerLives: 3,
  droneLives: 2,
  respawnDelay: 3,
  endDelay: 2.2,     // seconds between the deciding wreck and the results screen
  droneSkill: 0.5,
  droneHealth: 0.6,
  droneDamage: 0.5,
};

export class Match {
  /** lives: null = unlimited (title-screen demo); otherwise Last Rider Standing rules. */
  constructor(game, { lives = true } = {}) {
    this.game = game;
    this.players = [];      // { id, name, team, controller, vehicle, kills, deaths, lives, out, place, human }
    this.limited = lives;
    this.time = 0;
    this.nextDroneId = 1;
    this.over = false;
    this.endTimer = 0;
    this.result = null;
    this.stats = { damage: 0, kills: 0 };
    this.unsub = game.events.on('damage', ({ vehicle, amount, source }) => {
      if (source?.isLocal && vehicle !== source) this.stats.damage += amount;
    });
  }

  // Everyone except this device's rider (bots and, online, other humans)
  get rivalsLeft() { return this.players.filter((p) => p !== this.local && !p.out).length; }
  get rivalsTotal() { return this.players.filter((p) => p !== this.local).length; }

  /** Add a rider slot. `controller` decides who drives (local input, bot, future remote peer). */
  addPlayer({ id, name, team, vehicleId, controller, human = false, palette, healthMult, damageMult, lives }) {
    const game = this.game;
    const vehicle = new Vehicle(VEHICLES[vehicleId], game, { id, name, team, isPlayer: human, controller, palette, healthMult, damageMult });
    const p = { id: vehicle.id, name, team, controller, vehicle, palette, kills: 0, deaths: 0, respawn: 0, human, lives: this.limited ? lives : Infinity, out: false, place: 0 };
    vehicle.player = p;
    this.players.push(p);
    game.vehicles.push(vehicle);
    this.spawn(p);
    return p;
  }

  /** Take an eliminated rider's wreck off the field (they stay in the standings). */
  clearWreck(p) {
    p.gone = true;
    const i = this.game.vehicles.indexOf(p.vehicle);
    if (i >= 0) this.game.vehicles.splice(i, 1);
    p.vehicle.dispose();
  }

  removePlayer(p) {
    this.players.splice(this.players.indexOf(p), 1);
    const i = this.game.vehicles.indexOf(p.vehicle);
    if (i >= 0) { this.game.vehicles.splice(i, 1); p.vehicle.dispose(); }
  }

  start(localController, vehicleId) {
    this.local = this.addPlayer({ name: 'YOU', team: 0, vehicleId, controller: localController, human: true, lives: RULES.playerLives });
    const n = this.game.arena.def.drones || 3;
    for (let i = 0; i < n; i++) this.addDrone();
  }

  addDrone(opts = {}) {
    const n = this.nextDroneId++;
    return this.addPlayer({
      name: `SENTRY ${String(n).padStart(2, '0')}`,
      team: 100 + n, // unique team: free-for-all
      vehicleId: 'emberjack',
      controller: new BotController(opts.skill ?? RULES.droneSkill),
      palette: DRONE_PALETTES[n % DRONE_PALETTES.length],
      healthMult: RULES.droneHealth,
      damageMult: RULES.droneDamage,
      lives: RULES.droneLives,
    });
  }

  /** Spawn point farthest from living enemies. */
  spawn(p) {
    const game = this.game;
    const spawns = game.arena.def.spawns;
    let best = spawns[0], bestScore = -Infinity;
    for (const s of spawns) {
      let near = Infinity;
      for (const v of game.vehicles) {
        if (v === p.vehicle || !v.alive) continue;
        near = Math.min(near, Math.hypot(v.body.x - s.x, v.body.z - s.z) * (v.team === p.team ? 3 : 1));
      }
      const score = near + Math.random() * 8;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    p.vehicle.spawn(best.x, best.z, best.h);
    game.events.emit('spawn', { player: p });
  }

  onWreck(victim, killer) {
    const vp = victim.player, kp = killer?.player;
    vp.deaths++;
    vp.lives--;
    vp.respawn = RULES.respawnDelay;
    if (kp && kp !== vp) { kp.kills++; if (kp.human) this.stats.kills++; }
    this.game.events.emit('wreck', { victim, killer });
    if (vp.lives <= 0 && this.limited) {
      vp.out = true;
      vp.place = this.players.filter((p) => !p.out).length + 1;
      this.game.events.emit('eliminated', { player: vp, killer });
      this.checkEnd();
    }
  }

  checkEnd() {
    if (this.over) return;
    const me = this.local;
    if (this.multi) {
      // Online: an eliminated host keeps hosting (spectating); the match ends at one survivor
      if (this.players.filter((p) => !p.out).length <= 1) this.finish(!me.out, me.out ? me.place : 1);
    } else if (me?.out) this.finish(false, me.place);
    else if (this.rivalsLeft === 0) this.finish(true, 1);
  }

  finish(win, place) {
    this.over = true;
    this.endTimer = RULES.endDelay;
    this.result = { win, place, riders: this.players.length, time: this.time, kills: this.stats.kills, damage: Math.round(this.stats.damage) };
  }

  update(dt) {
    if (!this.over) this.time += dt;
    for (const p of this.players) {
      if (p.vehicle.alive || p.gone) continue;
      p.respawn -= dt;
      if (p.respawn > 0) continue;
      if (!p.out) this.spawn(p);
      else if (!p.human) this.clearWreck(p); // eliminated: the wreck leaves, the rider stays on the roster
    }
    if (this.over && this.endTimer > 0) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.game.events.emit('match:end', this.result);
    }
  }

  clear() {
    this.unsub?.();
    for (const p of [...this.players]) this.removePlayer(p);
  }
}
