// Title, pause and settings screens.

import { VEHICLES, PLAYABLE } from '../vehicles/index.js';
import { WEAPONS } from '../weapons/index.js';
import { ARENAS, ARENA_ORDER } from '../arenas/index.js';
import { RULES } from '../game/Match.js';

const statBar = (label, n) => `<div class="stat"><span>${label}</span><i>${'<b></b>'.repeat(n)}${'<u></u>'.repeat(5 - n)}</i></div>`;

export class Menu {
  constructor(root, game) {
    this.game = game;
    this.vehicleId = PLAYABLE[0];
    const el = document.createElement('div');
    el.className = 'menu';
    root.appendChild(el);
    this.el = el;
    game.events.on('input:confirm', () => {
      if (this.screen === 'title') this.start();
      else if (this.screen === 'results' && !game.net) { this.hide(); game.startMatch(this.vehicleId); }
    });
    this.showTitle();
    // Invite links (#join=CODE) open the multiplayer screen directly
    const m = location.hash.match(/^#join=([A-Za-z0-9]{5})$/);
    if (m) this.showMultiplayer(m[1].toUpperCase());
  }

  /** Multiplayer code is a separate module, fetched only when this screen is opened. */
  showMultiplayer(code = '', notice = '') {
    import('../net/NetMenu.js').then(({ showNetMenu }) => showNetMenu(this, code, notice))
      .catch(() => { this.showTitle(); });
  }

  start() {
    this.game.audio.unlock();
    this.game.audio.play('go');
    this.hide();
    this.game.startMatch(this.vehicleId);
  }

  showTitle() {
    this.screen = 'title';
    const v = VEHICLES[this.vehicleId];
    const a = this.game.arena.def;
    const ult = WEAPONS[v.weapons.ultimate].def;
    this.el.className = 'menu show title';
    this.el.innerHTML = `
      <div class="title-wrap">
        <header>
          <h1 class="logo">GUN<span>RIDERS</span></h1>
          <p class="tagline">LAST RIDER STANDING · ${RULES.playerLives} LIVES</p>
        </header>
        <div class="cards">
          <section class="card rider">
            <div class="card-k">RIDER</div>
            <h2>${v.name}</h2>
            <div class="driver">${v.driver.name} <em>"${v.driver.alias}"</em></div>
            <div class="stats">${statBar('SPEED', v.stats.speed)}${statBar('ARMOR', v.stats.armor)}${statBar('HANDLING', v.stats.handling)}${statBar('FIREPOWER', v.stats.firepower)}</div>
            <div class="sig"><small>ULTIMATE</small><b>${ult.name}</b></div>
          </section>
          <section class="card arena">
            <div class="card-k">ARENA</div>
            <div class="moods arenas">${ARENA_ORDER.map((id) =>
              `<button class="chip ${id === this.game.arenaId ? 'on' : ''}" data-arena="${id}">${ARENAS[id].name.replace('CINDERHALT ', '').replace('THE ', '')}</button>`).join('')}</div>
            <div class="moods"><small>CONDITIONS</small>${Object.entries(a.moods).map(([id, m]) =>
              `<button class="chip ${id === this.game.moodId ? 'on' : ''}" data-mood="${id}">${m.label}</button>`).join('')}</div>
          </section>
        </div>
        <div class="actions">
          <button class="btn primary" data-a="start">RIDE</button>
          <button class="btn" data-a="multi">MULTIPLAYER</button>
          <button class="btn" data-a="settings">SETTINGS</button>
          <button class="btn" data-a="controls">CONTROLS</button>
        </div>
      </div>`;
    this.el.querySelectorAll('[data-arena]').forEach((b) => b.addEventListener('click', () => {
      this.game.audio.unlock(); this.game.audio.play('ui');
      this.game.switchArena(b.dataset.arena);
      this.showTitle();
    }));
    this.el.querySelectorAll('[data-mood]').forEach((b) => b.addEventListener('click', () => {
      this.game.audio.unlock(); this.game.audio.play('ui');
      this.game.setMood(b.dataset.mood);
      this.el.querySelectorAll('[data-mood]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    this.wire({ start: () => this.start(), multi: () => this.showMultiplayer(), settings: () => this.showSettings('title'), controls: () => this.showControls('title') });
  }

  /** End-of-match card: verdict, placing, a few numbers, rematch. */
  showResults(r) {
    this.screen = 'results';
    const t = Math.floor(r.time);
    const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
    this.el.className = 'menu show pause results';
    this.el.innerHTML = `
      <div class="panel">
        <h2 class="verdict ${r.win ? 'win' : 'lose'}">${r.win ? 'VICTORY' : 'WRECKED OUT'}</h2>
        <div class="place">${ord(r.place)} OF ${r.riders}</div>
        <div class="rstats">
          <div><small>WRECKS</small><b>${r.kills}</b></div>
          <div><small>DAMAGE</small><b>${r.damage}</b></div>
          <div><small>TIME</small><b>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</b></div>
        </div>
        ${!this.game.net ? '<button class="btn primary" data-a="again">RIDE AGAIN</button>'
          : this.game.net.client ? '<p class="tip">Waiting for the host to start a rematch…</p>'
          : '<button class="btn primary" data-a="rematch">REMATCH</button>'}
        <button class="btn ghost" data-a="title">MAIN MENU</button>
      </div>`;
    this.wire({ again: () => { this.hide(); this.game.startMatch(this.vehicleId); }, rematch: () => { this.hide(); this.game.net?.rematch(); }, title: () => this.game.quitToTitle() });
  }

  showPause() {
    this.screen = 'pause';
    this.el.className = 'menu show pause';
    this.el.innerHTML = `
      <div class="panel">
        <h2 class="ptitle">PAUSED</h2>
        <button class="btn primary" data-a="resume">RESUME</button>
        <button class="btn" data-a="settings">SETTINGS</button>
        <button class="btn" data-a="controls">CONTROLS</button>
        <button class="btn ghost" data-a="quit">MAIN MENU</button>
      </div>`;
    this.wire({
      resume: () => this.game.resume(),
      settings: () => this.showSettings('pause'),
      controls: () => this.showControls('pause'),
      quit: () => this.game.quitToTitle(),
    });
  }

  showSettings(back) {
    const s = this.game.settings;
    this.screen = 'settings';
    this.el.className = `menu show pause`;
    const q = ['auto', 'low', 'medium', 'high', 'ultra'];
    this.el.innerHTML = `
      <div class="panel">
        <h2 class="ptitle">SETTINGS</h2>
        <label class="row"><span>Graphics</span><select data-k="quality">${q.map((x) => `<option ${s.quality === x ? 'selected' : ''} value="${x}">${x === 'ultra' ? 'ULTRA (desktop GPU)' : x.toUpperCase()}</option>`).join('')}</select></label>
        <label class="row"><span>Sound</span><input type="checkbox" data-k="sound" ${s.sound ? 'checked' : ''}></label>
        <label class="row"><span>Screen shake</span><input type="checkbox" data-k="shake" ${s.shake ? 'checked' : ''}></label>
        <button class="btn" data-a="back">BACK</button>
      </div>`;
    this.el.querySelectorAll('[data-k]').forEach((inp) => {
      inp.addEventListener('change', () => this.game.setSetting(inp.dataset.k, inp.type === 'checkbox' ? inp.checked : inp.value));
    });
    this.wire({ back: () => (back === 'title' ? this.showTitle() : this.showPause()) });
  }

  showControls(back) {
    this.screen = 'controls';
    this.el.className = `menu show pause`;
    this.el.innerHTML = `
      <div class="panel wide">
        <h2 class="ptitle">CONTROLS</h2>
        <table class="ctl">
          <tr><th></th><th>Keyboard / mouse</th><th>Gamepad</th><th>Touch</th></tr>
          <tr><td>Drive</td><td>W A S D</td><td>RT / LT · stick</td><td>Stick: point where to go</td></tr>
          <tr><td>Drift</td><td>Space</td><td>A</td><td>DRIFT (auto on sharp turns)</td></tr>
          <tr><td>Boost</td><td>Shift</td><td>X</td><td>BOOST</td></tr>
          <tr><td>Guns</td><td>Left click</td><td>RB</td><td>FIRE</td></tr>
          <tr><td>Fire weapon</td><td>C · R · right click</td><td>LB</td><td>WEAPON</td></tr>
          <tr><td>Switch weapon</td><td>Q / E · wheel</td><td>B</td><td>⟳</td></tr>
          <tr><td>Shield · Freeze · Jump · Mine</td><td>1 · 2 · 3 · 4</td><td>D-pad ▲ ◀ ▼ ▶</td><td>Move icons</td></tr>
          <tr><td>Ultimate</td><td>F</td><td>Y</td><td>ULT</td></tr>
          <tr><td>Pause</td><td>Esc</td><td>Start</td><td>II</td></tr>
        </table>
        <p class="tip">Weapons come from pickups. Moves cost energy and fire instantly, no switching. The HUD always shows the key.</p>
        <button class="btn" data-a="back">BACK</button>
      </div>`;
    this.wire({ back: () => (back === 'title' ? this.showTitle() : this.showPause()) });
  }

  wire(actions) {
    this.el.querySelectorAll('[data-a]').forEach((b) => {
      b.addEventListener('click', () => { this.game.audio.unlock(); this.game.audio.play('ui'); actions[b.dataset.a]?.(); });
    });
  }

  hide() {
    this.screen = null;
    this.el.className = 'menu';
    this.el.innerHTML = '';
  }
}
