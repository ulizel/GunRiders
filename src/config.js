// Global tunables and device detection. Gameplay numbers that belong to a specific
// vehicle, weapon or arena live in their own definition files instead.

export const GRAVITY = 32; // arcade gravity (m/s^2), a bit heavier than real for snappy jumps

export const isTouchDevice =
  'ontouchstart' in window || navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;

export const isMobile = isTouchDevice && Math.min(screen.width, screen.height) < 900;

// post: pmndrs composer on/off (bloom/msaa only apply with post).
// lights: explosion light pool + headlight spotlight (per-pixel cost on every lit surface).
export const QUALITY_PRESETS = {
  low: { pixelRatio: 1, shadows: false, shadowSize: 512, post: false, bloom: false, msaa: 0, envMap: false, lights: false, particles: 0.5, groundTex: 1024 },
  medium: { pixelRatio: 1.5, shadows: true, shadowSize: 1024, post: true, bloom: true, msaa: 0, envMap: true, lights: true, particles: 0.75, groundTex: 2048 },
  high: { pixelRatio: 2, shadows: true, shadowSize: 2048, post: true, bloom: true, msaa: 4, envMap: true, lights: true, particles: 1, groundTex: 4096 },
  // Opt-in only (never picked by 'auto'): High + the lazily loaded extension in src/ultra/
  ultra: { pixelRatio: 2, shadows: true, shadowSize: 4096, post: true, bloom: true, msaa: 4, envMap: true, lights: true, particles: 1, groundTex: 4096, ultra: true },
};

export const DEFAULT_QUALITY = isMobile ? 'medium' : 'high';

const STORE_KEY = 'gunriders.settings.v1';

export function loadSettings() {
  const base = { quality: 'auto', sound: true, autoFire: false, shake: true };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return base;
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}
