// Entry point. Checks WebGL, boots the game and hides the loader.
import { Game } from './game/Game.js';

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

// No page zoom anywhere: it would break the HUD layout and steal pinch/double-tap from controls.
function blockZoom() {
  const opts = { passive: false };
  // Desktop: ctrl/cmd + wheel and trackpad pinch (sent as ctrl+wheel)
  addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, opts);
  // Desktop: ctrl/cmd + plus / minus / 0
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Digit0', 'Numpad0'].includes(e.code)) e.preventDefault();
  });
  // iOS Safari ignores user-scalable=no: block pinch gestures and double-tap zoom
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(t, (e) => e.preventDefault(), opts);
  addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, opts);
  let lastTap = 0;
  addEventListener('touchend', (e) => {
    const now = e.timeStamp;
    if (now - lastTap < 300 && !e.target.closest?.('input, select, textarea')) e.preventDefault();
    lastTap = now;
  }, opts);
}
blockZoom();

const boot = document.getElementById('boot');
if (!hasWebGL()) {
  boot.querySelector('.boot-msg').textContent = 'WebGL is not available on this device/browser.';
} else {
  try {
    window.game = new Game(document.getElementById('game'), document.getElementById('ui'));
    boot.classList.add('done');
    setTimeout(() => boot.remove(), 600);
  } catch (err) {
    console.error(err);
    boot.querySelector('.boot-msg').textContent = 'Failed to start: ' + err.message;
  }
}
