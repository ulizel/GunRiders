// Global tunables and device detection. Gameplay numbers that belong to a specific
// vehicle, weapon or arena live in their own definition files instead.

export const GRAVITY = 32; // arcade gravity (m/s^2), a bit heavier than real for snappy jumps

export const isTouchDevice =
  'ontouchstart' in window || navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;

export const isMobile = isTouchDevice && Math.min(screen.width, screen.height) < 900;

export const QUALITY_PRESETS = {
  low: { pixelRatio: 1, shadows: false, shadowSize: 512, bloom: false, look: false, particles: 0.5, groundTex: 1024 },
  medium: { pixelRatio: 1.5, shadows: true, shadowSize: 1024, bloom: false, look: true, particles: 0.8, groundTex: 2048 },
  high: { pixelRatio: 2, shadows: true, shadowSize: 2048, bloom: true, look: true, particles: 1, groundTex: 2048 },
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
