// In-game HUD (DOM overlay). Only touches the DOM when values change.

import * as THREE from 'three';
import { Minimap, REVEAL } from './Minimap.js';
import { CombatText } from './CombatText.js';
import { KEY_HINTS, hintLine, pressFor } from './keyHints.js';
import { iconFor } from './icons.js';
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
        <div class="wpn guns"><small class="lbl"><kbd data-k="fire"></kbd>GUNS</small><div class="bar heat"><i></i></div></div>
        <div class="wpn item">
          <div class="carousel"><kbd data-k="prev"></kbd><i class="cico side cprev"></i>
            <div class="cur"><i class="cico main"></i><div class="iname"><b></b><span></span></div></div>
            <i class="cico side cnext"></i><kbd data-k="next"></kbd></div>
          <small class="lbl iuse"><kbd data-k="use"></kbd><span>FIRE</span></small>
        </div>
        <div class="wpn moves">
          <div class="mtiles">${MOVE_ORDER.map((id) => `<div class="mt" data-m="${id}" style="--c:${hex(MOVES[id].color)}"><i class="mfill"></i><i class="mico">${iconFor(id)}</i><kbd data-k="${id}"></kbd></div>`).join('')}</div>
          <div class="bar en"><i></i></div>
        </div>
        <div class="wpn ult"><small class="lbl"><kbd data-k="ultimate"></kbd><span class="ultname"></span><b class="ready">READY</b></small><div class="bar ultbar"><i></i></div></div>
      </div>
      <div class="center"><div class="big"></div><div class="sub"></div></div>
      <div class="toast"></div>
      <div class="hint"></div>`;
    root.appendChild(el);
    this.el = el;
    const q = (s) => el.querySelector(s);
    this.$ = {
      rider: q('.rider'), car: q('.car'), hp: q('.hp i'), hpTrail: q('.hp em'), boost: q('.boost i'),
      lives: q('.lives'), rivals: q('.rivals'), clock: q('.clock'), feed: q('.feed'),
      labels: q('.labels'), reticle: q('.reticle'), en: q('.en i'),
      heat: q('.heat i'), heatBox: q('.guns'), item: q('.wpn.item'), iname: q('.iname b'), icount: q('.iname span'), iuse: q('.iuse'),
      mtiles: MOVE_ORDER.map((id) => q(`.mt[data-m=${id}]`)), mfills: MOVE_ORDER.map((id) => q(`.mt[data-m=${id}] .mfill`)),
      ult: q('.wpn.ult'), ultBar: q('.ultbar i'), ultName: q('.ultname'),
      cur: q('.carousel .cur'), cMain: q('.cico.main'), cPrev: q('.cico.cprev'), cNext: q('.cico.cnext'),
      big: q('.center .big'), sub: q('.center .sub'), toast: q('.toast'), vignette: q('.vignette'), markers: q('.markers'), hint: q('.hint'),
    };
    this.minimap = new Minimap(el);
    this.minimap.bind(game);
    this.combatText = new CombatText(el, game);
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
    ev.on('pickup', ({ vehicle, label, type }) => {
      if (!vehicle.isLocal) return;
      const mode = this.game.input.mode;
      // Tell the player exactly what to do with what they just grabbed
      const weapon = ['seekers', 'power', 'ricochet'].includes(type);
      this.toast(weapon ? `${label} · ${pressFor(mode, 'use')} to fire` : label);
    });
    // Carousel slides in the direction you switched
    ev.on('loadout:switch', ({ vehicle, dir }) => {
      if (!vehicle.isLocal) return;
      const cur = this.$.cur;
      cur.classList.remove('slide-l', 'slide-r', 'slide-in');
      void cur.offsetWidth;
      cur.classList.add(dir < 0 ? 'slide-r' : dir > 0 ? 'slide-l' : 'slide-in');
    });
    ev.on('ultimate:ready', ({ vehicle }) => {
      if (vehicle.isLocal) this.message('ULTIMATE READY', pressFor(this.game.input.mode, 'ultimate'), 1.6, 'small');
    });
    ev.on('spawn', ({ player }) => { if (player.vehicle.isLocal && player.deaths > 0) this.message('BACK IN', '', 0.8); });
  }

  reset() {
    this.el.classList.remove('hidden');
    this.$.feed.innerHTML = '';
    this.combatText.clear();
    this.minimap.clearPings();
    for (const m of this.markers.values()) m.el.remove();
    this.markers.clear();
    this.cache = {};
    const v = this.game.local;
    this.$.rider.textContent = v.def.driver.name.toUpperCase();
    this.$.car.textContent = v.def.name;
    this.$.ultName.textContent = v.ultimate.d.name;
    this.$.hint.classList.remove('gone');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.$.hint.classList.add('gone'), 12000);
    this.setInputMode(this.game.input.mode);
  }

  hide() { this.el.classList.add('hidden'); this.game.input.touch.setVisible(false); }

  setInputMode(m) {
    this.game.input.touch.setVisible(m === 'touch' && this.game.state !== 'menu');
    this.el.classList.toggle('is-touch', m === 'touch');
    const keys = KEY_HINTS[m] || KEY_HINTS.keyboard;
    for (const k of this.el.querySelectorAll('kbd[data-k]')) k.textContent = keys[k.dataset.k];
    this.$.hint.textContent = hintLine(m);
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
    // Weapon card: selected pickup weapon with neighbours, or an empty state
    const lo = v.loadout, slots = lo.slots(), cur = lo.current;
    const ci = cur ? slots.indexOf(slots.find((x) => x.id === cur.id)) : -1;
    const pv = slots.length > 1 ? slots[(ci - 1 + slots.length) % slots.length] : null;
    const nx = slots.length > 1 ? slots[(ci + 1) % slots.length] : null;
    this.set('carousel', null, `${pv?.id}|${cur?.id}|${nx?.id}`, () => {
      const put = (el, s) => { el.innerHTML = s ? iconFor(s.id) : ''; el.style.color = s ? hex(s.color) : ''; };
      put($.cMain, cur); put($.cPrev, pv); put($.cNext, nx);
      $.iname.textContent = cur ? cur.name : 'NO WEAPON';
      $.iname.style.color = cur ? hex(cur.color) : '';
      $.item.classList.toggle('none', !cur);
      $.item.classList.toggle('multi', slots.length > 1);
    });
    this.set('icount', $.icount, cur ? `×${cur.count}` : '');
    this.set('idenied', $.item, lo.denied > 0, (x) => $.item.classList.toggle('denied', x));
    // Move tiles: lit when affordable, the fill shows how close an unaffordable one is
    const en = v.energy, enK = en.energy / en.max;
    MOVE_ORDER.forEach((id, i) => {
      const k = Math.min(1, en.energy / MOVES[id].cost), ok = en.can(id);
      this.set(`m${id}`, null, `${ok}${Math.round(k * 20)}${lo.deniedMove === id}`, () => {
        $.mtiles[i].classList.toggle('ok', ok);
        $.mtiles[i].classList.toggle('denied', lo.deniedMove === id);
        $.mfills[i].style.transform = `scaleY(${ok ? 1 : k})`;
      });
    });
    this.set('en', $.en, Math.round(enK * 100), (x) => ($.en.style.transform = `scaleX(${x / 100})`));
    const ult = v.ultimate.charge;
    this.set('ult', $.ultBar, Math.round(ult * 100), (x) => { $.ultBar.style.transform = `scaleX(${x / 100})`; $.ult.classList.toggle('ready', x >= 100); });
    const me = g.match.local;
    this.set('lives', $.lives, me ? me.lives : 0, (x) => ($.lives.textContent = '●'.repeat(Math.max(0, x)) || '—'));
    this.set('rivals', $.rivals, `${g.match.rivalsLeft}/${g.match.rivalsTotal}`);
    const t = Math.floor(g.match.time);
    this.set('clock', $.clock, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    if (g.input.mode === 'touch') g.input.touch.sync({ id: cur?.id || '', name: cur ? cur.name : 'NONE', color: cur ? hex(cur.color) : '', count: cur ? cur.count : '', ready: !!cur, multi: slots.length > 1, ult, boost, energy: en.energy, moves: MOVE_ORDER.map((id) => en.can(id)) });

    this.damageFlash = Math.max(0, this.damageFlash - dt * 2);
    const vig = Math.max(this.damageFlash, hp < 0.3 && v.alive ? 0.35 + Math.sin(g.time * 6) * 0.15 : 0);
    this.set('vig', $.vignette, Math.round(vig * 50), (x) => ($.vignette.style.opacity = x / 50));

    this.updateMarkers(dt);
    this.updateReticle();
    this.updateLabels();
    this.combatText.update(dt);
    this.minimap.draw(g);
  }

  /**
   * Status bars over every car (health + energy): faint by default, flaring up for a moment
   * when health or energy changes. Values glide; a white chunk trails behind lost health.
   * Off-screen arrows appear only for enemies within REVEAL meters of the player.
   */
  updateMarkers(dt) {
    const g = this.game, cam = g.gfx.camera, W = g.gfx.width, H = g.gfx.height, me = g.local;
    const seen = new Set();
    for (const v of g.vehicles) {
      if (!v.alive) continue;
      const own = v.isLocal;
      const dist = Math.hypot(v.body.x - me.body.x, v.body.z - me.body.z);
      seen.add(v);
      let m = this.markers.get(v);
      if (!m) {
        const el = document.createElement('div');
        el.className = `marker${own ? ' own' : ''}`;
        el.innerHTML = '<div class="sbars"><div class="sb hp"><em></em><i></i></div><div class="sb en"><i></i></div></div><div class="arrow"></div>';
        this.$.markers.appendChild(el);
        m = { el, hp: el.querySelector('.hp i'), trail: el.querySelector('.hp em'), en: el.querySelector('.en i'), hit: 0, flare: 0,
          shownHp: v.health / v.maxHealth, trailHp: v.health / v.maxHealth, lastHp: v.health, lastEn: v.energy.energy };
        this.markers.set(v, m);
      }
      // Flare up on any change in health (hit or repair) or on spending energy
      const hpK = v.health / v.maxHealth, enK = v.energy.energy / v.energy.max;
      if (Math.abs(v.health - m.lastHp) > 0.01 || v.energy.energy < m.lastEn - 1) m.flare = 1.5;
      m.lastHp = v.health; m.lastEn = v.energy.energy;
      m.flare = Math.max(0, m.flare - dt);
      m.shownHp += (hpK - m.shownHp) * Math.min(1, dt * 14);
      m.trailHp = hpK > m.trailHp ? hpK : m.trailHp + (hpK - m.trailHp) * Math.min(1, dt * 2.2);

      _v.copy(v.root.position); _v.y += 3;
      _v.project(cam);
      let x = (_v.x * 0.5 + 0.5) * W, y = (-_v.y * 0.5 + 0.5) * H;
      const pad = 28;
      const off = x < pad || x > W - pad || y < pad || y > H - pad || _v.z > 1;
      // Undisclosed: off-screen enemies beyond the reveal range get no arrow at all
      const hidden = off && (own || dist > REVEAL);
      if (off && !hidden) {
        const cx = W / 2, cy = H / 2;
        const ang = Math.atan2(y - cy, x - cx);
        const sc = Math.min((W / 2 - pad) / Math.abs(Math.cos(ang) || 1e-3), (H / 2 - pad) / Math.abs(Math.sin(ang) || 1e-3));
        x = cx + Math.cos(ang) * sc; y = cy + Math.sin(ang) * sc;
        m.el.style.setProperty('--a', `${ang}rad`);
      }
      m.hit = Math.max(0, m.hit - dt);
      const cls = `marker${own ? ' own' : ''}${off ? ' off' : ''}${hidden ? ' hide' : ''}${m.hit > 0 ? ' hit' : ''}${m.flare > 0 ? ' flare' : ''}`;
      if (m.cls !== cls) { m.el.className = cls; m.cls = cls; }
      if (hidden) continue;
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      m.hp.style.transform = `scaleX(${m.shownHp.toFixed(3)})`;
      m.trail.style.transform = `scaleX(${m.trailHp.toFixed(3)})`;
      m.en.style.transform = `scaleX(${enK.toFixed(3)})`;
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
    const t = v.alive ? v.loadout.lockTarget(g) : null;
    if (!t) { if (this.reticleOn) { r.classList.remove('on'); this.reticleOn = false; } return; }
    const p = this.toScreen(t.root.position, 1, _s);
    if (!p) return;
    const id = v.loadout.current?.id;
    r.className = `reticle on ${id === 'seekers' ? 'lock' : 'aim'}`;
    r.style.setProperty('--c', hex(v.loadout.aimColor));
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
