// Shared lighting presets ("moods"). Arenas reference these and may override fields.
// lamps / windows / headlights scale the fake light decals and window glow; haze tints the low fog banks.

// Neutral daylight: white sun, slightly cool sky fill, soft defined shadows, no tint.
export const DAY = {
  label: 'DAYLIGHT',
  sky: 0xcfdff2, groundLight: 0x5f6468, hemiIntensity: 0.85,
  sun: 0xfff5e8, sunIntensity: 2.15, sunDir: [-0.5, 1, 0.38],
  fog: 0xbcc6d0, fogNear: 90, fogFar: 230, outerGround: 0x6f7780, exposure: 0.95,
  grade: { lift: [0, 0, 0], gain: [1, 1, 1.02], saturation: 1.04, contrast: 1.1, vignette: 0.22 },
  env: 0.5, headlightIntensity: 0, rim: { color: 0xffffff, strength: 0.1 },
  lamps: 0, windows: 0, headlights: 0.05,
  haze: null, // clean daylight: no ground haze
};

export const NIGHT = {
  label: 'NIGHT SHIFT',
  sky: 0x6a82b8, groundLight: 0x1a1e2c, hemiIntensity: 0.95,
  sun: 0xa8bcff, sunIntensity: 0.9, sunDir: [0.35, 1, 0.5],
  fog: 0x111829, fogNear: 60, fogFar: 160, outerGround: 0x0c0f18, exposure: 1.3,
  grade: { lift: [0.0, 0.003, 0.012], gain: [0.96, 1.0, 1.1], saturation: 1.05, contrast: 1.15, vignette: 0.5 },
  env: 0.25, headlightIntensity: 90, rim: { color: 0x8fb8ff, strength: 0.7 },
  lamps: 1, windows: 1.5, headlights: 0.55,
  haze: { color: 0x1c2640, alpha: 0.07, wind: [1.2, 0.4] },
};
