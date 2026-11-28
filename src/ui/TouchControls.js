import { iconFor } from './icons.js';
import { MOVES, MOVE_ORDER } from '../weapons/EnergyMoves.js';
// On-screen controls for phones/tablets: floating joystick on the left half,
// action buttons on the right. Multi-touch safe via pointer IDs.

export class TouchControls {
  constructor(root, onUse) {
    this.onUse = onUse;
    this.onPause = null;
    this.state = { stickActive: false, stickX: 0, stickY: 0, stickMag: 0,
      fire: false, use: false, prev: false, next: false, ultimate: false, boost: false, drift: false,
      shield: false, freeze: false, jump: false, mine: false };
    const el = document.createElement('div');
    el.className = 'touch';
    // FIRE (guns) + WEAPON (fires the selected pickup, ⟳ switches) + four move icons that fire
    // instantly + ULT, BOOST, DRIFT. Moves sit in an arc above the thumb's resting spot.
    el.innerHTML = `
      <div class="stick-zone"><div class="stick-base"><div class="stick-knob"></div></div></div>
      <div class="tbtns">
        <button class="tbtn fire" data-b="fire"><span>FIRE</span></button>
        <button class="tbtn use" data-b="use"><i class="tico"></i><b class="iname">—</b><span class="icount"></span></button>
        <button class="tbtn next" data-b="next" aria-label="Switch weapon"><span>⟳</span></button>
        <button class="tbtn ult" data-b="ultimate"><i class="cd"></i><span>ULT</span></button>
        <button class="tbtn boost" data-b="boost"><i class="meter"></i><span>BOOST</span></button>
        <button class="tbtn drift" data-b="drift"><span>DRIFT</span></button>
        ${MOVE_ORDER.map((id) => `<button class="tbtn mv ${id}" data-b="${id}" aria-label="${MOVES[id].name}" style="--c:#${MOVES[id].color.toString(16).padStart(6, '0')}"><i class="mfill"></i><i class="tico">${iconFor(id)}</i></button>`).join('')}
      </div>
      <button class="tpause" aria-label="Pause">II</button>`;
    root.appendChild(el);
    this.el = el;
    this.base = el.querySelector('.stick-base');
    this.knob = el.querySelector('.stick-knob');
    this.buttons = {};
    el.querySelectorAll('.tbtn[data-b]').forEach((b) => (this.buttons[b.dataset.b] = b));
    this.ultCd = el.querySelector('.ult .cd');
    this.boostMeter = el.querySelector('.boost .meter');
    this.iname = el.querySelector('.use .iname');
    this.icount = el.querySelector('.use .icount');
    this.tico = el.querySelector('.use .tico');
    this.stickId = null;
    this.taps = new Set();

    const zone = el.querySelector('.stick-zone');
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onUse();
      if (this.stickId !== null) return;
      this.stickId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.ox = e.clientX; this.oy = e.clientY;
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.base.classList.add('on');
      this.state.stickActive = true;
      this.moveStick(e);
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickId) this.moveStick(e); });
    const end = (e) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      Object.assign(this.state, { stickActive: false, stickX: 0, stickY: 0, stickMag: 0 });
      this.knob.style.transform = 'translate(-50%,-50%)';
      this.base.classList.remove('on');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    for (const [name, b] of Object.entries(this.buttons)) {
      const set = (v) => (e) => {
        e.preventDefault();
        this.onUse();
        this.state[name] = v;
        if (v) this.taps.add(name); // latched so a very quick tap is never lost
        b.classList.toggle('on', v);
        if (v) b.setPointerCapture?.(e.pointerId);
      };
      b.addEventListener('pointerdown', set(true));
      b.addEventListener('pointerup', set(false));
      b.addEventListener('pointercancel', set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    el.querySelector('.tpause').addEventListener('pointerdown', (e) => { e.preventDefault(); this.onPause?.(); });
    // Any touch on the page also flips the UI into touch mode.
    addEventListener('touchstart', () => this.onUse(), { passive: true });
  }

  moveStick(e) {
    const max = 56;
    let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
    const len = Math.hypot(dx, dy);
    if (len > max) {
      // Let the base trail the finger so the stick never "bottoms out".
      const k = (len - max) / len;
      this.ox += dx * k; this.oy += dy * k;
      this.base.style.left = `${this.ox}px`;
      this.base.style.top = `${this.oy}px`;
      dx = e.clientX - this.ox; dy = e.clientY - this.oy;
    }
    const m = Math.min(1, Math.hypot(dx, dy) / max);
    this.state.stickMag = m;
    const l = Math.hypot(dx, dy) || 1;
    this.state.stickX = dx / l;
    this.state.stickY = -dy / l;
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  /** Reflect the selected item, ultimate charge and boost on the buttons (called by HUD). */
  sync(st) {
    this.ultCd.style.transform = `scaleY(${1 - st.ult})`;
    this.buttons.ultimate.classList.toggle('ready', st.ult >= 1);
    this.boostMeter.style.transform = `scaleY(${st.boost})`;
    if (this.inameVal !== st.name) {
      this.iname.textContent = st.name; this.iname.style.color = st.color; this.inameVal = st.name;
      this.tico.innerHTML = iconFor(st.id); this.tico.style.color = st.color;
      this.buttons.use.classList.remove('swap'); void this.buttons.use.offsetWidth; this.buttons.use.classList.add('swap');
    }
    if (this.icountVal !== st.count) { this.icount.textContent = st.count ? `×${st.count}` : ''; this.icountVal = st.count; }
    this.buttons.use.classList.toggle('empty', !st.ready);
    this.buttons.next.classList.toggle('off', !st.multi);
    MOVE_ORDER.forEach((id, i) => {
      const b = this.buttons[id], k = Math.min(1, st.energy / MOVES[id].cost);
      b.classList.toggle('ok', st.moves[i]);
      const q = Math.round(k * 20);
      if (b._q !== q) { b._q = q; b.firstChild.style.transform = `scaleY(${q / 20})`; }
    });
  }

  /** Was this button tapped since the last read? (consumes the tap) */
  take(name) { return this.taps.delete(name); }

  setVisible(v) { this.el.classList.toggle('show', v); }

  reset() {
    for (const [name, b] of Object.entries(this.buttons)) { this.state[name] = false; b.classList.remove('on'); }
  }
}
