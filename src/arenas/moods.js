// Shared lighting presets ("moods"). Arenas reference these and may override fields.
// lamps / windows / headlights scale the fake light decals and window glow; haze tints the low fog banks.

export const DUSK = {
  label: 'DUST DUSK',
  sky: 0xffd8a8, groundLight: 0x5a4030, hemiIntensity: 1.05,
  sun: 0xffd9a8, sunIntensity: 2.5, sunDir: [-0.62, 0.9, 0.38],
  fog: 0xb4916a, fogNear: 60, fogFar: 175, outerGround: 0x8a6c50, exposure: 1.0,
  grade: { lift: [0.006, 0.004, 0.0], gain: [1.08, 1.0, 0.88], saturation: 0.98, contrast: 1.16, vignette: 0.5, grain: 0.03, tiltShift: 1 },
  env: 0.45, headlightIntensity: 0, rim: { color: 0xffd8a8, strength: 0.35 },
  lamps: 0, windows: 0.25, headlights: 0.1,
  haze: { color: 0xd8b48a, alpha: 0.05, wind: [2.2, 0.8] },
};

export const NIGHT = {
  label: 'NIGHT SHIFT',
  sky: 0x6a82b8, groundLight: 0x1a1e2c, hemiIntensity: 0.95,
  sun: 0xa8bcff, sunIntensity: 0.9, sunDir: [0.35, 1, 0.5],
  fog: 0x111829, fogNear: 60, fogFar: 160, outerGround: 0x0c0f18, exposure: 1.3,
  grade: { lift: [0.0, 0.003, 0.012], gain: [0.96, 1.0, 1.1], saturation: 1.05, contrast: 1.18, vignette: 0.62, grain: 0.04, tiltShift: 1 },
  env: 0.25, headlightIntensity: 90, rim: { color: 0x8fb8ff, strength: 0.7 },
  lamps: 1, windows: 1.5, headlights: 0.55,
  haze: { color: 0x1c2640, alpha: 0.07, wind: [1.2, 0.4] },
};
