// Wire encoding limits for snapshots (used from Phase 2). Positions travel as int16 at
// 1/POS_SCALE m, so the playable area must stay within ±32767 / POS_SCALE meters.
// checkArena() is run by the test suite against every arena (largest today: the desert).

export const POS_SCALE = 100;            // 1 cm steps  -> ±327.67 m
export const VEL_SCALE = 100;            // 1 cm/s      -> ±327.67 m/s
export const ANGLE_STEPS = 65536;        // heading: 0.0055° per step
export const INT16_MAX = 32767;

export const posRange = () => INT16_MAX / POS_SCALE;

/** { ok, need, range } for an arena: horizontal half-size and highest ground + jump headroom. */
export function checkArena(arena, jumpHeadroom = 40) {
  let maxY = 0;
  if (arena.terrain) for (const h of arena.terrain.h) if (h > maxY) maxY = h;
  const need = Math.max(arena.half + 5, maxY + jumpHeadroom);
  return { ok: need < posRange(), need: Math.round(need), range: posRange(), half: arena.half, maxGround: +maxY.toFixed(1) };
}
