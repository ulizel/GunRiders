// Online match glue (host-authoritative). Loaded with the Multiplayer screen only.
//
// Host: runs the normal game. Guests' cars are slots driven by RemoteController (their inputs).
//   After every tick it sends a state snapshot (20 Hz, 'fast') and forwards discrete events
//   (shots, hits, wrecks, spawns, pickups, moves, match end) on the reliable 'rel' channel.
// Guest: doesn't simulate rules. It sends inputs (30 Hz + on every tap), draws cars between the
//   two latest snapshots, and replays the host's events through the normal effects/HUD paths.

import { ARSENAL } from '../weapons/Arsenal.js';
import { MOVES } from '../weapons/EnergyMoves.js';
import { BotController } from '../controllers/BotController.js';
import { RULES } from '../game/Match.js';
import { wrapAngle } from '../util/math.js';
import { resolveStatic } from '../physics/contacts.js';

const SNAP_EVERY = 3;    // host ticks per snapshot (60 Hz / 3 = 20 Hz)
const INPUT_EVERY = 1;   // guest ticks per input packet (60 Hz: keeps host and prediction in step)
const SUBSTEPS = 2;      // same as Game's physics substeps
const SNAP_DIST = 4;     // m of prediction error that is snapped instead of blended
const TAPS = ['use', 'prev', 'next', 'ultimate'];
const GUEST_PALETTES = [
  { body: 0x00c5b3, accent: 0x1b1d21, glow: 0x7ff5e8 },
  { body: 0xffc52e, accent: 0x1b1d21, glow: 0xffe08a },
  { body: 0x9754e8, accent: 0xf2efe8, glow: 0xc9a0ff },
];
const r2 = (n) => Math.round(n * 100) / 100;

/** Host side: drives a guest's car from its latest input packet. Taps arrive as counters. */
class RemoteController {
  constructor() { this.input = null; this.seen = {}; }
  update(dt, v) {
    const c = v.controls, m = this.input;
    if (!m) return;
    c.throttle = m.th; c.steer = m.st;
    c.handbrake = !!(m.b & 1); c.boost = !!(m.b & 2); c.fire = !!(m.b & 4);
    for (const k of TAPS) { const n = m.tap[k]; c[k] = this.seen[k] !== undefined && n !== this.seen[k]; this.seen[k] = n; }
    c.move = this.seen.mv !== undefined && m.mv[0] !== this.seen.mv ? m.mv[1] : null;
    this.seen.mv = m.mv[0];
  }
}

// Projectile defs travel by name
function defKey(def, owner) {
  for (const k in ARSENAL) if (ARSENAL[k] === def) return k;
  for (const k in MOVES) if (MOVES[k] === def) return 'm:' + k;
  return owner?.ultimate?.d === def ? 'ult' : null;
}
function defFor(key, owner) {
  if (key === 'ult') return owner.ultimate.d;
  return key?.startsWith('m:') ? MOVES[key.slice(2)] : ARSENAL[key];
}

// ---------------------------------------------------------------- host

export class HostNet {
  constructor(game, session) {
    this.game = game; this.s = session; this.client = false;
    this.slots = new Map(); // peerId -> player
    this.ticks = 0;
    this.offs = [];
  }

  /** Start an online match from the host's current arena / mood. */
  start({ bots = true } = {}) {
    const game = this.game, s = this.s;
    this.opts = { bots };
    this.slots = new Map();
    const guests = [...s.peers.values()].filter((p) => p.link?.state === 'open');
    s.locked = true;
    game.startMatch('emberjack', (match, local) => {
      match.multi = true;
      match.local = match.addPlayer({ name: s.name, team: 0, vehicleId: 'emberjack', controller: local, human: true, lives: RULES.playerLives });
      guests.forEach((g, i) => {
        const p = match.addPlayer({ name: g.name, team: i + 1, vehicleId: 'emberjack', controller: new RemoteController(), human: true, lives: RULES.playerLives, palette: GUEST_PALETTES[i % GUEST_PALETTES.length] });
        p.peer = g.id;
        this.slots.set(g.id, p);
      });
      const n = bots ? Math.max(0, (game.arena.def.drones || 3) + 1 - (guests.length + 1)) : 0;
      for (let i = 0; i < n; i++) match.addDrone();
    });
    game.net = this;
    const roster = game.match.players.map((p) => ({
      id: p.vehicle.id, name: p.name, team: p.team, human: p.human, lives: p.lives,
      palette: p.palette || null, hm: p.vehicle.maxHealth / p.vehicle.def.health, dm: p.vehicle.damageMult,
    }));
    for (const [peer, p] of this.slots) {
      s.send(peer, { t: 'start', arena: game.arenaId, mood: game.settings.mood, you: p.vehicle.id, roster });
    }
    this.hook();
    if (!this.sessionHooked) this.hookSession();
  }

  /** Same room, same settings, everyone still connected (results screen REMATCH). */
  rematch() { this.unhook(); this.start(this.opts); }

  unhook() {
    for (const off of this.offs) off?.();
    this.offs = [];
    this.unpatch?.(); this.unpatch = null;
  }

  hookSession() {
    const game = this.game, s = this.s;
    this.sessionHooked = true;
    s.on('message', (from, m) => { if (m.t === 'in') { const p = this.slots.get(from); if (p && (!p.controller.input || m.seq > p.controller.input.seq)) p.controller.input = m; } });
    // A guest who drops out mid-match is handed to a bot
    s.on('peers', () => {
      for (const [peer, p] of this.slots) {
        const link = s.peers.get(peer)?.link;
        if ((!link || link.state !== 'open') && p.controller instanceof RemoteController) {
          p.controller = p.vehicle.controller = new BotController(0.5);
          game.hud.feedLine(`<b>${p.name}</b> disconnected · a bot takes over`);
        }
      }
    });
  }

  hook() {
    const game = this.game, ev = game.events, s = this.s, send = (m) => s.send(null, m, 'rel');
    const on = (name, fn) => this.offs.push(ev.on(name, fn));
    on('damage', ({ vehicle, amount, source, kind }) => send({ t: 'dmg', v: vehicle.id, a: r2(amount), s: source?.id ?? 0, k: kind }));
    on('wreck', ({ victim, killer }) => send({ t: 'wreck', v: victim.id, k: killer?.id ?? 0 }));
    on('eliminated', ({ player }) => send({ t: 'elim', v: player.vehicle.id }));
    on('spawn', ({ player }) => { const b = player.vehicle.body; send({ t: 'spawn', v: player.vehicle.id, x: r2(b.x), z: r2(b.z), h: r2(b.h) }); });
    on('pickup', ({ vehicle, type, label }) => send({ t: 'pickup', v: vehicle.id, type, label }));
    on('energyMove', ({ vehicle, id }) => send({ t: 'move', v: vehicle.id, id }));
    on('ultimate:used', ({ vehicle }) => send({ t: 'ult', v: vehicle.id }));
    on('loadout:switch', ({ vehicle, dir }) => { const p = vehicle.player; if (p?.peer) s.send(p.peer, { t: 'sw', dir }, 'rel'); });
    on('match:end', () => send({ t: 'end', st: game.match.players.map((p) => [p.vehicle.id, p.place, p.out ? 1 : 0, p.kills]), time: r2(game.match.time) }));
    // Shots: replay the same spawn calls on guests (visual only there)
    const pr = game.projectiles, spawn = pr.spawn.bind(pr), bullet = pr.bullet.bind(pr);
    pr.spawn = (kind, owner, x, y, z, vx, vy, vz, def, extra = {}) => {
      spawn(kind, owner, x, y, z, vx, vy, vz, def, extra);
      const { target, trail, ...rest } = extra;
      send({ t: 'shot', kind, o: owner.id, p: [x, y, z, vx, vy, vz].map(r2), d: defKey(def, owner), x: { ...rest, target: target?.id ?? 0 } });
    };
    pr.bullet = (owner, x, y, z, dx, dz, speed, damage, color) => {
      bullet(owner, x, y, z, dx, dz, speed, damage, color);
      s.send(null, { t: 'b', o: owner.id, p: [x, y, z, dx, dz, speed].map(r2) }, 'fast');
    };
    this.unpatch = () => { pr.spawn = spawn; pr.bullet = bullet; };
  }

  afterTick() {
    if (++this.ticks % SNAP_EVERY) return;
    const g = this.game, m = g.match;
    const v = g.vehicles.map((x) => {
      const b = x.body, a = x.arsenal.ammo;
      const f = (x.alive ? 1 : 0) | (b.boosting ? 2 : 0) | (b.drifting ? 4 : 0) | (b.grounded ? 8 : 0) | (x.primary.overheated ? 16 : 0);
      return [x.id, r2(b.x), r2(b.y), r2(b.z), r2(b.h), r2(b.vx), r2(b.vy), r2(b.vz), r2(b.w), r2(x.health), f,
        Math.round(x.energy.energy), r2(x.shield), r2(x.frozen), r2(x.primary.heat), r2(x.ultimate.charge), x.loadout.selected || '',
        a.seekers || 0, a.power || 0, a.ricochet || 0, r2(b.boostMeter), r2(x.invuln),
        x.controller?.input?.seq || 0]; // [22] last guest input applied (prediction ack)
    });
    const pk = g.pickups.items.map((p) => (p.active ? 1 : 0)).join('');
    const pl = m.players.map((p) => [p.vehicle.id, p.lives, p.out ? 1 : 0, p.kills, p.gone ? 1 : 0]);
    this.s.send(null, { t: 's', tm: r2(g.time), mt: r2(m.time), v, pk, pl }, 'fast');
  }

  end() {
    this.unhook();
    import('./NetMenu.js').then((m) => m.leave());
  }
}

// ---------------------------------------------------------------- guest

export class ClientNet {
  constructor(game, session) {
    this.game = game; this.s = session; this.client = true;
    this.snaps = [];       // two latest snapshots with arrival times
    this.ticks = 0;
    this.taps = { use: 0, prev: 0, next: 0, ultimate: 0 };
    this.mv = [0, null];
    this.was = {};
    this.seq = 0;
    this.history = [];   // own inputs not yet confirmed by the host: { seq, c }
    this.s.on('message', (from, msg) => this.onMessage(msg));
    this.s.on('closed', (why) => { if (this.game.net === this) { this.game.quitToTitle(); this.game.menu.showMultiplayer('', why); } });
  }

  start(m) {
    const game = this.game;
    this.snaps = []; this.history = []; this.fresh = false;
    game.menu.hide();
    if (game.arenaId !== m.arena) game.switchArena(m.arena);
    if (m.mood && game.arena.def.moods[m.mood]) game.setMood(m.mood);
    game.startMatch('emberjack', (match, local) => {
      match.multi = true;
      for (const r of m.roster) {
        const p = match.addPlayer({ id: r.id, name: r.name, team: r.team, vehicleId: 'emberjack', controller: r.id === m.you ? local : null,
          human: r.human, lives: r.lives, palette: r.palette || undefined, healthMult: r.hm, damageMult: r.dm });
        if (r.id === m.you) match.local = p;
      }
    });
    game.net = this;
    this.byId = new Map(game.match.players.map((p) => [p.vehicle.id, p]));
  }

  veh(id) { return this.byId.get(id)?.vehicle || null; }

  onMessage(m) {
    const g = this.game, fx = g.effects, ev = g.events;
    switch (m.t) {
      case 'start': this.start(m); break; // rematch
      case 's': this.snaps.push({ ...m, at: performance.now() }); if (this.snaps.length > 2) this.snaps.shift(); this.fresh = true; break;
      case 'b': { const o = this.veh(m.o); if (!o) break; const [x, y, z, dx, dz, sp] = m.p; g.projectiles.bullet(o, x, y, z, dx, dz, sp, 0); g.audio.play('gun', { x, z }, o.isLocal ? 0.9 : 0.5); break; }
      case 'shot': {
        const o = this.veh(m.o); if (!o) break;
        const [x, y, z, vx, vy, vz] = m.p;
        g.projectiles.spawn(m.kind, o, x, y, z, vx, vy, vz, defFor(m.d, o), { ...m.x, target: this.veh(m.x.target) });
        g.audio.play({ shell: 'mortar', power: 'mortar', freeze: 'freeze', mine: 'ui' }[m.kind] || 'rocket', { x, z }, 0.9);
        break;
      }
      case 'dmg': { const v = this.veh(m.v); if (!v) break; const src = this.veh(m.s); ev.emit('damage', { vehicle: v, amount: m.a, source: src, kind: m.k }); fx.hitReaction(v, m.a, m.k, src); break; }
      case 'wreck': {
        const v = this.veh(m.v); if (!v) break; const b = v.body, killer = this.veh(m.k);
        if (v.alive) v.wreck();
        fx.explosion(b.x, b.y + 0.5, b.z, 1.7, { debrisColors: [0x1b1715, 0x2a2522, v.model.bodyMaterials[0].color.getHex()] });
        fx.carBurst(v);
        if (v.isLocal || killer?.isLocal) g.hitstop = 0.14;
        ev.emit('wreck', { victim: v, killer });
        break;
      }
      case 'elim': { const p = this.byId.get(m.v); if (p) { p.out = true; ev.emit('eliminated', { player: p }); } break; }
      case 'spawn': { const p = this.byId.get(m.v); if (p) { p.vehicle.spawn(m.x, m.z, m.h); ev.emit('spawn', { player: p }); } break; }
      case 'pickup': { const v = this.veh(m.v); if (v) ev.emit('pickup', { vehicle: v, type: m.type, label: m.label }); break; }
      case 'move': { const v = this.veh(m.v); if (!v) break; const b = v.body;
        if (m.id === 'shield') g.audio.play('shield', b, 1);
        if (m.id === 'jump') { fx.dust(b.x, b.y, b.z, 10, 1.3); g.audio.play('boost', b, 0.8); }
        ev.emit('energyMove', { vehicle: v, id: m.id }); break; }
      case 'ult': { const v = this.veh(m.v); if (v) ev.emit('ultimate:used', { vehicle: v }); break; }
      case 'sw': { const v = g.local; if (v) g.events.emit('loadout:switch', { vehicle: v, slot: v.loadout.current, dir: m.dir }); break; }
      case 'end': {
        const me = g.match.local, mine = m.st.find((r) => r[0] === me.vehicle.id) || [];
        for (const [id, place, out, kills] of m.st) { const p = this.byId.get(id); if (p) Object.assign(p, { place, out: !!out, kills }); }
        g.match.over = true;
        ev.emit('match:end', { win: !mine[2], place: mine[1] || 1, riders: m.st.length, time: m.time, kills: mine[3] || 0, damage: Math.round(g.match.stats.damage) });
        break;
      }
    }
  }

  /** Replaces Game.tick on a guest. */
  tick(dt) {
    const g = this.game;
    g.time += dt;
    const me = g.local;
    if (me && g.localController) this.sendInput(g.localController, me);
    this.applySnapshots(dt);
    if (me) this.predict(me, dt);
    g.projectiles.update(dt);
    g.hazards.update(dt, g.time);
    g.props.update(dt);
    // pickups: animate only; who grabbed what comes from the host
    const vs = g.vehicles; g.vehicles = [];
    g.pickups.update(dt, g.time);
    g.vehicles = vs;
  }

  sendInput(ctl, v) {
    ctl.update(0, v);
    const c = v.controls;
    let tapped = false;
    for (const k of TAPS) { if (c[k] && !this.was[k]) { this.taps[k]++; tapped = true; } this.was[k] = c[k]; }
    if (c.move && c.move !== this.was.move) { this.mv = [this.mv[0] + 1, c.move]; tapped = true; }
    this.was.move = c.move;
    const seq = ++this.seq;
    this.history.push({ seq, c: { ...c } });
    if (this.history.length > 180) this.history.shift();
    if (!tapped && ++this.ticks % INPUT_EVERY) return;
    this.s.send(null, {
      t: 'in', seq, th: r2(c.throttle), st: r2(c.steer), b: (c.handbrake ? 1 : 0) | (c.boost ? 2 : 0) | (c.fire ? 4 : 0), tap: { ...this.taps }, mv: this.mv,
    }, 'fast');
  }

  /** Draw each car between the two latest snapshots (≈ one snapshot interval behind the host). */
  applySnapshots(dt) {
    const g = this.game, [a, b] = this.snaps.length === 2 ? this.snaps : [this.snaps[0], this.snaps[0]];
    if (!b) return;
    const span = Math.max(1, b.at - a.at);
    const t = Math.max(0, Math.min(1, (performance.now() - b.at) / span));
    const prev = new Map(a.v.map((r) => [r[0], r]));
    g.match.time = b.mt;
    for (const r of b.v) {
      const v = this.veh(r[0]);
      if (!v) continue;
      const p = prev.get(r[0]) || r, body = v.body;
      const own = v === g.local && v.alive && !!(r[10] & 1);
      if (own) { if (this.fresh) this.reconcile(v, r); }
      else {
      v.savePrev();
      const L = (i) => p[i] + (r[i] - p[i]) * t;
      body.x = L(1); body.y = L(2); body.z = L(3);
      body.h = p[4] + wrapAngle(r[4] - p[4]) * t;
      body.vx = r[5]; body.vy = r[6]; body.vz = r[7]; body.w = r[8];
      }
      const f = r[10];
      const alive = !!(f & 1);
      if (alive && !v.alive) v.spawn(r[1], r[3], r[4]);
      else if (!alive && v.alive) v.wreck();
      v.health = r[9];
      if (!own) { body.boosting = !!(f & 2); body.drifting = !!(f & 4); body.grounded = !!(f & 8); }
      if (body.boosting && !v.wasBoosting) g.audio.play('boost', body, v.isLocal ? 1 : 0.4);
      v.wasBoosting = body.boosting;
      v.primary.overheated = !!(f & 16);
      v.energy.energy = r[11]; v.shield = r[12]; v.frozen = r[13]; v.primary.heat = r[14]; v.ultimate.charge = r[15];
      v.loadout.selected = r[16] || null;
      v.arsenal.ammo.seekers = r[17]; v.arsenal.ammo.power = r[18]; v.arsenal.ammo.ricochet = r[19];
      if (!own) body.boostMeter = r[20];
      v.invuln = r[21];
      if (!v.alive) v.wreckTimer += dt;
    }
    this.fresh = false;
    // match standings + clearing eliminated wrecks
    for (const [id, lives, out, kills, gone] of b.pl) {
      const p = this.byId.get(id);
      if (!p) continue;
      p.lives = lives; p.out = !!out; p.kills = kills;
      if (gone && !p.gone) g.match.clearWreck(p);
    }
    // pickups the host says are taken / back
    g.pickups.items.forEach((p, i) => {
      const on = b.pk[i] === '1';
      if (on === p.active) return;
      p.active = on; p.group.visible = on;
      if (on) { p.group.scale.setScalar(0.01); p.grow = 0; } else { g.effects.pickupBurst(p.x, 1.2, p.z, p.t.color); g.audio.play('pickup', p, 0.5); p.timer = 1e9; }
    });
  }

  /** One local physics tick for our own car with this tick's input (no waiting for the host). */
  predict(v, dt) {
    const g = this.game;
    if (!v.alive || g.frozen) return;
    v.savePrev();
    this.step(v, dt);
  }

  step(v, dt) {
    const g = this.game, h = g.arena.half - 1, b = v.body, sdt = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) {
      v.physicsStep(sdt);
      resolveStatic(b, g.arena.colliders, null);
      b.x = Math.max(-h, Math.min(h, b.x)); b.z = Math.max(-h, Math.min(h, b.z));
    }
  }

  /**
   * Host state for our car arrived: rewind to it, replay the inputs the host hasn't applied
   * yet, then ease toward the result (snap if far off). Other cars never touch this.
   */
  reconcile(v, r) {
    const g = this.game, b = v.body, ack = r[22];
    const px = b.x, pz = b.z, ph = b.h, py = b.y;
    while (this.history.length && this.history[0].seq <= ack) this.history.shift();
    b.x = r[1]; b.y = r[2]; b.z = r[3]; b.h = r[4]; b.vx = r[5]; b.vy = r[6]; b.vz = r[7]; b.w = r[8];
    b.boostMeter = r[20];
    if (!g.frozen) {
      const live = v.controls, dt = 1 / 60;
      for (const hst of this.history) { v.controls = hst.c; this.step(v, dt); }
      v.controls = live;
    }
    const err = Math.hypot(b.x - px, b.z - pz);
    if (err < SNAP_DIST) {
      // keep most of what the player sees; drift toward the corrected path
      const k = 0.3;
      b.x = px + (b.x - px) * k; b.z = pz + (b.z - pz) * k; b.y = py + (b.y - py) * k;
      b.h = ph + wrapAngle(b.h - ph) * k;
    } else v.savePrev(); // big disagreement (respawn, hard hit): jump
  }

  end() {
    import('./NetMenu.js').then((m) => m.leave());
  }
}

export function startHost(game, session, opts) { const h = new HostNet(game, session); h.start(opts); return h; }
export function startClient(game, session, msg) { const c = new ClientNet(game, session); c.start(msg); return c; }
