# Solar Voyager — Architecture & Module Contracts

Fullscreen 3D solar-system explorer. Three.js (pinned via import map in `index.html`), plain ES
modules, no build step. Serve statically (e.g. `python3 -m http.server`).

## File layout

```
index.html            import map + <canvas> + HUD mount point + <script type="module" src="js/main.js">
css/style.css         fullscreen canvas, HUD panels, info card, nav list
js/main.js            bootstrap: renderer, scene, camera, composer, game loop, state machine
js/data/bodies.js     body database (machine-generated from docs/research/facts.md) — PURE DATA
js/orbits.js          Kepler propagator (from docs/research/orbits.md)
js/procedural.js      value-noise/fbm + canvas texture generators (per-body palettes)
js/celestial.js       mesh factory: sun, rocky, gas, ringed planets, moons, instanced asteroid
                      belt, comets (nucleus + tail), orbit lines
js/environment.js     starfield, ambient lighting, distant nebula backdrop
js/controls.js        pointer-lock mouse-look + WASD/QE thrust with damping, speed shift
js/autopilot.js       click/keys target a body → smooth transfer flight; ESC cancels
js/landing.js         approach detection, eased touchdown, landed-camera anchoring
                      (inherits parent orbit + rotation), take-off
js/hud.js             DOM overlay: crosshair, speed, target reticle, nav list (Tab),
                      kid-friendly info card on landing / F key
```

## Ownership rules
- One owner per file. Cross-file needs go through the exported contracts below — do not edit
  another slice's file; message the owner instead.

## Core contracts

### js/data/bodies.js
```js
export const BODIES = [ Body, ... ]   // 27 bodies, ids unique strings
// Body = {
//   id: 'earth', name: 'Earth', type: 'planet'|'star'|'moon'|'dwarf'|'asteroid'|'comet',
//   parent: null | parentId,                // moons parent to planet; comets/planets → null (sun)
//   radiusKm: number,                       // real, for stats
//   displayRadius: number,                  // game units, via §Scale constants
//   palette: {base, spot, atmo?},           // hex strings for procedural.js
//   kind: 'sun'|'gas'|'ice'|'rocky'|'dwarf'|'moonBig'|'moon'|'moonlet'|'comet',
//        // mesh/texture selection; ringed planets are kind 'gas' + rings flag in facts game_notes
//   orbit: { a, e, iDeg, nodeDeg, periDeg, m0Deg, periodDays },
//        // a in GAME UNITS (heliocentric for planets/dwarfs/comets; km→game for moons per
//        // orbits.md scale table). Comets: real e/i preserved (retrograde flagged via periodDays<0).
//   facts: string[],                        // 2–3 kid-friendly wow facts, ≤15 words each
//   didYouKnow: string|null,
//   stats: { diameterKm, massEarths, dayLength, yearLength, tempC, moonCount, distanceAU,
//            composition },                 // display strings, kid-friendly units
//   landing: 'surface'|'hover'|'flyby'      // hover=Sun, flyby=comets/asteroids
// }
export const BODY_MAP = Object.fromEntries(BODIES.map(b => [b.id, b]));
```

### js/orbits.js (from docs/research/orbits.md)
```js
export function propagate(orbit, tDays) -> {x,y,z}   // ecliptic position in game units
export function bodyPosition(body, tDays) -> Vector3 // handles parent-relative moons
export const SIM = { timeScale }                     // days per real second, HUD-adjustable
```
Pure math module; no three.js imports except `THREE.Vector3` usage allowed (three is pinned).

### js/celestial.js
```js
export function createBodyMesh(body) -> THREE.Group  // group.userData.body = body
export function createAsteroidBelt() -> THREE.Group
export function createCometTail(body) -> THREE.Object3D
export function createOrbitLine(body) -> THREE.Line
```

### js/main.js game states
`FLIGHT` (free/autopilot) → `APPROACH` (within capture radius) → `LANDED` (anchored camera,
info card) → `FLIGHT` on take-off. Landed camera is a child of the body's group so it inherits
orbit + rotation automatically.

### js/procedural.js (owned by Scaffold slice; consumed by celestial.js)
```js
export function surfaceTexture(body) -> THREE.CanvasTexture // ~1024x512, seamless in x,
   // driven by body.kind + body.palette; colorSpace = SRGBColorSpace
export function ringsTexture(palette) -> THREE.CanvasTexture // radial strip, alpha at edges
```
Implementation via canvas 2D + value-noise fbm per docs/research/threejs.md.

### js/environment.js
```js
export function createStarfield() -> THREE.Points          // ~20k stars, radius ~8000
export function setupLighting(scene) -> THREE.PointLight   // sun light at origin + faint ambient
```

### js/controls.js + js/autopilot.js + js/landing.js (one "flight" slice)
```js
// controls.js — mouse-look + WASD/QE thrust, damping; world-space velocity owned here
export function createControls(camera, dom) -> {
  update(dt),                       // applies orientation+velocity to camera
  velocity: THREE.Vector3,          // read by autopilot/landing/main
  setEnabled(b),                    // autopilot and landed states disable manual control
  speedMul,                         // Shift boost / X brake, exposed for HUD
}
// autopilot.js — smooth transfer to a target body (moving-target intercept, ease-out near)
export function createAutopilot(camera, controls) -> {
  goTo(body, getPositionFn), cancel(), update(dt), active, targetId,
}
// landing.js — capture-radius approach, eased touchdown, anchored landed camera, take-off
export function createLanding(camera, controls, scene) -> {
  update(dt, bodies),               // bodies: [{body, group}] with world positions
  state: 'flight'|'approach'|'landed', landedBody,
  takeOff(), capture(body, group),
}
```
Coordinate frame: Y-up, ecliptic = XZ. Camera starts at (0, 40, 260) looking at Sun.
main.js (integration owner) drives the loop: propagate orbits → position groups → controls/
autopilot/landing update → composer render → HUD update.

### js/hud.js
```js
export function initHUD(root, handlers) // handlers: {onSelectBody(id), onTimeScale(v), onTakeOff()}
export function updateHUD(state)        // {speed, targetId, mode, timeScale, position}
export function showInfoCard(bodyId) / hideInfoCard()
```
Pure DOM/CSS; no three.js. Kid-friendly: big type, emoji icons, short lines, no jargon.

### Coordinate frame
Y-up, ecliptic plane = XZ. Sun at origin. +X toward vernal equinox reference.

## Verification
- `node --check` every JS file after edits (syntax), then full in-browser smoke via
  verify-webgl-game skill recipe: page boots, console clean, planets render, landing works.

## Scale constants (single authority — js/data/scale.js)
```js
// js/data/scale.js
export function helioUnits(au)      { return 100 + 80 * au; }
export function moonUnits(km)       { return 8 + 26 * Math.sqrt(km / 1e6); }
export function bodyRadiusUnits(b)  { // per-kind display radii, game units
  const T = { sun: 30, gas: 14, ice: 10, rocky: 5, dwarf: 1.6,
              moonBig: 2.4, moon: 1.3, moonlet: 0.5, comet: 0.8, asteroid: 0.6 };
  return T[b.kind] ?? 2;
}
```
Assign `kind`: sun=Sun; gas=Jupiter/Saturn; ice=Uranus/Neptune; rocky=Mercury/Venus/Earth/Mars;
dwarf=Pluto/Ceres; moonBig=Moon/Ganymede/Titan/Callisto/Io/Europa/Enceladus/Triton/Rhea;
moon=Mimas/Umbriel; moonlet=Phobos/Deimos; comet=comets; belt asteroids handled in celestial.js.
Store `orbit.a` in GAME UNITS computed with these helpers at module load (real AU/km stays in
`stats`/`radiusKm`). PLANNER DECISION (rev2 after playtest): linear heliocentric spacing —
`helioUnits(au) = 100 + 80·au`, `moonUnits(km) = 8 + 26·√(km/1e6)` — real relative spacing,
playable travel; real Keplerian elements (e, i, Ω, ω, periodDays) preserved. Sun is landable
('surface', stylized photosphere touchdown).