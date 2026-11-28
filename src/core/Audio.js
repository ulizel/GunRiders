// Fully synthesized sound (WebAudio) — no audio files to download.
// One-shots are built from oscillators and a shared noise buffer; the player engine
// and tire skid are continuous voices modulated every frame.

export class Audio {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.listener = { x: 0, z: 0 };
    this.lastPlay = {};
    this.sfxVolume = 1;
    const unlock = () => this.unlock();
    ['pointerdown', 'keydown', 'touchend'].forEach((e) => addEventListener(e, unlock, { once: false, passive: true }));
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.settings.sound ? 0.7 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(ctx.destination);

    const len = ctx.sampleRate * 1.5;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.buildEngine();
  }

  setEnabled(on) {
    this.settings.sound = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.7 : 0, this.ctx.currentTime, 0.05);
  }

  buildEngine() {
    const ctx = this.ctx;
    const g = (this.engineGain = ctx.createGain());
    g.gain.value = 0;
    const lp = (this.engineFilter = ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    lp.Q.value = 3;
    this.engA = ctx.createOscillator(); this.engA.type = 'sawtooth';
    this.engB = ctx.createOscillator(); this.engB.type = 'square';
    const gb = ctx.createGain(); gb.gain.value = 0.5;
    this.engA.connect(lp); this.engB.connect(gb).connect(lp);
    lp.connect(g).connect(this.master);
    this.engA.start(); this.engB.start();

    // Tire skid: looping band-passed noise
    const skid = ctx.createBufferSource();
    skid.buffer = this.noise; skid.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 1.2;
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    skid.connect(bp).connect(this.skidGain).connect(this.master);
    skid.start();
  }

  /** Called each frame with the player vehicle state. */
  updateEngine(speedNorm, throttle, boosting, skid, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 46 + speedNorm * 120 + (boosting ? 30 : 0);
    this.engA.frequency.setTargetAtTime(base, t, 0.05);
    this.engB.frequency.setTargetAtTime(base * 0.502, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(400 + Math.abs(throttle) * 900 + speedNorm * 800 + (boosting ? 900 : 0), t, 0.08);
    this.engineGain.gain.setTargetAtTime(active ? 0.06 + Math.abs(throttle) * 0.05 + (boosting ? 0.04 : 0) : 0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(active ? skid * 0.12 : 0, t, 0.06);
  }

  /** Distance attenuation relative to the player. */
  att(pos) {
    if (!pos) return 1;
    const d = Math.hypot(pos.x - this.listener.x, pos.z - this.listener.z);
    return 1 / (1 + d / 22);
  }

  play(name, pos, vol = 1) {
    if (!this.ctx || !this.settings.sound) return;
    const now = this.ctx.currentTime;
    const minGap = { gun: 0.035, hit: 0.04, spark: 0.06 }[name] || 0.015;
    if (now - (this.lastPlay[name] || 0) < minGap) return;
    this.lastPlay[name] = now;
    const v = vol * this.att(pos) * this.sfxVolume;
    if (v < 0.02) return;
    const fn = this[`sfx_${name}`];
    if (fn) fn.call(this, now, v);
  }

  // ---- primitive builders ----
  noiseBurst(t, dur, vol, type, f0, f1, q = 1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  tone(t, dur, vol, type, f0, f1) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ---- sound palette ----
  sfx_gun(t, v) { this.noiseBurst(t, 0.07, 0.35 * v, 'bandpass', 2600, 700, 1.5); this.tone(t, 0.05, 0.12 * v, 'square', 220, 90); }
  sfx_hit(t, v) { this.tone(t, 0.08, 0.18 * v, 'square', 900 + Math.random() * 300, 300); }
  sfx_spark(t, v) { this.noiseBurst(t, 0.12, 0.2 * v, 'highpass', 3000, 5000); }
  sfx_crash(t, v) { this.noiseBurst(t, 0.35, 0.7 * v, 'lowpass', 1800, 120); this.tone(t, 0.25, 0.5 * v, 'sine', 120, 40); }
  sfx_mortar(t, v) { this.tone(t, 0.3, 0.6 * v, 'sine', 160, 45); this.noiseBurst(t, 0.25, 0.4 * v, 'lowpass', 900, 200); }
  sfx_rocket(t, v) { this.noiseBurst(t, 0.5, 0.35 * v, 'bandpass', 600, 2400, 2); }
  sfx_explosion(t, v) {
    this.noiseBurst(t, 1.2, 0.9 * v, 'lowpass', 2200, 60);
    this.tone(t, 0.6, 0.8 * v, 'sine', 90, 28);
    this.noiseBurst(t + 0.02, 0.15, 0.4 * v, 'highpass', 2500, 1200);
  }
  sfx_bigExplosion(t, v) { this.sfx_explosion(t, v * 1.2); this.tone(t, 1.2, 0.6 * v, 'triangle', 60, 20); }
  sfx_pickup(t, v) { this.tone(t, 0.12, 0.25 * v, 'triangle', 660, 660); this.tone(t + 0.08, 0.2, 0.25 * v, 'triangle', 990, 990); }
  sfx_boost(t, v) { this.noiseBurst(t, 0.6, 0.35 * v, 'bandpass', 400, 3000, 1.2); }
  sfx_land(t, v) { this.tone(t, 0.2, 0.5 * v, 'sine', 90, 40); this.noiseBurst(t, 0.15, 0.3 * v, 'lowpass', 800, 100); }
  sfx_overheat(t, v) { this.noiseBurst(t, 0.6, 0.3 * v, 'highpass', 4000, 1500); this.tone(t, 0.3, 0.12 * v, 'square', 300, 150); }
  sfx_vent(t, v) { this.noiseBurst(t, 1.4, 0.6 * v, 'lowpass', 400, 1400); }
  sfx_warn(t, v) { this.tone(t, 0.15, 0.15 * v, 'square', 520, 520); }
  sfx_break(t, v) { this.noiseBurst(t, 0.25, 0.5 * v, 'bandpass', 1200, 300, 0.8); this.tone(t, 0.1, 0.2 * v, 'square', 200, 80); }
  sfx_wreck(t, v) { this.sfx_bigExplosion(t, v); }
  sfx_count(t, v) { this.tone(t, 0.18, 0.3 * v, 'square', 440, 440); }
  sfx_go(t, v) { this.tone(t, 0.4, 0.35 * v, 'square', 880, 880); }
  sfx_freeze(t, v) { this.tone(t, 0.35, 0.3 * v, 'triangle', 1800, 600); this.noiseBurst(t, 0.3, 0.25 * v, 'highpass', 5000, 2500); }
  sfx_shield(t, v) { this.tone(t, 0.5, 0.25 * v, 'sine', 300, 900); this.tone(t + 0.05, 0.4, 0.15 * v, 'triangle', 600, 1200); }
  sfx_ricochet(t, v) { this.tone(t, 0.12, 0.25 * v, 'square', 1400, 2400); }
  sfx_win(t, v) { [523, 659, 784, 1046].forEach((f, i) => this.tone(t + i * 0.12, 0.3, 0.25 * v, 'triangle', f, f)); }
  sfx_lose(t, v) { [392, 311, 261].forEach((f, i) => this.tone(t + i * 0.18, 0.4, 0.25 * v, 'triangle', f, f * 0.98)); }
  sfx_switch(t, v) { this.tone(t, 0.05, 0.16 * v, 'square', 740, 760); this.tone(t + 0.055, 0.08, 0.16 * v, 'square', 1180, 1240); }
  sfx_clank(t, v) { this.tone(t, 0.12, 0.35 * v, 'square', 420, 140); this.noiseBurst(t, 0.1, 0.35 * v, 'bandpass', 2200, 800, 2); }
  sfx_crunch(t, v) { this.noiseBurst(t, 0.3, 0.7 * v, 'lowpass', 2600, 200); this.tone(t, 0.22, 0.6 * v, 'sine', 140, 38); this.tone(t, 0.08, 0.3 * v, 'square', 260, 90); }
  sfx_ui(t, v) { this.tone(t, 0.06, 0.15 * v, 'triangle', 700, 900); }
}
