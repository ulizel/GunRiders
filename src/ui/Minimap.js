// Small radar: static layout drawn once per arena, riders drawn every frame.
// Enemies appear only within the reveal radius (same as the off-screen arrows).
/** Meters: enemies further away stay undisclosed (no radar dot, no off-screen arrow). */
export const REVEAL = 55;

// Combat pings: fights between other riders beyond radar range show up as a soft pulsing ring
// over the rough area (snapped to a coarse grid), never as positions. They fade out a few
// seconds after the shooting stops, so players can choose to crash an ongoing battle.
const PING_GRID = 24;     // m: location is only known to this precision
const PING_MERGE = 45;    // m: hits this close feed the same ping
const PING_HOLD = 2.5;    // s: stays lit after the last hit, then fades
const PING_FADE = 1.5;
const PING_MAX = 6;

export class Minimap {
  constructor(parent) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap';
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.size = 132;
    this.arena = null;
    this.pings = [];
  }

  /** Listen for fights between other riders (call once with the game). */
  bind(game) {
    this.game = game;
    const ev = game.events;
    ev.on('damage', ({ vehicle, source, amount }) => {
      if (!source?.body || source === vehicle || vehicle.isLocal || source.isLocal) return; // arena hazards don't count
      this.ping((vehicle.body.x + source.body.x) / 2, (vehicle.body.z + source.body.z) / 2, Math.min(0.5, (amount || 5) / 30));
    });
    ev.on('wreck', ({ victim, killer }) => {
      if (victim.isLocal || killer?.isLocal) return;
      this.ping(victim.body.x, victim.body.z, 1);
    });
  }

  ping(x, z, heat) {
    const g = this.game, me = g.local;
    if (!me || Math.hypot(x - me.body.x, z - me.body.z) < REVEAL) return; // on radar already
    const sx = Math.round(x / PING_GRID) * PING_GRID, sz = Math.round(z / PING_GRID) * PING_GRID;
    let p = this.pings.find((q) => Math.hypot(q.x - sx, q.z - sz) < PING_MERGE);
    if (!p) {
      if (this.pings.length >= PING_MAX) this.pings.sort((a, b) => a.last - b.last).shift();
      p = { x: sx, z: sz, heat: 0, last: 0, born: g.time };
      this.pings.push(p);
    }
    p.heat = Math.min(1, p.heat + heat);
    p.last = g.time;
  }

  clearPings() { this.pings.length = 0; }

  buildBase(arena) {
    this.arena = arena;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const S = this.size;
    this.canvas.width = this.canvas.height = S * dpr;
    this.canvas.style.width = this.canvas.style.height = `${S}px`;
    const base = document.createElement('canvas');
    base.width = base.height = S * dpr;
    const c = base.getContext('2d');
    c.scale(dpr, dpr);
    const k = S / (arena.half * 2 + 8);
    this.k = k;
    c.fillStyle = 'rgba(12,8,6,0.7)'; c.fillRect(0, 0, S, S);
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fillRect(S / 2 - arena.half * k, S / 2 - arena.half * k, arena.half * 2 * k, arena.half * 2 * k);
    c.fillStyle = 'rgba(210,190,160,0.55)';
    for (const col of arena.colliders) {
      if (col.owner || col.top < 1.5) continue;
      if (Math.abs(col.x) > arena.half + 2 || Math.abs(col.z) > arena.half + 2) continue;
      c.save();
      c.translate(S / 2 + col.x * k, S / 2 + col.z * k);
      if (col.shape === 'circle') { c.beginPath(); c.arc(0, 0, Math.max(1.5, col.r * k), 0, Math.PI * 2); c.fill(); }
      else { c.rotate(-col.rot); c.fillRect(-col.hx * k, -col.hz * k, col.hx * 2 * k, col.hz * 2 * k); }
      c.restore();
    }
    this.base = base;
    this.dpr = dpr;
  }

  draw(game) {
    if (!this.arena || this.arena !== game.arena) this.buildBase(game.arena);
    const c = this.ctx, S = this.size, k = this.k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.base, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const p of game.pickups.items) {
      if (!p.active) continue;
      c.fillStyle = `#${p.t.color.toString(16).padStart(6, '0')}`;
      c.fillRect(S / 2 + p.x * k - 1.5, S / 2 + p.z * k - 1.5, 3, 3);
    }
    const me = game.local;
    this.drawPings(c, S, k, game, me);
    // Final showdown: the last rival is always on the radar, wherever it hides
    const m = game.match, last = m?.players && m.rivalsLeft === 1 ? m.players.find((p) => p !== m.local && !p.out)?.vehicle : null;
    if (last?.alive && game.state !== 'menu') {
      const x = S / 2 + last.body.x * k, y = S / 2 + last.body.z * k, ph = (game.time / 0.8) % 1;
      c.strokeStyle = `rgba(255,74,42,${1 - ph})`;
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, 4 + ph * 7, 0, Math.PI * 2); c.stroke();
    }
    for (const v of game.vehicles) {
      if (!v.alive) continue;
      // Radar range: enemies show up only when they're close (except the last rival)
      if (me && !v.isLocal && v !== last && Math.hypot(v.body.x - me.body.x, v.body.z - me.body.z) > REVEAL) continue;
      const x = S / 2 + v.body.x * k, y = S / 2 + v.body.z * k;
      c.save();
      c.translate(x, y);
      c.rotate(-v.body.h);
      c.fillStyle = v.isLocal ? '#ffb03a' : '#ff4a2a';
      c.beginPath(); c.moveTo(0, 4.5); c.lineTo(3, -3); c.lineTo(-3, -3); c.closePath(); c.fill();
      c.restore();
    }
  }

  drawPings(c, S, k, game, me) {
    const t = game.time;
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i], idle = t - p.last;
      const near = me && Math.hypot(p.x - me.body.x, p.z - me.body.z) < REVEAL;
      if (idle > PING_HOLD + PING_FADE || near || t < p.last) { this.pings.splice(i, 1); continue; }
      const a = idle < PING_HOLD ? 1 : 1 - (idle - PING_HOLD) / PING_FADE;
      const x = S / 2 + p.x * k, y = S / 2 + p.z * k;
      // Soft core + one ring expanding outwards every 0.9 s
      const ph = ((t - p.born) / 0.9) % 1;
      c.fillStyle = `rgba(255,120,40,${(0.35 + 0.25 * p.heat) * a})`;
      c.beginPath(); c.arc(x, y, 3.2, 0, Math.PI * 2); c.fill();
      c.strokeStyle = `rgba(255,140,60,${(1 - ph) * a})`;
      c.lineWidth = 1.6;
      c.beginPath(); c.arc(x, y, 3 + ph * (6 + 3 * p.heat), 0, Math.PI * 2); c.stroke();
    }
  }
}
