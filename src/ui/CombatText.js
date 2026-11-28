// Floating combat text: short, punchy words popping above cars ("BOOM!", "TOTALED!").
// A small pool of DOM labels anchored to world points (or following a car), animated in CSS.
// Phrase lists are shuffle-bags, so nothing repeats until the whole list has been used.
// Rate limits keep the battlefield readable: one text per car every ~0.5 s, a global cap,
// and nothing for cars far from the player. Important texts (wrecks, switches) always win.

import * as THREE from 'three';
import { iconFor } from './icons.js';

const PHRASES = {
  hit: ['OUCH!', 'BONK!', 'OOF!', 'THWACK!', 'YIKES!', 'DENTED!', 'KLONK!'],
  big: ['BOOM!', 'KABLAM!', 'KA-BOOM!', 'BLAMMO!', 'KRAKOOM!', 'BADABOOM!'],
  ram: ['CRUNCH!', 'WHAM!', 'SMASH!', 'T-BONED!', 'BUMPER CARS!', 'HONK HONK!'],
  bullets: ['RAT-A-TAT!', 'PEW PEW!', 'SWISS CHEESE!', 'PERFORATED!', 'BRRRT!'],
  freeze: ['BRRR!', 'CHILL OUT!', 'ICED!', 'BRAIN FREEZE!', 'POPSICLE!'],
  blocked: ['NOPE!', 'DENIED!', 'NICE TRY!', 'BLOCKED!', 'NOT TODAY!'],
  fire: ['TOASTY!', 'HOT HOT HOT!', 'SIZZLE!', 'MEDIUM RARE!', 'SPICY!'],
  bounce: ['BOING!', 'TRICK SHOT!', 'BANK SHOT!', 'PINBALL!'],
  yeet: ['YEET!', 'WHEEE!', 'AIRTIME!', 'LIFTOFF!', 'FREE BIRD!'],
  wreck: ['WRECKED!', 'TOTALED!', 'SCRAP METAL!', 'INSURANCE DENIED', 'OUT OF WARRANTY', '404: CAR NOT FOUND',
    'PARTS FOR SALE', 'NEEDS A TOW', 'RIP BUMPER', 'CRISPY!', 'RETURN TO SENDER', 'THAT LEFT A DENT', 'FLAT-PACKED!'],
  out: ['ELIMINATED!', 'SEE YA!', 'BYE BYE!', 'BENCHED!', 'GAME OVER, PAL'],
  ult: ['BARRAGE!', 'INCOMING!', 'RAIN OF FIRE!', 'DUCK!'],
};

class Bag {
  constructor(list) { this.list = list; this.left = []; this.last = null; }
  next() {
    if (!this.left.length) {
      this.left = [...this.list].sort(() => Math.random() - 0.5);
      if (this.left[this.left.length - 1] === this.last && this.left.length > 1) this.left.unshift(this.left.pop());
    }
    return (this.last = this.left.pop());
  }
}

const POOL = 14, MAX_LIVE = 7, PER_CAR_GAP = 0.5, RANGE = 60;
const _v = new THREE.Vector3();

export class CombatText {
  constructor(parent, game) {
    this.game = game;
    this.bags = Object.fromEntries(Object.entries(PHRASES).map(([k, v]) => [k, new Bag(v)]));
    this.layer = document.createElement('div');
    this.layer.className = 'ftext';
    parent.appendChild(this.layer);
    this.items = [];
    for (let i = 0; i < POOL; i++) {
      const el = document.createElement('div');
      el.className = 'ft';
      el.innerHTML = '<span></span>';
      this.layer.appendChild(el);
      this.items.push({ el, span: el.firstChild, life: 0, max: 1, vehicle: null, pos: new THREE.Vector3(), follow: false, ox: 0, important: false });
    }
    this.lastFor = new Map(); // vehicle -> game time of its last text
    this.acc = new Map();     // vehicle -> { bullets, fire, t } running totals for spray-type damage
    this.bind();
  }

  /** Show `text` above vehicle `v`. style: size (sm|md|lg) + tone (dealt|taken|neutral|cold|death|switch). */
  show(v, text, { size = 'md', tone = 'neutral', important = false, follow = false, life = 0.95, color = null, icon = null } = {}) {
    const g = this.game, me = g.local;
    if (!v || !me) return;
    if (!important) {
      if (Math.hypot(v.body.x - me.body.x, v.body.z - me.body.z) > RANGE) return;
      if (g.time - (this.lastFor.get(v) ?? -9) < PER_CAR_GAP) return;
      if (this.items.filter((i) => i.life > 0).length >= MAX_LIVE) return;
    }
    if (follow) for (const it of this.items) if (it.follow && it.vehicle === v && it.life > 0) it.life = 0; // replace previous tag
    if (important && !follow) for (const it of this.items) if (!it.follow && it.vehicle === v && it.life > 0 && !it.important) { it.life = 0; it.el.classList.remove('on'); } // the death line replaces the hit word
    // Reuse a free slot, or steal the oldest unimportant one
    let it = this.items.find((i) => i.life <= 0)
      || this.items.filter((i) => !i.important).sort((a, b) => a.life - b.life)[0];
    if (!it) return;
    if (!follow) this.lastFor.set(v, g.time); // the switch tag doesn't throttle combat words
    Object.assign(it, { vehicle: v, follow, important, life, max: life, ox: (Math.random() - 0.5) * 30 });
    it.pos.copy(v.root.position);
    if (icon) it.span.innerHTML = `<i class="ftico">${iconFor(icon)}</i>${text}`; else it.span.textContent = text;
    it.el.className = `ft ${size} ${tone}`;
    it.el.style.setProperty('--c', color || '');
    it.el.classList.add('on');
    it.tilt = (Math.random() - 0.5) * 10;
  }

  say(v, bag, opts) { this.show(v, this.bags[bag].next(), opts); }

  /** Tone from the local player's point of view. */
  tone(victim, source) { return victim?.isLocal ? 'taken' : source?.isLocal ? 'dealt' : 'neutral'; }

  bind() {
    const ev = this.game.events;
    ev.on('damage', ({ vehicle: v, amount, source, kind }) => {
      const tone = this.tone(v, source);
      if (kind === 'bullet' || kind === 'fire' || kind === 'vent') {
        // Spray damage: wait until it adds up, then one word for the whole burst
        const a = this.acc.get(v) || { bullets: 0, fire: 0, t: 0 };
        if (this.game.time - a.t > 1.2) { a.bullets = 0; a.fire = 0; }
        a.t = this.game.time;
        if (kind === 'bullet') a.bullets += amount; else a.fire += amount;
        if (a.bullets >= 22) { a.bullets = 0; this.say(v, 'bullets', { size: 'sm', tone }); }
        if (a.fire >= 14) { a.fire = 0; this.say(v, 'fire', { size: 'sm', tone }); }
        this.acc.set(v, a);
        return;
      }
      if (kind === 'freeze') return this.say(v, 'freeze', { size: 'md', tone: 'cold' });
      if (kind === 'ricochet') return this.say(v, 'bounce', { size: amount > 25 ? 'lg' : 'md', tone });
      if (kind === 'ram') { if (amount >= 6) this.say(v, 'ram', { size: amount > 25 ? 'lg' : 'md', tone }); return; }
      if (amount >= 25) this.say(v, 'big', { size: 'lg', tone });
      else if (amount >= 8) this.say(v, 'hit', { size: 'md', tone });
    });
    ev.on('blocked', ({ vehicle }) => this.say(vehicle, 'blocked', { size: 'sm', tone: 'neutral' }));
    ev.on('yeet', ({ vehicle }) => this.say(vehicle, 'yeet', { size: 'md', tone: 'neutral' }));
    ev.on('wreck', ({ victim, killer }) => this.say(victim, 'wreck', { size: 'lg', tone: 'death', important: true, life: 1.5 }));
    ev.on('eliminated', ({ player }) => this.say(player.vehicle, 'out', { size: 'lg', tone: 'death', important: true, life: 1.7 }));
    ev.on('ultimate:used', ({ vehicle }) => this.say(vehicle, 'ult', { size: 'lg', tone: vehicle.isLocal ? 'dealt' : 'neutral', important: vehicle.isLocal }));
    ev.on('loadout:switch', ({ vehicle, slot }) => {
      if (!vehicle.isLocal) return;
      this.show(vehicle, slot.name, { size: 'md', tone: 'switch', important: true, follow: true, life: 0.85, icon: slot.id, color: `#${slot.color.toString(16).padStart(6, '0')}` });
    });
  }

  update(dt) {
    const g = this.game, cam = g.gfx.camera, W = g.gfx.width, H = g.gfx.height;
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt;
      if (it.life <= 0) { it.el.classList.remove('on'); continue; }
      _v.copy(it.follow && it.vehicle ? it.vehicle.root.position : it.pos);
      _v.y += it.follow ? 2.6 : 4.4; // switch tags hug the car, combat words float above them
      _v.project(cam);
      if (_v.z > 1) { it.el.style.opacity = 0; continue; }
      // keep words fully on screen near the edges
      const x = Math.min(W - 90, Math.max(90, (_v.x * 0.5 + 0.5) * W + (it.follow ? 0 : it.ox))), y = Math.max(40, (-_v.y * 0.5 + 0.5) * H);
      // Pop -> settle -> rise and fade, driven by game time so it stays in sync with hitstop/lag
      const t = 1 - it.life / it.max;
      const peak = it.follow ? 1.08 : 1.25;
      const sc = t < 0.15 ? 0.4 + (peak - 0.4) * (t / 0.15) : t < 0.3 ? peak - (peak - 1) * ((t - 0.15) / 0.15) : 1 - 0.05 * ((t - 0.3) / 0.7);
      const rise = t > 0.3 ? ((t - 0.3) / 0.7) * (it.follow ? 14 : 38) : 0;
      const op = t < 0.1 ? t / 0.1 : t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
      const rot = it.follow ? 0 : it.tilt * Math.max(0, 1 - t * 4);
      it.el.style.opacity = op.toFixed(2);
      it.el.style.transform = `translate(${x.toFixed(1)}px, ${(y - rise).toFixed(1)}px)`;
      it.span.style.transform = `translate(-50%, -100%) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
    }
  }

  clear() { for (const it of this.items) { it.life = 0; it.el.classList.remove('on'); } this.acc.clear(); this.lastFor.clear(); }
}
