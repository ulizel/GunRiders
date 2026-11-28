// Tiny inline SVG icons for items (24x24, drawn with currentColor so CSS sets the color).
// No image files: each icon is a few path commands, cheap to render on phones.

const svg = (body) => `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  // homing rocket with a curved trail
  seekers: svg('<path d="M14 4l6 0 0 6-8 8-6-6z" fill="currentColor" fill-opacity=".25"/><path d="M14 10l-2 2"/><path d="M7 14l-3 1-1 5 5-1 1-3"/>'),
  // heavy missile: long body, big fins
  power: svg('<path d="M12 2c3 3 3 8 3 12h-6c0-4 0-9 3-12z" fill="currentColor" fill-opacity=".3"/><path d="M9 14l-3 4h12l-3-4"/><path d="M12 19v3"/>'),
  // disc bouncing off a wall
  ricochet: svg('<circle cx="15" cy="15" r="4" fill="currentColor" fill-opacity=".3"/><path d="M3 21V3"/><path d="M11 12L3 8l6-5"/>'),
  // snowflake
  freeze: svg('<path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2"/>'),
  // shield
  shield: svg('<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="currentColor" fill-opacity=".25"/><path d="M9 12l2 2 4-4"/>'),
  // double up chevron
  jump: svg('<path d="M6 13l6-6 6 6"/><path d="M6 19l6-6 6 6"/>'),
  // spiked mine
  mine: svg('<circle cx="12" cy="12" r="5" fill="currentColor" fill-opacity=".3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
};

export const iconFor = (id) => ICONS[id] || '';
