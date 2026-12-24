# Amira's Market Run — Pack & Deliver Driving Game (Design)

Date: 2026-12-23 · Status: built · Maker: Amira

## Purpose
A full-screen cozy 3D pack-and-deliver game for the Vibes family arcade.
Amira runs the neighborhood depot: pick up three foods from the stalls, drop
them in the magic box, watch it seal itself, grab the sealed box from the
table, carry it to the truck bay, then drive the cherry-red truck through
town to one of three neighborhood shops. Each run takes a different route and
destination. Driving is easy — wide road, forgiving steering, no timer — but
three bumps from moving traffic or roadwork barriers empty your hearts and
send you back to packing. Playable with keyboard + mouse and with touch
(iPad / phone); runs standalone and inside the portal's iframe overlay.

## Layout
```
games/amiras-market-run/
  index.html            # importmap → vendored three; no build step; file:// guard
  vendor/three/         # three r160 (three.module.js, locally vendored)
  src/
    config.js           # layout constants, route, hazards, storage keys
    orders.js           # food catalogue + seeded order generator
    route.js            # polyline route, arc-length sampling, lane poses
    drive-sim.js        # pure XZ truck physics (no three.js)
    audio.js            # procedural WebAudio SFX, engine hum, music loop
    hud.js              # DOM HUD, overlays, touch controls, toasts
    main.js             # renderer, camera rig, input, flow state machines
    art/
      kit.js            # shared materials, geometry helpers, static baking
      foods.js          # procedural food meshes
      actors.js         # Amira, magic box, truck, traffic cars, barriers
      depot.js          # depot yard, stalls, table, truck bay
      town.js           # three branch roads, village, three shops, sky, drop zones
      fx.js             # pooled sparkles, confetti, puffs, rings
  styles/main.css
  tests/                # node --test: orders, route, drive-sim
  package.json          # {"type":"module"} for tests
```
Purely procedural art (no downloaded models/textures/fonts). Self-contained
like Purrfect Stack and SoundBlocks.

## The packing loop (pack phase)
- Third-person follow camera trails behind Amira at a fixed orientation,
  damped and framing the table, stalls and bay ahead of her; FOV widens and
  pulls back for portrait screens.
- Amira walks in screen-aligned directions (W/↑ = away, D/→ = right) at
  ~5 m/s with axis-separated circle-vs-AABB sliding around the table and
  stalls; joystick on touch.
- The order ticket shows three foods (from a catalogue of 8), each waiting
  at its own stall: **Fresh** (west), **Yummy** (north), **Treats** (east).
- One contextual action (`E` / Enter / Space, on-screen button, or click /
  tap the glowing object in the 3D scene):
  1. Near a stall with a needed food → **Pick up {food}**; Amira holds it
     overhead.
  2. Near the box → **Put in box**; the food arcs and drops into an open
     box with hinged flaps, a sparkle burst and a little box kick.
  3. After the third food the box seals itself on the table (flaps close,
     tape strip draws across, sparkles) while Amira is free to keep moving.
  4. **Grab the box** from the table (held overhead), then **Load the
     truck** at the glowing truck bay.
  5. The box arcs onto the truck's cargo anchor, Amira hides, the truck
     pops in (scale-in, horn, sparkles), the camera flies to the chase view,
     and the drive phase begins.

## The drive (drive phase)
- A single seamless town: the depot sits beside the road at the origin; all
  routes share the short drive out of the depot gate, then fork just past it
  into three distinct trips: a winding centre road to Amira's Market, a west
  loop to Maple Bakery, and an east sweep to Sunny Café. Consecutive rounds
  always change destination, route, traffic and barriers.
- Pure XZ physics in `drive-sim.js`:
  - W/↑ gas (top speed ~41 km/h), S/↓ brake then reverse, A/D or ←/→ steer
    (speed-scaled, mirrored in reverse), Space handbrake, R reset truck.
  - Steering is damped and yaw-rate limited; going off the road limits speed
    and shows a warning; ~3.4 s sustained off-road auto-resets to the lane.
  - `nearestOnRoute` finds the closest path point and signed lateral offset;
    the truck is on-road while within the road half-width.
- Truck collider = three circles along its forward axis; hazards are circles.
- Hazards (shown only during the drive):
  - 4 traffic cars looping both lanes in opposite directions at gentle
    speeds, wrapping along the route arc length.
  - 2 roadwork barriers placed on each destination's own branch.
- Each hit costs 1 of 3 hearts, knocks the truck back, drops speed, flashes
  red, shakes the camera, triggers invulnerability (~1.8 s, blinking) and
  gives a friendly toast. At 0 hearts the run fails: a short smoke beat,
  then the **failed** overlay (order number, best streak) with **Start over**
  (new order, same order number, streak reset) or **Main menu**.
- Entering the glowing drop zone in front of the store auto-brakes the
  truck. The box arcs out of the cargo bed to the drop-off point, confetti
  bursts, stars pop (1–3 stars = remaining hearts), streak increments and
  best streak persists in `localStorage` (`amiras-market-run.best`).
- **delivered** overlay: stars, streak, hearts, best, a note, and
  **Next order** (order number +1, keeps streak) / **Main menu**.

## Camera
- Menu: slow front arc orbit around the depot with Amira idling.
- Pack: damped third-person follow view behind Amira, framed on the depot yard.
- Truck spawn: ease-in-out blend from the pack camera to the chase camera,
  FOV to 56°.
- Chase: smoothed spring behind the truck, look-ahead in front, camera shake
  decaying after collisions.
- Delivered / failed: damped slow orbit around the drop zone / truck.

## Audio
All procedural WebAudio (no sample files): click, pickup, pack, seal,
grab, horn, spawn, crash, hurt, deliver, fail, star, unload, step; a gentle
looping music bed outside the drive and an engine hum whose pitch follows
speed during the drive. Unlocked on the first pointer/key gesture (iOS
requirement). Mute toggle in HUD and `M`, persisted as `amiras-market-run.muted`.

## Controls
- Keyboard: WASD/arrows move & steer, `E`/Enter/Space action, Space
  handbrake while driving, `R` reset truck, `P`/Esc pause, `M` mute.
  Overlays: Enter/Space activate Play / Next / Start over; P/Esc resumes.
- Mouse: click glowing stalls / box / truck bay in the 3D scene to act when
  in range (otherwise a "Walk closer!" hint); click HUD buttons.
- Touch (`html.is-touch`): pack = virtual joystick + big yellow action button;
  drive = left/right arrows, Brake, Gas, reset button. Multi-touch hold via
  pointer capture. `viewport-fit=cover`, safe-area insets, DPR capped at 2.
- Pointer events only for unified mouse/pen/touch; no hover-dependent UI.

## Flow & persistence
- `body[data-phase]` ∈ `menu | pack | drive | delivered | failed`.
- Play from menu → fresh order #1, streak 0 (best kept).
- Next order increments the order number and keeps the streak; Start over /
  Retry keep the order number with a fresh order and reset streak; Restart
  order (from pause) keeps order number and streak with a fresh order; Main
  menu resets order #1 / streak 0 (best kept).
- Pause (`P`/Esc/button/visibility change) freezes simulation, releases
  inputs, shows the paused overlay (Resume / Restart order / Main menu).
- Best streak in `localStorage` `amiras-market-run.best`.

## HUD
- Pack: order ticket (chips flip to picked/done), 3-step progress (Pack →
  Load → Deliver), hint bar with icon, contextual action button with key
  badge, toasts, mute & pause.
- Drive: hearts, destination card (store icon, distance to go), speedometer
  in km/h, reset button, touch pedals/arrows, mute & pause, hurt flash.

## Portal integration
Registry entry: slug `amiras-market-run`, title "Amira's Market Run", creator
"Amira", tags `["casual","3d","driving","packing","all-ages"]`, cover
`assets/img/covers/amiras-market-run.jpg` (captured in-game at 1600×900),
url `games/amiras-market-run/index.html`. Portal `EMOJI` fallback: 🧺.

## Testing
- `node --test` in `games/amiras-market-run/` covers order generation,
  route math, and drive physics (acceleration, braking, steering direction,
  handbrake, off-road, reset, hit knockback, dt clamping).
- Browser smoke tests via headless Chromium cover the full pack → seal →
  grab → bay → spawn → drive → hit → fail → retry → deliver → next loop,
  pause, mute, touch controls and a 390×844 mobile viewport.
- Debug handle: `window.__amira` exposes state, sim, depot, HUD, actions and
  camera for automated checks and screenshots.

## Credit
Made for Amira ♥
