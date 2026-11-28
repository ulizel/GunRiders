// Title, pause and settings screens.

import { WORLD } from '../story/lore.js';
import { VEHICLES, PLAYABLE } from '../vehicles/index.js';
import { WEAPONS } from '../weapons/index.js';
import { ARENAS, ARENA_ORDER } from '../arenas/index.js';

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
    });
    this.showTitle();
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
    const special = WEAPONS[v.weapons.special].def;
    this.el.className = 'menu show title';
    this.el.innerHTML = `
      <div class="title-wrap">
        <header>
          <div class="kicker">${WORLD.circuit} · SEASON IX</div>
          <h1 class="logo">GUN<span>RIDERS</span></h1>
          <p class="tagline">${WORLD.tagline}</p>
        </header>
        <p class="intro">${WORLD.intro}</p>
        <div class="cards">
          <section class="card rider">
            <div class="card-k">RIDER</div>
            <h2>${v.name}</h2>
            <div class="driver">${v.driver.name} <em>"${v.driver.alias}"</em> · ${v.driver.from}</div>
            <p>${v.driver.bio}</p>
            <div class="stats">${statBar('SPEED', v.stats.speed)}${statBar('ARMOR', v.stats.armor)}${statBar('HANDLING', v.stats.handling)}${statBar('FIREPOWER', v.stats.firepower)}</div>
            <div class="sig"><small>SIGNATURE</small><b>${special.name}</b><span>${special.description}</span></div>
          </section>
          <section class="card arena">
            <div class="card-k">ARENA</div>
            <div class="moods arenas">${ARENA_ORDER.map((id) =>
              `<button class="chip ${id === this.game.arenaId ? 'on' : ''}" data-arena="${id}">${ARENAS[id].name.replace('CINDERHALT ', '')}</button>`).join('')}</div>
            <h2>${a.name}</h2>
            <div class="driver">${a.location}</div>
            <p>${a.lore}</p>
            <p class="hz">⚠ ${a.hazardsText}</p>
            <div class="moods"><small>CONDITIONS</small>${Object.entries(a.moods).map(([id, m]) =>
              `<button class="chip ${id === this.game.moodId ? 'on' : ''}" data-mood="${id}">${m.label}</button>`).join('')}</div>
          </section>
        </div>
        <div class="actions">
          <button class="btn primary" data-a="start">RIDE</button>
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
    this.wire({ start: () => this.start(), settings: () => this.showSettings('title'), controls: () => this.showControls('title') });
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
        <button class="btn ghost" data-a="quit">QUIT TO TITLE</button>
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
    const q = ['auto', 'low', 'medium', 'high'];
    this.el.innerHTML = `
      <div class="panel">
        <h2 class="ptitle">SETTINGS</h2>
        <label class="row"><span>Graphics</span><select data-k="quality">${q.map((x) => `<option ${s.quality === x ? 'selected' : ''} value="${x}">${x.toUpperCase()}</option>`).join('')}</select></label>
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
          <tr><th></th><th>Keyboard</th><th>Gamepad</th><th>Touch</th></tr>
          <tr><td>Drive</td><td>W A S D / Arrows</td><td>RT / LT, Left stick</td><td>Left stick: point where to go</td></tr>
          <tr><td>Drift</td><td>Space</td><td>A</td><td>DRIFT</td></tr>
          <tr><td>Boost</td><td>Shift</td><td>X</td><td>BOOST</td></tr>
          <tr><td>Autocannon</td><td>J / Left click</td><td>RB / B</td><td>FIRE (hold)</td></tr>
          <tr><td>Ember Mortar</td><td>K / Right click</td><td>LB</td><td>MORTAR</td></tr>
          <tr><td>Seekers</td><td>L / Q</td><td>Y</td><td>SEEK</td></tr>
          <tr><td>Pause</td><td>Esc / P</td><td>Start</td><td>II</td></tr>
        </table>
        <p class="tip">Drifting refills boost. Shots bend toward targets in front of you. The mortar arcs over walls.</p>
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
