# RING RUNNER — module contracts

Everything here is **binding**. Do not invent different signatures, do not
create files outside your assignment, do not edit files owned by another slice.
If a contract is wrong or missing something you need, implement to the contract
anyway and report the gap in your final message.

## Run model

- Vanilla ES modules, **no build step**, no bundler, no package manager.
- Three.js r160 is vendored at `vendor/three/`. Import it as `from 'three'`
  (the import map in `index.html` resolves it) and addons as
  `from 'three/addons/postprocessing/UnrealBloomPass.js'`.
- Served by `./serve.sh` (python http.server). Never use `file://` — ES modules
  are CORS-blocked there.
- Full-screen: the canvas fills the viewport, resized on `window.resize`.

## File ownership

| Slice | Files |
|---|---|
| foundation (already written) | `index.html`, `styles/main.css`, `src/config.js`, `src/main.js`, `serve.sh` |
| S1 core | `src/core/loop.js`, `src/core/input.js`, `src/core/state.js` |
| S2 track | `src/world/track.js`, `src/world/rings.js` |
| S3 ship+camera | `src/world/ship.js`, `src/world/camera.js` |
| S4 rules+audio | `src/systems/scoring.js`, `src/systems/shields.js`, `src/systems/audio.js` |
| S5 visuals | `src/world/starfield.js`, `src/world/nebula.js`, `src/world/effects.js` |
| S6 hud | `src/systems/hud.js` |
| S7 judge | `src/systems/judge.js` |

`src/main.js` is the integration spine and is **already written**. Read it first;
it shows exactly how your module is constructed and called.

## Shared runtime state

`main.js` creates one mutable object and passes it to every `update`. Nobody
except `main.js` may add or remove top-level fields.

```js
state = {
  mode: 'menu',        // 'menu' | 'running' | 'paused' | 'gameover'
  time: 0,             // seconds since page load — use for shader/noise animation
  runTime: 0,          // seconds since the current run started
  dt: 0,               // this frame's delta, seconds (clamped)

  ship: {
    position: Vector3, // world space
    forward:  Vector3, // unit, direction of travel
    up:       Vector3, // unit, perpendicular to forward
    right:    Vector3, // unit, = forward × up
    speed:    0,       // scalar, world units / second
    roll:     0,       // radians, VISUAL bank only — never affects flight
    velocity: Vector3, // = forward × speed
  },

  input: { steerX: 0, steerY: 0, boost: false },  // written by core/input.js

  rings: { active: [], next: null, index: 0 },    // written by world/track.js

  run: {
    score: 0, best: 0, combo: 0, bestCombo: 0,
    shields: 3, perfects: 0, passes: 0, clips: 0, misses: 0,
    invulnUntil: 0,      // state.time value until which hits are ignored
  },
}
```

### Ring object

Created and owned by `world/track.js`:

```js
{
  index: 0,                 // monotonically increasing, starts at 0
  position: Vector3,        // ring centre, world space
  normal: Vector3,          // unit vector, the direction you fly THROUGH it
  radius: number,           // inner radius of the ring band
  mesh: Object3D,           // added to the scene by rings.js
  status: 'pending',        // 'pending' | 'passed' | 'missed'
  judged: false,            // true once judge.js has ruled on it
}
```

### Judgement object

Produced by `systems/judge.js`, consumed by `main.js`:

```js
{
  tier: 'perfect' | 'clean' | 'clip' | 'miss',
  ring,                     // the Ring that was judged
  radialDistance: number,   // distance from ring centre at the crossing point
  accuracy: number,         // 0..1, 1 = dead centre. 0 for 'miss'
  crossPoint: Vector3,      // world position where the ship crossed the plane
}
```

Tier rules (see `CONFIG.pass`):

| tier | condition | consequence |
|---|---|---|
| `perfect` | `r <= radius * perfectFraction` | full points + `perfectBonus`, combo +1 |
| `clean` | `r <= radius - ship.radius` | points by accuracy, combo +1 |
| `clip` | `radius - ship.radius < r <= radius` | hull touched the band: 25% points, combo reset, one shield |
| `miss` | `r > radius` | no points, combo reset, one shield |

## Module signatures

### `src/core/loop.js`
```js
export function createLoop({ onFrame }) -> { start(), stop(), isRunning() }
```
`onFrame(dt, elapsed)` — `dt` in seconds, already clamped to a max of `1/20`
so an alt-tab stall cannot teleport the ship. Uses `requestAnimationFrame`.
`elapsed` is seconds since `start()`.

### `src/core/input.js`
```js
export function createInput(canvas) -> {
  state: { steerX, steerY, boost },   // live, read by main.js each frame
  update(),                            // call ONCE per frame, before systems
  isDown(action),                      // 'boost' | 'pause' | 'restart' | 'mute'
  consumePress(action),                // -> boolean, edge-triggered, clears on read
  dispose(),
}
```
- **Sign convention: `steerX` positive = turn right. `steerY` positive = turn UP.**
  Mouse Y grows downward, so `input.js` MUST negate it. Do not leave this to
  the caller.
- Mouse: while the pointer is over the canvas, deflection is
  `(pointerNdc - centre) * CONFIG.ship.mouseSensitivity`, clamped to [-1,1].
  Recenter-on-click is NOT used; absolute pointer position steers.
- Keys: `WASD` + arrows both steer. `Shift` = boost. `P` or `Escape` = pause.
  `R` = restart. `M` = mute.
- Smooth raw input toward the target with `CONFIG.ship.steerResponse` so key
  taps ramp instead of snapping. Apply `steerDeadZone`.
- `dispose()` removes every listener. No leaks on restart.

### `src/core/state.js`
```js
export function createState() -> state          // the object above, fully built
export function resetRun(state) -> void          // zero run.*, keep ship/rings refs
```
Owns nothing else. `main.js` calls `resetRun` on every new run.

### `src/world/rings.js`
```js
export function createRingFactory(scene) -> {
  acquire(index, position, normal, radius) -> Ring,  // pooled, visible, in scene
  release(ring),                                     // hide + return to pool
  animate(ring, dt, state),                          // spin/pulse; cheap
  releaseAll(),
  dispose(),
}
```
- **Pool, never allocate per ring.** Pre-warm `CONFIG.track.ringCount` rings.
- Ring visual: a torus plus an inner glowing disc/shockwave so the hole reads
  clearly at distance. Next-up ring must be visually distinct (brighter /
  different hue) — `main.js` sets `ring.mesh.userData.isNext = true`.
- Emissive materials so bloom picks them up. Colour by tier is NOT your job.

### `src/world/track.js`
```js
export function createTrack(scene, ringFactory) -> {
  reset(),                        // clear pool, generate the opening window
  update(dt, state),              // recycle + extend + animate; advances state.rings
  dispose(),
}
```
- Endless procedural path. Keep a cursor `{ position, direction }`. Per new
  ring: advance `position += direction * spacing`, then rotate `direction` by a
  random turn clamped to `CONFIG.track.maxTurnPerRingDeg`, smoothed by
  `turnSmoothness`, split between yaw and pitch by `verticalBias`.
- `spacing`/`radius`/turn magnitude scale with a difficulty ramp driven by
  `state.runTime` (see `CONFIG.track.difficultyRamp`, capped at `difficultyMax`).
- Window: keep `CONFIG.track.ringCount` rings alive around
  `state.rings.index`. When a ring's `status !== 'pending'` AND it is more than
  `CONFIG.track.recycleBehind` rings behind the head, `release()` it and spawn a
  replacement at the far end. `state.rings.index` advances to the first ring
  whose `status === 'pending'`.
- `state.rings.next` is always the lowest-index pending ring, or `null`.
- Never let the ship outrun generation: the window is ~11000 units deep, far
  beyond `maxSpeed`.

### `src/world/ship.js`
```js
export function createShip(scene) -> {
  group: Object3D,                       // the visible ship, added to scene
  reset(startPosition, startDirection),  // place at start, zero speed
  update(dt, state),                     // writes state.ship.* and moves group
  dispose(),
}
```
- Writes `state.ship.{position, forward, up, right, speed, roll, velocity}`.
  `main.js` reads them; nothing else writes them.
- Speed: target = `baseSpeed * (boost ? boostMultiplier : 1)`, ramped by
  `accelerate`/`decelerate`, clamped to `maxSpeed`. `main.js` may lower
  `state.ship.speed` directly after a hit (see `CONFIG.run.*Slowdown`) — do not
  fight it; just ramp back toward target.
- Steering, exactly (THREE is right-handed):
  ```js
  forward.applyAxisAngle(right,  steerY * turnRate * dt);  // steerY>0 => nose up
  forward.applyAxisAngle(up,    -steerX * turnRate * dt);  // steerX>0 => nose right
  forward.normalize();
  up.applyAxisAngle(same two axes, same angles);
  up.addScaledVector(forward, -up.dot(forward)).normalize(); // re-orthogonalise
  right.crossVectors(forward, up);
  ```
- `roll` is visual only: ease toward `-steerX * maxRoll`. Apply it to the mesh,
  never to `forward`.
- Ring assist: if `state.rings.next` exists, is within `assistRange`, and the
  angle from `forward` to the ring centre is under `assistConeDeg`, add
  `assistStrength` of that direction into the steer vector before clamping.
  This is an arcade aid, not autopilot — it must never override a held input.
- `autoLevel`: gently decay roll toward 0 when there is no lateral steer.
- Ship model: procedural geometry only (no external assets). Should read as a
  fast interceptor from behind: fuselage, wings, engine glow. Engine glow
  brightness should scale with `state.ship.speed`.

### `src/world/camera.js`
```js
export function createCamera() -> {
  camera: PerspectiveCamera,
  reset(),
  update(dt, state),          // chase cam; writes camera.position/quaternion/fov
  shake(amount),              // add trauma; decays by CONFIG.camera.shakeDecay
  resize(aspect),
  dispose(),
}
```
- Chase: sit `followDistance` behind and `followHeight` above the ship in ship
  space, exponential-smoothed by `positionLerp`/`lookLerp`. Aim at
  `ship.position + forward * lookAhead`.
- FOV eases `fovBase → fovMax` as speed goes `baseSpeed → maxSpeed`.
- Apply `roll * rollFactor` to the camera's up vector so banking is felt.
- Shake = decaying random offset (trauma model), applied after smoothing.

### `src/systems/scoring.js`
```js
export function computePassScore(judgement, { speed, combo }) -> {
  points, multiplier, tier, accuracy
}
export function formatScore(n) -> string      // thousand-separated
export function loadBest() -> number          // from localStorage, key CONFIG.run.bestKey
export function saveBest(n) -> void
```
Pure functions — no THREE, no DOM, no side effects except the two localStorage
helpers. `multiplier = 1 + min(combo, comboMax) * comboStep`.
Speed bonus = `clamp(speed / speedScoreRef, 1, speedScoreMax)`.
Accuracy curve must give a dead-centre pass roughly `cleanBase + perfectBonus`
at 1x and a grazing clean pass a small amount — never zero for a legal pass.

### `src/systems/shields.js`
```js
export function createShields() -> {
  reset(),
  hit(amount) -> { shields, destroyed: boolean },  // plain decrement, no invuln check
  canHit(state) -> boolean,
  value(state) -> number,
}
```
`canHit(state)` is the invulnerability gate: `state.time >= state.run.invulnUntil`.
`main.js` calls `canHit` first, then `hit(1)` on `clip`/`miss`, and checks
`destroyed` to end the run. `hit` itself must stay a plain decrement and must
not read `state`.

### `src/systems/audio.js`
```js
export function createAudio() -> {
  unlock(),                    // resume AudioContext; call from a user gesture
  startEngine(), stopEngine(),
  setEngine(speed, boost),     // per frame, cheap — no node churn
  playPass(tier),              // 'perfect' | 'clean' | 'clip'
  playCrash(),
  setMuted(bool), isMuted(),
  dispose(),
}
```
100% procedural WebAudio — oscillators, noise buffers, filters. **No asset
files, no network.** Lazily create the `AudioContext` on first `unlock()`
(browsers block it before a gesture). `setEngine` must modulate existing nodes,
never rebuild them. Everything respects `CONFIG.audio` and `masterVolume`.
Must not throw if WebAudio is unavailable — degrade to silence.

### `src/world/starfield.js`, `src/world/nebula.js`
```js
export function createStarfield() -> { object3D, update(dt, state), dispose() }
export function createNebula()    -> { object3D, update(dt, state), dispose() }
```
Both return an `Object3D` that `main.js` adds to the scene. They must follow
the ship (re-centre on `state.ship.position`) so the backdrop is infinite and
never runs out. Points/sprites with additive blending, sized per
`CONFIG.effects.*`. No textures from disk — generate any sprite texture with a
canvas at runtime.

### `src/world/effects.js`
```js
export function createEffects(scene) -> {
  update(dt, state),
  passBurst(ring, tier),     // expanding ring flash at the passed ring
  crash(position),           // particle burst
  speedLinesActive(bool),
  dispose(),
}
```
- Speed lines: `CONFIG.effects.speedLines.count` streaks in a cylinder around
  the ship, following it, length + opacity scaled by speed, invisible below
  `minSpeed`. Must not be visible when idle in the menu.
- Everything pooled. No per-frame allocation in `update`.

### `src/systems/hud.js`
```js
export function createHud() -> {
  setScore(n), setBest(n), setCombo(multiplier, streak),
  setShields(current, max), setSpeed(current, max), setRing(n),
  popup(text, { tier, points }),   // floating judgement, e.g. "PERFECT +842"
  toast(text),                     // transient centre message
  flash(color, opacity),           // full-screen hit flash via #flash
  setMode(mode),                   // drives #overlay[data-mode]
  setResults({ score, rings, bestCombo, best, perfects }),
  bind(action, handler),           // 'start' | 'resume' | 'restart' | 'menu' | 'quit'
  update(dt, state),               // per-frame: speed bar, combo fade, popup drift
  dispose(),
}
```
- **All DOM already exists in `index.html`.** Query it by the ids listed there.
  Do not build the overlay markup in JS; only toggle `#overlay`'s `data-mode`
  attribute and write text into the existing nodes.
- No `innerHTML` with user data. Text nodes only.
- `bind(action, handler)` wires the buttons that already exist in the markup.

### `src/systems/judge.js`
```js
export function judgePass(prevPos, shipPos, ring, shipRadius) -> judgement | null
export function safetyCheck(shipPos, ring) -> 'miss' | null
```
- `judgePass` returns non-null on **exactly one frame**: the frame the ship's
  position crosses the ring's plane. Detect via the sign of
  `dot(pos - ring.position, ring.normal)` changing from negative to positive
  between `prevPos` and `shipPos`, then lerp to find the exact crossing point.
  Radial distance = distance from `ring.position` to that crossing point,
  measured in the ring plane (i.e. the component perpendicular to `normal`).
- Returns `null` if `ring.judged` is already true, or if the ship moved from
  positive to positive (already past), or did not cross.
- Sets `ring.judged = true` and `ring.status` before returning.
- `safetyCheck` covers the ship turning around / stalling: returns `'miss'` when
  the ship is more than `ring.radius * 12 + 400` away from the ring and behind
  its plane, so `state.rings.next` can never wedge.

## Hard rules for every slice

1. **No new top-level files.** No `package.json`, no bundler config, no test
   harness, no README.
2. **No external assets.** Geometry, textures and audio are generated in code.
   The only third-party code is `vendor/three/`.
3. **Read tunables from `CONFIG`**, never hardcode. If you need a new knob, add
   it to `src/config.js` under the right section and mention it.
4. **No per-frame allocation** in `update` paths. Reuse vectors — module-scope
   scratch `Vector3`s are fine and encouraged.
5. **ESM only.** `export function …`. No default exports, no CommonJS.
6. **Dispose properly.** Every factory returns `dispose()`; remove listeners
   and geometry/materials you created.
7. Comments explain *why*, not *what*. No comment noise.
8. Do not run a server, do not open a browser, do not commit. Integration and
   verification happen in the parent session.