// What to press, per input mode. The HUD, hint line, toasts and Controls screen all read
// from here, so on-screen prompts always show the button that actually works right now.

export const KEY_HINTS = {
  keyboard: { drive: 'WASD', drift: 'SPACE', boost: 'SHIFT', fire: 'CLICK', use: 'C', prev: 'Q', next: 'E', ultimate: 'F', pause: 'ESC',
    shield: '1', freeze: '2', jump: '3', mine: '4' },
  gamepad: { drive: 'L-STICK', drift: 'A', boost: 'X', fire: 'RB', use: 'LB', prev: '', next: 'B', ultimate: 'Y', pause: 'START',
    shield: '▲', freeze: '◀', jump: '▼', mine: '▶' },
  touch: { drive: 'STICK', drift: 'DRIFT', boost: 'BOOST', fire: 'FIRE', use: 'WEAPON', prev: '', next: '⟳', ultimate: 'ULT', pause: 'II',
    shield: '', freeze: '', jump: '', mine: '' },
};

export const keyFor = (mode, action) => (KEY_HINTS[mode] || KEY_HINTS.keyboard)[action];

/** Verb for prompts: "press R" / "tap WEAPON". */
export const pressFor = (mode, action) => `${mode === 'touch' ? 'tap' : 'press'} ${keyFor(mode, action)}`;

/** One-line cheat sheet shown at the start of a match. */
export function hintLine(mode) {
  const k = KEY_HINTS[mode] || KEY_HINTS.keyboard;
  const sw = [k.prev, k.next].filter(Boolean).join('/');
  const moves = mode === 'keyboard' ? '1–4 moves' : mode === 'gamepad' ? 'D-pad moves' : 'icons = moves';
  return `${k.drift} drift · ${k.boost} boost · ${k.fire} guns · ${k.use} weapon · ${sw} switch · ${moves} · ${k.ultimate} ultimate`;
}
