// Unified input: keyboard, gamepad and touch all resolve to the same control intent:
//   { throttle, steer, handbrake, boost, fire, use, prev, next, ultimate }
// Touch uses "point to steer": the stick gives a world direction and the car turns toward it.

import { clamp, wrapAngle } from '../util/math.js';
import { TouchControls } from '../ui/TouchControls.js';
import { emptyControls } from '../entities/Vehicle.js';

const KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  boost: ['ShiftLeft', 'ShiftRight'],
  // Everything sits around WASD so the left hand never moves; the mouse covers guns / use.
  fire: ['KeyC'],
  use: ['KeyR'],
  prev: ['KeyQ'],
  next: ['KeyE'],
  ultimate: ['KeyF'],
};

export class Input {
  constructor(root, events) {
    this.events = events;
    this.down = new Set();
    this.tapped = new Set();
    this.mouse = { left: false, right: false };
    this.mode = 'keyboard'; // 'keyboard' | 'touch' | 'gamepad'
    this.touch = new TouchControls(root, () => this.setMode('touch'));
    this.controls = emptyControls();

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
      this.tapped.add(e.code); // latched until read: a tap shorter than one tick still counts
      this.setMode('keyboard');
      if (e.code === 'Escape' || e.code === 'KeyP') events.emit('input:pause');
      if (e.code === 'Enter') events.emit('input:confirm');
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => { this.down.clear(); this.mouse.left = this.mouse.right = false; });
    const canvas = root.querySelector('canvas');
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Mouse wheel switches items (one step per notch, consumed by the next read)
    this.wheel = 0;
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel = Math.sign(e.deltaY); }, { passive: false });
    this.touch.onPause = () => events.emit('input:pause');
  }

  setMode(m) {
    if (this.mode === m) return;
    this.mode = m;
    document.body.dataset.input = m;
    this.events.emit('input:mode', m);
  }

  key(name) { return KEYS[name].some((k) => this.down.has(k) || this.tapped.has(k)); }

  readGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const b = (i) => !!gp.buttons[i]?.pressed;
      const v = (i) => gp.buttons[i]?.value || 0;
      const sx = Math.abs(gp.axes[0]) > 0.15 ? gp.axes[0] : 0;
      const active = sx !== 0 || v(7) > 0.1 || v(6) > 0.1 || gp.buttons.some((x) => x.pressed);
      if (active) this.setMode('gamepad');
      if (b(9)) { if (!this.padStart) this.events.emit('input:pause'); this.padStart = true; } else this.padStart = false;
      return {
        throttle: v(7) - v(6),
        steer: sx,
        handbrake: b(0),
        boost: b(2),
        fire: b(5) || b(1),
        use: b(4),
        prev: b(14),
        next: b(15),
        ultimate: b(3),
      };
    }
    return null;
  }

  /** Build the control intent for the player vehicle this frame. */
  update(body) {
    const c = this.controls;
    const pad = this.readGamepad();
    if (this.mode === 'touch') {
      const t = this.touch.state;
      c.throttle = 0; c.steer = 0;
      this.lastDiff = 0;
      if (t.stickActive && t.stickMag > 0.12) {
        // Screen up is world -Z. Desired heading from the stick direction.
        const dx = t.stickX, dz = -t.stickY;
        const desired = Math.atan2(dx, dz);
        const diff = wrapAngle(desired - body.h);
        this.lastDiff = diff;
        const speed = body.vF;
        if (Math.abs(diff) > 2.2 && speed < 4) {
          // Pointing behind us while slow: back up and swing around
          c.throttle = -t.stickMag;
          c.steer = clamp(diff * 1.6, -1, 1);
        } else {
          c.throttle = clamp(t.stickMag * 1.25, 0, 1);
          c.steer = clamp(-diff * 2.4, -1, 1);
        }
      }
      // Auto-drift: a sharp stick turn at speed commits to a slide, so touch players
      // get the fast combat turn without reaching for the DRIFT button.
      c.handbrake = t.drift || (t.stickActive && t.stickMag > 0.5 && Math.abs(this.lastDiff || 0) > 1.35 && body.speed > 10);
      c.boost = t.boost;
      c.fire = t.fire;
      c.use = t.use || this.touch.take('use'); c.prev = t.prev || this.touch.take('prev');
      c.next = t.next || this.touch.take('next'); c.ultimate = t.ultimate || this.touch.take('ultimate');
    } else if (this.mode === 'gamepad' && pad) {
      Object.assign(c, pad);
    } else {
      c.throttle = (this.key('up') ? 1 : 0) - (this.key('down') ? 1 : 0);
      c.steer = (this.key('right') ? 1 : 0) - (this.key('left') ? 1 : 0);
      c.handbrake = this.key('handbrake');
      c.boost = this.key('boost');
      c.fire = this.key('fire') || this.mouse.left;
      c.use = this.key('use') || this.mouse.right;
      c.prev = this.key('prev') || this.wheel < 0;
      c.next = this.key('next') || this.wheel > 0;
      c.ultimate = this.key('ultimate');
      this.wheel = 0; // one switch per wheel notch
      this.tapped.clear();
    }
    return c;
  }
}
