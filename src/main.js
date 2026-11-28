// Entry point. Checks WebGL, boots the game and hides the loader.
import { Game } from './game/Game.js';

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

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
