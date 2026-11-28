// EMBERJACK — a furnace-tender truck welded onto a dead muscle coupe.
// Heavy, torquey, wide-sliding. Signature: the Ember Mortar.

import * as THREE from 'three';
import { mat, glow, taperBox, part, box, tubeZ, wheel } from './parts.js';

export default {
  id: 'emberjack',
  name: 'EMBERJACK',
  driver: {
    name: 'Rook Calloway',
    alias: 'The Stoker',
    from: 'Cinderhalt',
    bio: 'Fed the Cinderhalt blast furnaces for eleven years until the grid died and the fires went out. Rook built the Emberjack from a furnace-tender rig and the shell of a coupe nobody missed. Rides for one reason: get the Lantern\'s current flowing back into the foundry, so the town can work again.',
  },
  tagline: 'Heavy hitter. Loves a long slide.',
  stats: { speed: 3, armor: 4, handling: 3, firepower: 4 }, // 1..5 for menus
  health: 150,
  palette: { body: 0xf45126, trim: 0x1b1d21, accent: 0x1b1d21, metal: 0xc9ced4, glow: 0xff8a3a, glass: 0x0f141b },
  physics: {
    mass: 1500,
    length: 4.3,
    width: 2.2,
    topSpeed: 30,         // a touch slower: more deliberate, tactical fights
    boostSpeed: 41,
    accel: 27,
    boostAccel: 20,
    boostDuration: 2.6,  // seconds of continuous boost from a full meter
    boostRegen: 0.06,
    reverseSpeed: 13,
    reverseAccel: 20,
    brake: 50,
    coastDecel: 5,
    handbrakeDecel: 7,
    drag: 0.0012,
    grip: 9,
    driftGrip: 3.2,       // velocity carves around with the nose: tight arcs
    driftSpeedKeep: 0.6,
    driftSteerMult: 1.9,
    driftMinSpeed: 8,
    driftMaxSlip: 1.15,   // radians (~66°)
    driftThrottle: 0.6,   // throttle share while sliding
    driftResponseMult: 1.6,
    driftExitKick: 5,     // m/s added when a committed drift ends
    pivotThrottle: 0.25,
    pivotSteerMult: 1.55,
    driftBoostGain: 0.32,
    steerRate: 2.7,
    steerFullSpeed: 7,
    highSpeedSteerLoss: 0.3,
    steerResponse: 11,
    maxStep: 0.6,
  },
  weapons: {
    primary: 'autocannon',
    ultimate: 'emberBarrage',
  },
  // Local mount points (x, y, z), +Z forward
  mounts: {
    guns: [[-0.62, 1.22, 2.0], [0.62, 1.22, 2.0]],
    special: [0, 2.15, -0.55],
    exhaust: [[-0.55, 0.62, -2.2], [0.55, 0.62, -2.2]],
    smoke: [0, 1.4, 1.2],
  },
  wheels: [
    // x, z, radius, width, steers
    [-1.02, 1.38, 0.48, 0.42, true],
    [1.02, 1.38, 0.48, 0.42, true],
    [-1.05, -1.32, 0.58, 0.55, false],
    [1.05, -1.32, 0.58, 0.55, false],
  ],

  /** Build the visual model. Returns the parts the Vehicle animates. */
  build(palette) {
    const P = { ...this.palette, ...palette };
    // Paint: base colors are slightly darkened so sun-facing panels land on the intended hue
    // instead of washing out in tone mapping; low env reflection keeps them saturated.
    const body = mat(P.body, { roughness: 0.5, metalness: 0.05, envMapIntensity: 0.55 });
    body.color.multiplyScalar(0.8);   // rich, saturated paint
    const trim = mat(P.trim, { roughness: 0.65, metalness: 0.15 });
    const metal = mat(P.metal, { roughness: 0.22, metalness: 0.92 }); // chrome details catch the sky
    const accent = mat(P.accent, { roughness: 0.35, metalness: 0.05 });
    const glass = mat(P.glass, { roughness: 0.08, metalness: 0.5 });
    const hot = glow(P.glow, 3);
    const head = glow(0xfff0c0, 2.2);
    const tail = glow(0xff2a1a, 1.2);

    const root = new THREE.Group();
    const chassis = new THREE.Group(); // pitches/rolls with suspension
    root.add(chassis);

    // Lower frame and skirt
    part(chassis, taperBox(2.1, 0.45, 4.3, 0.98, 0.97), trim, 0, 0.62, 0);
    // Main body shell: long hood, chopped tail
    part(chassis, taperBox(2.04, 0.5, 4.05, 0.92, 0.9, 0.08), body, 0, 1.05, 0.0);
    // Cabin (chopped roof, raked glass)
    part(chassis, taperBox(1.62, 0.55, 1.75, 0.82, 0.62, -0.12), glass, 0, 1.55, -0.45);
    part(chassis, new THREE.BoxGeometry(1.32, 0.09, 0.95), body, 0, 1.86, -0.55);
    // Hood blower with a furnace-glow intake
    box(chassis, 0.72, 0.32, 0.9, metal, 0, 1.45, 0.95);
    box(chassis, 0.5, 0.08, 0.6, hot, 0, 1.64, 0.95, false);
    // Accent stripe down the hood
    box(chassis, 0.24, 0.03, 1.55, accent, -0.5, 1.31, 1.15, false);
    box(chassis, 0.24, 0.03, 1.55, accent, 0.5, 1.31, 1.15, false);
    // Plow-style ram bar
    part(chassis, taperBox(2.3, 0.42, 0.3, 1, 0.5, 0.06), metal, 0, 0.6, 2.25);
    for (const x of [-0.7, 0, 0.7]) box(chassis, 0.12, 0.45, 0.18, trim, x, 0.95, 2.2);
    // Fenders over the fat rear tires
    box(chassis, 0.35, 0.3, 1.25, body, -1.07, 1.0, -1.32);
    box(chassis, 0.35, 0.3, 1.25, body, 1.07, 1.0, -1.32);
    // Side exhaust pipes
    tubeZ(chassis, 0.1, 2.1, metal, -1.15, 0.58, -0.2);
    tubeZ(chassis, 0.1, 2.1, metal, 1.15, 0.58, -0.2);
    tubeZ(chassis, 0.13, 0.3, trim, -0.55, 0.62, -2.15);
    tubeZ(chassis, 0.13, 0.3, trim, 0.55, 0.62, -2.15);
    // Twin autocannons on hood shoulders
    for (const x of [-0.62, 0.62]) {
      box(chassis, 0.3, 0.22, 0.6, trim, x, 1.25, 1.35);
      tubeZ(chassis, 0.08, 0.95, metal, x, 1.22, 1.85, 6);
    }
    // Roof mortar: stubby tube angled up/back with a glowing bore
    const mortar = new THREE.Group();
    mortar.position.set(0, 1.95, -0.75);
    mortar.rotation.x = -0.55;
    chassis.add(mortar);
    tubeZ(mortar, 0.27, 0.9, trim, 0, 0, 0.1, 8, true);
    tubeZ(mortar, 0.31, 0.16, metal, 0, 0, 0.5, 8);
    part(mortar, new THREE.CircleGeometry(0.2, 8), hot, 0, 0, 0.59, false);
    box(chassis, 0.6, 0.18, 0.7, metal, 0, 1.92, -0.8);
    // Lights
    box(chassis, 0.36, 0.14, 0.05, head, -0.68, 1.02, 2.04, false);
    box(chassis, 0.36, 0.14, 0.05, head, 0.68, 1.02, 2.04, false);
    const tails = [box(chassis, 0.45, 0.12, 0.05, tail, -0.66, 1.07, -2.03, false), box(chassis, 0.45, 0.12, 0.05, tail, 0.66, 1.07, -2.03, false)];

    // Wheels live on the root so they stay planted while the chassis rolls.
    const tireMat = mat(0x16171a, { roughness: 0.95, metalness: 0 });
    const hubMat = mat(P.metal, { roughness: 0.25, metalness: 0.9 });
    const wheels = this.wheels.map(([x, z, r, w, steers]) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, r, z);
      const wh = wheel(r, w, tireMat, hubMat);
      pivot.add(wh);
      root.add(pivot);
      return { pivot, mesh: wh, radius: r, steers, x, z };
    });

    return { root, chassis, wheels, bodyMaterials: [body, accent], tailMaterial: tail, glowMaterial: hot, tails };
  },
};
