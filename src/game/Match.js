// Game mode rules for "Proving Grounds": a free-for-all brawl. Every sentry drone rides for
// itself (its own team), so drones fight each other as well as the human riders.
// Tiers escalate with the kills human riders score.
// The match deals in *players* (slots with a controller and a vehicle), not in
// "the player" vs "enemies", so remote human riders can join as extra slots later.

import { Vehicle } from '../entities/Vehicle.js';
import { BotController } from '../controllers/BotController.js';
import { VEHICLES } from '../vehicles/index.js';

// Each drone in the brawl gets its own livery so you can tell them apart.
const DRONE_PALETTES = [
  { body: 0x5d6b70, trim: 0x1c2124, accent: 0x45e0ff, glow: 0x45e0ff, metal: 0x9aa4a8 },
  { body: 0x6f6a5e, trim: 0x1f1d1a, accent: 0xffe27a, glow: 0xffd040, metal: 0xa49e90 },
  { body: 0x3f5a3c, trim: 0x161a14, accent: 0x9dff6a, glow: 0x7dff4a, metal: 0x8d9a86 },
  { body: 0x5b4a6e, trim: 0x18141e, accent: 0xd08aff, glow: 0xc070ff, metal: 0x9a90a6 },
  { body: 0x2f4a66, trim: 0x111820, accent: 0x7ab8ff, glow: 0x5aa0ff, metal: 0x8c98a8 },
  { body: 0x8a8a86, trim: 0x202020, accent: 0xff5a4a, glow: 0xff3a2a, metal: 0xb0b0ac },
];

const TIER_NAMES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export class Match {
  constructor(game) {
    this.game = game;
    this.players = [];      // { id, name, team, controller, vehicle, kills, deaths, respawn, human }
    this.tier = 0;
    this.droneKills = 0;
    this.time = 0;
    this.nextDroneId = 1;
  }

  get tierName() { return TIER_NAMES[Math.min(this.tier, TIER_NAMES.length - 1)]; }

  /** Add a rider slot. `controller` decides who drives (local input, bot, future remote peer). */
  addPlayer({ name, team, vehicleId, controller, human = false, palette, healthMult, damageMult }) {
    const game = this.game;
    const vehicle = new Vehicle(VEHICLES[vehicleId], game, { name, team, isPlayer: human, controller, palette, healthMult, damageMult });
    const p = { id: vehicle.id, name, team, controller, vehicle, kills: 0, deaths: 0, respawn: 0, human };
    vehicle.player = p;
    this.players.push(p);
    game.vehicles.push(vehicle);
    this.spawn(p);
    return p;
  }

  removePlayer(p) {
    this.players.splice(this.players.indexOf(p), 1);
    this.game.vehicles.splice(this.game.vehicles.indexOf(p.vehicle), 1);
    p.vehicle.dispose();
  }

  start(localController, vehicleId) {
    this.local = this.addPlayer({ name: 'YOU', team: 0, vehicleId, controller: localController, human: true });
    for (let i = 0; i < this.droneCount(); i++) this.addDrone();
  }

  droneCount() {
    const base = this.game.arena.def.drones || 3;
    return Math.min(base + 3, base + Math.floor(this.tier / 2));
  }

  addDrone() {
    const tier = this.tier;
    const skill = Math.min(0.95, 0.35 + tier * 0.09);
    const n = this.nextDroneId++;
    return this.addPlayer({
      name: `SENTRY ${String(n).padStart(2, '0')}`,
      team: 100 + n, // unique team: free-for-all
      vehicleId: 'emberjack',
      controller: new BotController(skill),
      palette: DRONE_PALETTES[n % DRONE_PALETTES.length],
      healthMult: 0.5 + tier * 0.07,
      damageMult: 0.4 + tier * 0.07,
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
    vp.respawn = vp.human ? 3.2 : 4;
    if (kp && kp !== vp) kp.kills++;
    if (!vp.human && kp?.human) {
      this.droneKills++;
      if (this.droneKills % 5 === 0) {
        this.tier++;
        this.game.events.emit('tier', { tier: this.tier, name: this.tierName });
      }
    }
    this.game.events.emit('wreck', { victim, killer });
  }

  update(dt) {
    this.time += dt;
    for (const p of [...this.players]) {
      if (p.vehicle.alive) continue;
      p.respawn -= dt;
      if (p.respawn <= 0) {
        if (p.human) this.spawn(p);
        else {
          // Drones come back as fresh units at the current tier
          this.removePlayer(p);
          this.addDrone();
        }
      }
    }
    // Top up drone count when the tier rises
    const drones = this.players.filter((p) => !p.human).length;
    for (let i = drones; i < this.droneCount(); i++) this.addDrone();
  }

  clear() {
    for (const p of [...this.players]) this.removePlayer(p);
  }
}
