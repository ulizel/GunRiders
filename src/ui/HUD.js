// In-game HUD (DOM overlay). Only touches the DOM when values change.

import * as THREE from 'three';
import { Minimap } from './Minimap.js';
import { ARSENAL, ARSENAL_ORDER } from '../weapons/Arsenal.js';
import { MOVES, MOVE_ORDER } from '../weapons/EnergyMoves.js';

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

const _v = new THREE.Vector3();
const _s = { x: 0, y: 0 };

export class HUD {
  constructor(root, game) {
    this.game = game;
    const el = document.createElement('div');
    el.className = 'hud hidden';
    el.innerHTML = `
      <div class="vignette"></div>
      <div class="markers"></div>
      <div class="plate">
        <div class="plate-name"><b class="rider"></b><span class="car"></span></div>
        <div class="bar hp"><i></i><em></em></div>
        <div class="bar boost"><i></i></div>
      </div>
      <div class="score">
        <div><small>LIVES</small><b class="lives"></b></div>
        <div><small>RIVALS</small><b class="rivals">0</b></div>
        <div><small>TIME</small><b class="clock">0:00</b></div>
      </div>
      <div class="labels"></div>
      <div class="reticle"></div>
      <div class="feed"></div>
      <div class="weapons">
        <div class="wpn guns"><small>AUTOCANNON</small><div class="bar heat"><i></i></div></div>
        <div class="wpn mortar"><small>EMBER MORTAR</small><div class="bar charge"><i></i></div></div>
        <div class="wpn seek"><small class="wname">WEAPON</small><b class="ammo">0</b>
          <div class="inv">${ARSENAL_ORDER.map((id) => `<i data-w="${id}" style="--c:${hex(ARSENAL[id].color)}"></i>`).join('')}</div></div>
        <div class="wpn energy"><small>ENERGY</small><div class="bar en"><i></i></div>
          <div class="moves">${MOVE_ORDER.map((id) => `<span data-m="${id}"><b>${MOVES[id].key}</b>${MOVES[id].name}</span>`).join('')}</div></div>
      </div>
      <div class="center"><div class="big"></div><div class="sub"></div></div>
      <div class="toast"></div>
      <div class="hint">WASD drive · SPACE drift · SHIFT boost · J fire · K mortar · L weapon · E cycle · 1–4 energy</div>`;
    root.appendChild(el);
    this.el = el;
    const q = (s) => el.querySelector(s);
    this.$ = {
      rider: q('.rider'), car: q('.car'), hp: q('.hp i'), hpTrail: q('.hp em'), boost: q('.boost i'),
      lives: q('.lives'), rivals: q('.rivals'), clock: q('.clock'), feed: q('.feed'),
      wname: q('.seek .wname'), labels: q('.labels'), reticle: q('.reticle'), en: q('.en i'),
      heat: q('.heat i'), heatBox: q('.guns'), charge: q('.charge i'), mortarBox: q('.mortar'), ammo: q('.seek .ammo'), seekBox: q('.seek'),
      big: q('.center .big'), sub: q('.center .sub'), toast: q('.toast'), vignette: q('.vignette'), markers: q('.markers'), hint: q('.hint'),
    };
    this.minimap = new Minimap(el);
    this.cache = {};
    this.markers = new Map();
    this.hpTrail = 1;
    this.damageFlash = 0;
    this.bind();
  }

  bind() {
    const ev = this.game.events;
    ev.on('damage', ({ vehicle, amount, source }) => {
      if (vehicle.isLocal) this.damageFlash = Math.min(1, this.damageFlash + amount / 25);
      if (source?.isLocal && vehicle !== source) {
        const m = this.markers.get(vehicle);
        if (m) m.hit = 0.25;
      }
    });
    ev.on('wreck', ({ victim, killer }) => {
      const kn = killer ? killer.player?.name || killer.name : 'THE ARENA';
      this.feedLine(`<b class="${killer?.isLocal ? 'me' : ''}">${kn}</b> wrecked <b class="${victim.isLocal ? 'me' : ''}">${victim.player?.name}</b>`);
      const lives = victim.player?.lives;
      if (victim.isLocal && lives > 0) this.message('WRECKED', `${lives} ${lives === 1 ? 'life' : 'lives'} left`, 2.4, 'bad');
      else if (killer?.isLocal && !victim.player?.out) this.message('WRECKED!', victim.player?.name, 1.1, 'small');
    });
    ev.on('eliminated', ({ player }) => {
      this.feedLine(`<b class="${player.human ? 'me' : ''}">${player.name}</b> is OUT`);
      if (player.vehicle.isLocal) this.message('ELIMINATED', '', 2.2, 'bad');
      else this.message(`${player.name} OUT`, `${this.game.match.rivalsLeft} left`, 1.4, 'small');
    });
    ev.on('pickup', ({ vehicle, label }) => { if (vehicle.isLocal) this.toast(label); });
    ev.on('spawn', ({ player }) => { if (player.vehicle.isLocal && player.deaths > 0) this.message('BACK IN', '', 0.8); });
  }

  reset() {
    this.el.classList.remove('hidden');
    this.$.feed.innerHTML = '';
    for (const m of this.markers.values()) m.el.remove();
    this.markers.clear();
    this.cache = {};
    const v = this.game.local;
    this.$.rider.textContent = v.def.driver.name.toUpperCase();
    this.$.car.textContent = v.def.name;
    this.$.hint.classList.remove('gone');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.$.hint.classList.add('gone'), 12000);
    this.setInputMode(this.game.input.mode);
  }

  hide() { this.el.classList.add('hidden'); this.game.input.touch.setVisible(false); }

  setInputMode(m) {
    this.game.input.touch.setVisible(m === 'touch' && this.game.state !== 'menu');
    this.el.classList.toggle('is-touch', m === 'touch');
  }

  set(key, el, value, fn) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    fn ? fn(value) : (el.textContent = value);
  }

  message(big, sub = '', dur = 1.5, cls = '') {
    const { big: b, sub: s } = this.$;
    b.textContent = big; s.textContent = sub;
    b.className = `big show ${cls}`;
    s.className = 'sub show';
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => { b.className = 'big'; s.className = 'sub'; }, dur * 1000);
  }

  countdown(n) { this.message(n > 0 ? String(n) : 'RIDE!', n > 0 ? 'Get ready' : '', n > 0 ? 0.9 : 0.8, n > 0 ? 'count' : 'go'); }

  toast(text) {
    const t = this.$.toast;
    t.textContent = text;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  }

  feedLine(html) {
    const d = document.createElement('div');
    d.innerHTML = html;
    this.$.feed.prepend(d);
    while (this.$.feed.children.length > 4) this.$.feed.lastChild.remove();
    setTimeout(() => d.classList.add('fade'), 4000);
    setTimeout(() => d.remove(), 5000);
  }

  update(dt) {
    const g = this.game, v = g.local, $ = this.$;
    if (!v) return;
    const hp = v.health / v.maxHealth;
    this.hpTrail = Math.max(hp, this.hpTrail - dt * 0.4);
    if (this.hpTrail < hp) this.hpTrail = hp;
    this.set('hp', $.hp, Math.round(hp * 200), (x) => { $.hp.style.transform = `scaleX(${x / 200})`; $.hp.parentElement.classList.toggle('low', x < 60); });
    this.set('hpt', $.hpTrail, Math.round(this.hpTrail * 200), (x) => ($.hpTrail.style.transform = `scaleX(${x / 200})`));
    const boost = v.body.boostMeter;
    this.set('boost', $.boost, Math.round(boost * 100), (x) => ($.boost.style.transform = `scaleX(${x / 100})`));
    const heat = v.primary.heat;
    this.set('heat', $.heat, Math.round(heat * 100), (x) => ($.heat.style.transform = `scaleX(${x / 100})`));
    this.set('oh', $.heatBox, v.primary.overheated, (x) => $.heatBox.classList.toggle('over', x));
    const ch = v.special.charge;
    this.set('ch', $.charge, Math.round(ch * 100), (x) => { $.charge.style.transform = `scaleX(${x / 100})`; $.mortarBox.classList.toggle('ready', x >= 100); });
    // Pickup weapon: selected name + ammo, inventory pips per weapon type
    const ars = v.arsenal, sel = ars.selected, ammo = ars.ammo[sel];
    this.set('wname', $.wname, ammo > 0 ? ARSENAL[sel].name : 'NO WEAPON', (x) => { $.wname.textContent = x; $.wname.style.color = ammo > 0 ? hex(ARSENAL[sel].color) : ''; });
    this.set('ammo', $.ammo, ammo, (x) => { $.ammo.textContent = x; $.seekBox.classList.toggle('empty', x === 0); });
    this.set('inv', null, ARSENAL_ORDER.map((id) => ars.ammo[id] + (id === sel ? '*' : '')).join(), () => {
      for (const i of $.seekBox.querySelectorAll('.inv i')) {
        const id = i.dataset.w; i.textContent = ars.ammo[id] || '';
        i.className = `${ars.ammo[id] ? 'has' : ''} ${id === sel ? 'sel' : ''}`;
      }
    });
    // Energy bar and which moves are affordable
    const en = v.energy, enK = en.energy / en.max;
    this.set('en', $.en, Math.round(enK * 100), (x) => ($.en.style.transform = `scaleX(${x / 100})`));
    const afford = Object.fromEntries(MOVE_ORDER.map((id) => [id, en.can(id)]));
    this.set('moves', null, MOVE_ORDER.map((id) => +afford[id]).join(), () => {
      for (const sp of this.el.querySelectorAll('.moves span')) sp.classList.toggle('ok', afford[sp.dataset.m]);
    });
    const me = g.match.local;
    this.set('lives', $.lives, me ? me.lives : 0, (x) => ($.lives.textContent = '●'.repeat(Math.max(0, x)) || '—'));
    this.set('rivals', $.rivals, `${g.match.rivalsLeft}/${g.match.rivalsTotal}`);
    const t = Math.floor(g.match.time);
    this.set('clock', $.clock, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    if (g.input.mode === 'touch') g.input.touch.sync(ch, boost, ammo, ammo > 0 ? ARSENAL[sel].name : '—', enK, afford);

    this.damageFlash = Math.max(0, this.damageFlash - dt * 2);
    const vig = Math.max(this.damageFlash, hp < 0.3 && v.alive ? 0.35 + Math.sin(g.time * 6) * 0.15 : 0);
    this.set('vig', $.vignette, Math.round(vig * 50), (x) => ($.vignette.style.opacity = x / 50));

    this.updateMarkers(dt);
    this.updateReticle();
    this.updateLabels();
    this.minimap.draw(g);
  }

  /** Health bars over enemies and edge arrows for off-screen ones. */
  updateMarkers(dt) {
    const g = this.game, cam = g.gfx.camera, W = g.gfx.width, H = g.gfx.height;
    const seen = new Set();
    for (const v of g.vehicles) {
      if (v.isLocal || !v.alive) continue;
      seen.add(v);
      let m = this.markers.get(v);
      if (!m) {
        const el = document.createElement('div');
        el.className = 'marker';
        el.innerHTML = '<div class="mbar"><i></i></div><div class="arrow"></div>';
        this.$.markers.appendChild(el);
        m = { el, bar: el.querySelector('i'), hit: 0 };
        this.markers.set(v, m);
      }
      _v.copy(v.root.position); _v.y += 3;
      _v.project(cam);
      let x = (_v.x * 0.5 + 0.5) * W, y = (-_v.y * 0.5 + 0.5) * H;
      const pad = 28;
      const off = x < pad || x > W - pad || y < pad || y > H - pad || _v.z > 1;
      if (off) {
        const cx = W / 2, cy = H / 2;
        const ang = Math.atan2(y - cy, x - cx);
        const s = Math.min((W / 2 - pad) / Math.abs(Math.cos(ang) || 1e-3), (H / 2 - pad) / Math.abs(Math.sin(ang) || 1e-3));
        x = cx + Math.cos(ang) * s; y = cy + Math.sin(ang) * s;
        m.el.style.setProperty('--a', `${ang}rad`);
      }
      m.hit = Math.max(0, m.hit - dt);
      m.el.className = `marker${off ? ' off' : ''}${m.hit > 0 ? ' hit' : ''}`;
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      m.bar.style.transform = `scaleX(${(v.health / v.maxHealth).toFixed(3)})`;
    }
    for (const [v, m] of this.markers) if (!seen.has(v)) { m.el.remove(); this.markers.delete(v); }
  }

  /** World point -> CSS pixels; returns false when behind the camera. */
  toScreen(pos, dy, out) {
    _v.copy(pos); _v.y += dy;
    _v.project(this.game.gfx.camera);
    out.x = (_v.x * 0.5 + 0.5) * this.game.gfx.width;
    out.y = (-_v.y * 0.5 + 0.5) * this.game.gfx.height;
    return _v.z < 1;
  }

  /** Lock-on reticle on whoever the selected pickup weapon would hit. */
  updateReticle() {
    const g = this.game, v = g.local, r = this.$.reticle;
    const t = v.alive ? v.arsenal.lockTarget(g) : null;
    if (!t) { if (this.reticleOn) { r.classList.remove('on'); this.reticleOn = false; } return; }
    const p = this.toScreen(t.root.position, 1, _s);
    if (!p) return;
    const homing = !!v.arsenal.current.lock;
    r.className = `reticle on ${homing ? 'lock' : 'aim'}`;
    r.style.setProperty('--c', hex(v.arsenal.current.color));
    r.style.transform = `translate(${_s.x.toFixed(1)}px, ${_s.y.toFixed(1)}px)`;
    this.reticleOn = true;
  }

  /** Floating, color-coded names over active pickups near the player. */
  updateLabels() {
    const g = this.game, v = g.local, items = g.pickups.items;
    if (!this.labelEls || this.labelItems !== items) {
      this.$.labels.innerHTML = '';
      this.labelItems = items;
      this.labelEls = items.map((p) => {
        const el = document.createElement('div');
        el.className = 'plabel';
        el.textContent = p.t.label;
        el.style.setProperty('--c', hex(p.t.color));
        this.$.labels.appendChild(el);
        return el;
      });
    }
    const W = g.gfx.width, H = g.gfx.height;
    items.forEach((p, i) => {
      const el = this.labelEls[i];
      const near = Math.hypot(p.x - v.body.x, p.z - v.body.z) < 60;
      const vis = p.active && near && this.toScreen(p.group.position, 3.4, _s) && _s.x > -40 && _s.x < W + 40 && _s.y > -20 && _s.y < H + 20;
      el.classList.toggle('on', !!vis);
      if (vis) el.style.transform = `translate(${_s.x.toFixed(1)}px, ${_s.y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  }
}
