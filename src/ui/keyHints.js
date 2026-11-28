// What to press, per input mode. The HUD, hint line, toasts and Controls screen all read
// from here, so on-screen prompts always show the button that actually works right now.

export const KEY_HINTS = {
  keyboard: { drive: 'WASD', drift: 'SPACE', boost: 'SHIFT', fire: 'CLICK', use: 'R', prev: 'Q', next: 'E', ultimate: 'F', pause: 'ESC' },
  gamepad: { drive: 'L-STICK', drift: 'A', boost: 'X', fire: 'RB', use: 'LB', prev: '◀', next: '▶', ultimate: 'Y', pause: 'START' },
  touch: { drive: 'STICK', drift: 'DRIFT', boost: 'BOOST', fire: 'FIRE', use: 'USE', prev: '◀', next: '▶', ultimate: 'ULT', pause: 'II' },
};

export const keyFor = (mode, action) => (KEY_HINTS[mode] || KEY_HINTS.keyboard)[action];

/** Verb for prompts: "press R" / "tap USE". */
export const pressFor = (mode, action) => `${mode === 'touch' ? 'tap' : 'press'} ${keyFor(mode, action)}`;

/** One-line cheat sheet shown at the start of a match. */
export function hintLine(mode) {
  const k = KEY_HINTS[mode] || KEY_HINTS.keyboard;
  return `${k.drive} drive · ${k.drift} drift · ${k.boost} boost · ${k.fire} guns · ${k.use} use item · ${k.prev}/${k.next} switch · ${k.ultimate} ultimate`;
}
