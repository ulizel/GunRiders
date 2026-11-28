# GUNRIDERS

Top-down vehicular combat in stylized low-poly 3D. Drive, drift, boost, and blow things up.
Runs in the browser on desktop and mobile — no build step, no install.

> Nine years after the Blackout, one reactor still hums: the Lantern, deep in Meridian Dam.
> Its keepers, the Lamplighters, sell its current through the **Ashline** — a circuit of ruined
> arenas where towns send their riders to fight. Win the season and your town burns bright for a year.

## Play

Open `index.html` through any static web server:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000. (Opening the file directly with `file://` won't work — ES modules need HTTP.)

**GitHub Pages:** live at https://ulizel.github.io/GunRiders/. `.github/workflows/pages.yml` deploys on every
push (Pages source: GitHub Actions). Everything, including Three.js, is vendored in the repo, so the game has
no runtime CDN dependencies.

### Controls

| Action        | Keyboard / mouse    | Gamepad          | Touch                         |
|---------------|---------------------|------------------|-------------------------------|
| Drive         | WASD                | RT / LT, L-stick | Stick: point where to go      |
| Drift / pivot | Space               | A                | DRIFT (auto on sharp turns)   |
| Boost         | Shift               | X                | BOOST                         |
| Guns          | Left click          | RB               | FIRE                          |
| Fire weapon   | C / R / right click | LB               | WEAPON                        |
| Switch weapon | Q / E / mouse wheel | B                | ⟳                             |
| Shield        | 1                   | D-pad ▲          | shield icon                   |
| Freeze        | 2                   | D-pad ◀          | snowflake icon                |
| Jump          | 3                   | D-pad ▼          | chevron icon                  |
| Mine          | 4                   | D-pad ▶          | mine icon                     |
| Ultimate      | F                   | Y                | ULT                           |
| Pause         | Esc                 | Start            | II                            |

**Weapons and moves are separate.** Pickup weapons (Seekers, Power, Ricochet) form a small list you
cycle with Q/E and fire with C (or R / right click); a weapon you pick up is selected automatically. The four energy moves
each have their own button and fire instantly, so an emergency Shield is always one press away. Move
tiles light up when you can afford them and fill as energy returns. The HUD always shows the key for
every action in the notation of the input you're using.

Handbrake + steer at speed is the fastest way to turn (a 180° in about a second); at low speed it pivots on the spot.
Drifting refills boost and a committed drift gives a speed kick on exit. Energy refills over time.

## Current content

- **EMBERJACK** (Rook Calloway, "The Stoker", from Cinderhalt) — heavy, torquey, loves a long slide.
  Twin autocannons with a heat gauge; ultimate **Ember Barrage** lobs a volley of slag shells that burst into fire.
- **The Proving Pit** (Cinderhalt Foundry, 120 m) — compact arena with a central crucible, cycling floor
  fire-vents, launch ramps, explosive drums, smashable crates and concrete barriers, ringed by the city.
- **Cinderhalt Downtown** (6 x 6 blocks, ~336 m) — big street grid with open parks (hedge cover, ramps),
  maze districts of narrow passages, barrier chokepoints, alleys through every block, parking lots full of
  explosive wrecks, foundry yards with vents and the relay-pylon plaza.
- **The Ashline Dunes** (~420 m) — open desert on a heightfield: rolling hills, dune fields, a flat salt pan
  for high-speed fights, rock clusters for cover, wrecked trucks with fuel drums, gas vents, a water tower.
- **Moods** — every arena can be played in neutral *Daylight* or at *Night Shift* (lamp pools,
  headlights). Chosen on the title screen.
- **Last Rider Standing** — free-for-all: every sentry drone rides for itself, so drones fight each other
  as well as you. You have 3 lives, each drone 2. Outlast everyone to win; results screen with rematch.
- **Pickup weapons** (inventory, cycle, lock-on reticle): Seeker (homing), Power Missile (heavy, unguided),
  Ricochet (bounces off walls, harder with each bounce).
- **Energy moves** (one regenerating bar, every rider): Freeze bolt, Shield, Jump, rear Mine.
- **Ultimate (F):** Emberjack's Ember Barrage, a five-shell mortar volley onto the nearest rivals. Charges from
  damage dealt, wrecks, drifting and slowly over time.
- **Bots** play fair: they only know about enemies they can see (range + line of sight through buildings,
  rocks and dunes) or that shot them, remember a last-seen spot briefly, and pick targets by distance,
  health and threat. They attack with flanking, hunt, retreat when hurt, seek pickups and patrol, each with
  its own personality and reaction time.
- **HUD:** item carousel with icons (previous / current / next), status bars over every car that flare on
  change, off-screen arrows and radar dots only for enemies within 55 m. Fights between other riders beyond
  that range show as a pulsing ring over the rough area on the minimap, fading a few seconds after they stop.
  When only one rival remains, it is always shown on the minimap (with a pulse) wherever it is.
- **Combat feel:** floating combat words (shuffled, rate-limited), item-switch tag above your car, hit
  feedback scaled by severity (flash, directional sparks, body chips, sound, body jolt, camera shake).
- Pickups (labelled in the world): Repair, Volt Cell (boost + energy refill), the three weapons.

## Multiplayer (early: rooms + host-authoritative play)

Private rooms for up to 4 riders, host-authoritative over WebRTC, with **no accounts or servers to run**:
PeerJS's free public cloud introduces the browsers (`0.peerjs.com`) and provides a free TURN relay for networks
that block direct links. Open MULTIPLAYER → CREATE ROOM, share the 5-letter code or invite link, others JOIN.
Game data then flows peer-to-peer. PeerJS is bundled in `vendor/peerjs/` and, like all of `src/net/`, is
loaded only when the MULTIPLAYER screen is opened.

The host picks the arena on the title screen, opens MULTIPLAYER → CREATE ROOM, and presses START MATCH once
riders have joined (bots optionally fill the rest). Guests send inputs; the host runs the match and streams state.
Guests predict their own car locally (instant response) and reconcile with the host; REMATCH on the results screen restarts with the same room.

Connection troubleshooting: open [`net-test.html`](https://ulizel.github.io/GunRiders/net-test.html) on each device
(*Check network*, then *Host* / *Join*) — it logs every step and the exact error.

Testing hooks: `?relay=1` forces connections through the TURN relay (the room list shows *local / direct /
relay* per link); `?peer=localhost:9000` uses a local PeerServer (`npx peer --port 9000`) instead of the cloud.

## Architecture

Plain ES modules, no bundler. Vendored (minified once, MIT-licensed) and wired through the import map in
`index.html`:

| Library | Version | Used for |
|---|---|---|
| three.js | r187 | rendering, native lighting (shadowed sun, hemisphere, PMREM environment, spot + point lights) |
| postprocessing (pmndrs) | 6.39.6 | one merged effect pass: bloom (mipmap), chromatic hit pulse, grade, Neutral tone mapping, vignette |
| three.quarks + quarks.core | 0.18.0 | batched particle VFX: stretched sparks, flipbook fire, smoke, embers, flashes, ribbon trails |

Quality presets (`src/config.js`) scale all of it: *low* renders directly with Three's own Neutral tone mapping
(no post, no shadows, no env map, no dynamic lights); *medium* (phone default) adds post, bloom, shadows and
IBL; *high* adds 4× MSAA, grain and full-res shadows. Auto mode steps down if frames get slow.

*Ultra* is opt-in only (Settings → Graphics; never chosen by Auto). It lives in `src/ultra/` and is imported
only when selected: SSAO contact shading, a 4096 shadow map over a wider area, clearcoat car paint, heat
shimmer around explosions/fire/boost exhaust, radial blur while boosting, SMAA, richer bloom and longer-lasting
skid marks, scorches and debris. Leaving Ultra removes its passes and restores everything it touched.
Unsupported GPUs, shader failures or slow frames drop it to High with an on-screen notice.

```
src/
  main.js               boot + WebGL check
  config.js             global tunables, quality presets, settings persistence
  game/Game.js          systems owner, fixed-tick simulation, render loop, gameplay authority
  game/Match.js         mode rules: player slots, lives, eliminations, spawns, results
  ultra/                opt-in Ultra graphics extension (lazy-loaded): Ultra, HeatBlurEffect
  net/                  multiplayer (lazy-loaded): Session (PeerJS rooms + WebRTC links), NetMenu, protocol limits
  core/                 Renderer (lights, IBL, post stack, moods, auto quality), GradeEffect,
                        CameraRig, Input, Audio (synth), events
  physics/              VehicleBody (arcade dynamics), collision primitives, impulse contacts
  entities/             Vehicle (body + procedural model + weapons + health), rimLight (fresnel rim shader)
  controllers/          LocalController (this device's input), BotController (AI)
  vehicles/             vehicle definitions (stats, handling, model builder) + registry
  weapons/              Autocannon, EmberBarrage (ultimate), Arsenal, EnergyMoves, Loadout (weapon cycle + move buttons), Projectiles
  arenas/               arena definitions (layout, floor painter, landmarks), shared moods + registry
  world/                Arena builder, Terrain (heightfield), Buildings (merged city blocks), Props, Hazards, Pickups
  fx/                   VFX (three.quarks presets), Effects facade (recipes: explosion, sparks, ...),
                        Debris, SkidMarks, Decals, Lightmaps (fake headlights / lamp pools), Weather (haze)
  ui/                   HUD, Minimap, CombatText (floating words), Menu, TouchControls, keyHints, icons (SVG)
  story/lore.js         shared world text
```

### Adding content

- **Vehicle:** copy `src/vehicles/emberjack.js`, change stats/physics/model/mounts and `weapons.special`,
  then register it in `src/vehicles/index.js` (and `PLAYABLE`).
- **Signature weapon:** add a class to `src/weapons/` with `update(dt, pressed, game)` and a static `def`,
  register it in `src/weapons/index.js`.
- **Arena:** copy `src/arenas/provingPit.js`, `downtown.js` or `desert.js` (optional `terrain: { size, res, height(x, z) }`) (ramps, blocks, pillars, buildings, props,
  hazards, pickups, lamps, spawns, optional `nav` street nodes for bots, `paintGround`, `decorate`) and
  register it in `src/arenas/index.js` (+ `ARENA_ORDER`).
- **Colors:** environment base colors live in `src/arenas/urbanPalette.js` (asphalt, sidewalks, walls,
  accents, windows, markings, vegetation). Hierarchy: environment muted < decorative props < pickups and
  hazards (bright, color-coded) < vehicles (vivid). Vehicle liveries are in `src/game/Match.js` and the
  vehicle definition.
- **Mood:** add a preset to `src/arenas/moods.js` (lights, fog, grade, lamps/windows/headlights, haze)
  and reference it from an arena's `moods`.
- **Pickup weapon:** add an entry to `ARSENAL` in `src/weapons/Arsenal.js` (+ a projectile kind in
  `Projectiles.js` if it flies differently); its pickup is generated automatically.
- **Energy move:** add to `MOVES` in `src/weapons/EnergyMoves.js`; it joins the item list automatically.
- **Ultimate:** a class with `update(dt, pressed, game)`, `charge`, `ready`, `addCharge()` (see
  `EmberBarrage.js`), referenced by a vehicle definition's `weapons.ultimate`.
- **Key prompts:** `src/ui/keyHints.js` is the single source of what each action is bound to.
- **Pickup:** add an entry to `PICKUP_TYPES` in `src/world/Pickups.js`.
- **Particle effect:** add a preset with `define()` in `src/fx/VFX.js` (texture, render mode, behaviors), then
  a recipe method in `src/fx/Effects.js`. Gameplay code only ever calls Effects recipes.

### Multiplayer-ready design (networking not implemented yet)

The plan is peer-to-peer over WebRTC with one player as the **authoritative host**, which keeps the game
compatible with static hosting (only a small signaling step is needed to connect peers).

What's already in place:

- **Controllers drive vehicles.** Every vehicle is driven by a controller that fills the same control intent
  (`throttle, steer, handbrake, boost, fire, special, rocket`). A future `RemoteController` would fill it from
  input packets received from a peer; the host simulates everyone with identical physics.
- **Fixed 60 Hz simulation tick** (`Game.tick`), separate from rendering (vehicles are interpolated between
  ticks). The host runs `tick()` unchanged; clients would skip it and apply snapshots instead.
- **Single authority path.** Damage, wrecks, explosions, pickups and scoring only happen inside the tick via
  `Game.damage / explode / wreck`, `Pickups`, and `Match`, and are announced on the event bus — the natural
  set of messages for a host to broadcast.
- **Stable ids + snapshots.** Vehicles have stable `id`s and `Vehicle.snapshot()` returns compact state for
  host → client sync.
- **Slots, not "player vs enemies".** `Match` manages player slots (`human` flag + controller), so remote
  riders join as additional slots on their own teams.
