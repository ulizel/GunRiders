// Shared lighting presets ("moods"). Arenas reference these and may override fields.
// lamps / windows / headlights scale the fake light decals and window glow.

export const DUSK = {
  label: 'DUST DUSK',
  sky: 0xffd8a8, groundLight: 0x5a4030, hemiIntensity: 1.05,
  sun: 0xffd9a8, sunIntensity: 2.5, sunDir: [-0.62, 0.9, 0.38],
  fog: 0xb4916a, fogNear: 60, fogFar: 175, outerGround: 0x8a6c50, exposure: 1.0,
  grade: { lift: [0.012, 0.008, 0.0], gain: [1.06, 0.98, 0.85], saturation: 0.78, contrast: 1.06, vignette: 0.55, grain: 0.035, tiltShift: 1 },
  lamps: 0, windows: 0.25, headlights: 0.1,
  weather: { type: 'dust', color: 0xf1d8b0, count: 380, size: 0.22, alpha: 0.55, fall: 0.15, wind: [2.2, 0.8] },
  haze: { color: 0xd8b48a, alpha: 0.05 },
};

export const NIGHT = {
  label: 'NIGHT SHIFT',
  sky: 0x6a82b8, groundLight: 0x1a1e2c, hemiIntensity: 0.95,
  sun: 0xa8bcff, sunIntensity: 0.9, sunDir: [0.35, 1, 0.5],
  fog: 0x111829, fogNear: 60, fogFar: 160, outerGround: 0x0c0f18, exposure: 1.3,
  grade: { lift: [0.0, 0.004, 0.016], gain: [0.95, 1.0, 1.12], saturation: 0.88, contrast: 1.12, vignette: 0.7, grain: 0.045, tiltShift: 1 },
  lamps: 1, windows: 1.5, headlights: 0.55,
  weather: { type: 'ash', color: 0xdfe6ff, count: 650, size: 0.16, alpha: 0.7, fall: 3.2, wind: [1.2, 0.4] },
  haze: { color: 0x1c2640, alpha: 0.07 },
};
