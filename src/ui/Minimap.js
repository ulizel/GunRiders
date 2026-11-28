// Small radar: static layout drawn once per arena, riders drawn every frame.
// Enemies appear only within the reveal radius (same as the off-screen arrows).
/** Meters: enemies further away stay undisclosed (no radar dot, no off-screen arrow). */
export const REVEAL = 55;

export class Minimap {
  constructor(parent) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap';
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.size = 132;
    this.arena = null;
  }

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
    for (const v of game.vehicles) {
      if (!v.alive) continue;
      // Radar range: enemies show up only when they're close
      if (me && !v.isLocal && Math.hypot(v.body.x - me.body.x, v.body.z - me.body.z) > REVEAL) continue;
      const x = S / 2 + v.body.x * k, y = S / 2 + v.body.z * k;
      c.save();
      c.translate(x, y);
      c.rotate(-v.body.h);
      c.fillStyle = v.isLocal ? '#ffb03a' : '#ff4a2a';
      c.beginPath(); c.moveTo(0, 4.5); c.lineTo(3, -3); c.lineTo(-3, -3); c.closePath(); c.fill();
      c.restore();
    }
  }
}
