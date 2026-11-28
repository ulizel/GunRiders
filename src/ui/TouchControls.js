// On-screen controls for phones/tablets: floating joystick on the left half,
// action buttons on the right. Multi-touch safe via pointer IDs.

export class TouchControls {
  constructor(root, onUse) {
    this.onUse = onUse;
    this.onPause = null;
    this.state = { stickActive: false, stickX: 0, stickY: 0, stickMag: 0, fire: false, special: false, weapon: false, cycle: false, boost: false, drift: false,
      freeze: false, shield: false, jump: false, mine: false };
    const el = document.createElement('div');
    el.className = 'touch';
    el.innerHTML = `
      <div class="stick-zone"><div class="stick-base"><div class="stick-knob"></div></div></div>
      <div class="tbtns">
        <button class="tbtn fire" data-b="fire"><span>FIRE</span></button>
        <button class="tbtn special" data-b="special"><i class="cd"></i><span>MORTAR</span></button>
        <button class="tbtn rocket" data-b="weapon"><span class="wname">—</span><b class="ammo">0</b></button>
        <button class="tbtn cycle" data-b="cycle"><span>⟳</span></button>
        <button class="tbtn energy" data-e="toggle"><i class="meter"></i><span>ENERGY</span></button>
        <div class="epick">
          <button class="ebtn" data-e="freeze">FREEZE</button>
          <button class="ebtn" data-e="shield">SHIELD</button>
          <button class="ebtn" data-e="jump">JUMP</button>
          <button class="ebtn" data-e="mine">MINE</button>
        </div>
        <button class="tbtn boost" data-b="boost"><i class="meter"></i><span>BOOST</span></button>
        <button class="tbtn drift" data-b="drift"><span>DRIFT</span></button>
      </div>
      <button class="tpause" aria-label="Pause">II</button>`;
    root.appendChild(el);
    this.el = el;
    this.base = el.querySelector('.stick-base');
    this.knob = el.querySelector('.stick-knob');
    this.buttons = {};
    el.querySelectorAll('.tbtn[data-b]').forEach((b) => (this.buttons[b.dataset.b] = b));
    this.specialCd = el.querySelector('.special .cd');
    this.boostMeter = el.querySelector('.boost .meter');
    this.ammo = el.querySelector('.rocket .ammo');
    this.wname = el.querySelector('.rocket .wname');
    this.energyMeter = el.querySelector('.energy .meter');
    this.picker = el.querySelector('.epick');
    this.ebtns = {};
    el.querySelectorAll('.ebtn').forEach((b) => (this.ebtns[b.dataset.e] = b));
    this.stickId = null;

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
        b.classList.toggle('on', v);
        if (v) b.setPointerCapture?.(e.pointerId);
      };
      b.addEventListener('pointerdown', set(true));
      b.addEventListener('pointerup', set(false));
      b.addEventListener('pointercancel', set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // ENERGY opens a 4-way picker; tapping a move fires it as a short press and closes the picker
    el.querySelector('.energy').addEventListener('pointerdown', (e) => {
      e.preventDefault(); this.onUse();
      this.picker.classList.toggle('open');
    });
    for (const [id, b] of Object.entries(this.ebtns)) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); this.onUse();
        this.state[id] = true;
        setTimeout(() => { this.state[id] = false; }, 120);
        this.picker.classList.remove('open');
      });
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

  /** Reflect weapon/energy state on buttons (called by HUD). */
  sync(specialReady, boost, ammo, weaponName, energy, affordable) {
    this.specialCd.style.transform = `scaleY(${1 - specialReady})`;
    this.buttons.special.classList.toggle('ready', specialReady >= 1);
    this.boostMeter.style.transform = `scaleY(${boost})`;
    this.energyMeter.style.transform = `scaleY(${energy})`;
    if (this.ammoVal !== ammo) { this.ammo.textContent = ammo; this.ammoVal = ammo; }
    if (this.wnameVal !== weaponName) { this.wname.textContent = weaponName; this.wnameVal = weaponName; }
    this.buttons.weapon.classList.toggle('empty', ammo === 0);
    for (const id in this.ebtns) this.ebtns[id].classList.toggle('off', !affordable[id]);
  }

  setVisible(v) { this.el.classList.toggle('show', v); }

  reset() {
    for (const [name, b] of Object.entries(this.buttons)) { this.state[name] = false; b.classList.remove('on'); }
    this.picker.classList.remove('open');
  }
}
