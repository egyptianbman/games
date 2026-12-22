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
//   orbit: { a, e, iDeg, nodeDeg, periDeg, m0Deg, periodDays, km?, ringed? },
//        // a in GAME UNITS, baked true-scale at s=0: helioUnits(au) for planets/dwarfs/comets,
//        // moonOrbitTrue(km) for moons. Moons additionally keep km (real orbit km) and ringed
//        // (bool); applyExaggeration passes the PARENT's current display radius into moonOrbitAt.
//        // Comets: real e/i preserved (retrograde flagged via periodDays<0).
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
export function initHUD(root, handlers) // handlers: {onSelectBody(id), onTimeScale(v), onExaggeration(s), onTakeOff()}
export function updateHUD(state)        // {speed, targetId, mode, timeScale, exaggeration, position}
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
export const AU = 80;                                   // game units per AU; Sun at origin, NO offset
export function helioUnits(au)          { return AU * au; }
export function bodyRadiusTrue(radiusKm){ return radiusKm / 149597870.7 * AU; }
export const KIND_EXAG = { sun: 10, gas: 5, ice: 3.5, rocky: 1.7, dwarf: 0.55,
                           moonBig: 0.8, moon: 0.45, moonlet: 0.2, comet: 0.3, asteroid: 0.25 };
export const MAX_EXAG = 45;         // slider max, derived from Sun/Mercury geometry (below)
export function exagAt(s)           { return Math.pow(MAX_EXAG, s); }  // geometric 1× → 45×
export function bodyRadiusAt(b, s)  // bodyRadiusTrue(b) × exagAt(s) — uniform multiplier, ratios exact
export function moonOrbitTrue(km)   { return km / 149597870.7 * AU; }
export function moonOrbitAt(km, parentR, ringed, s) // max(true×m, parentR×1.1 + 0.01); parentR = parent's CURRENT display radius (BODY_MAP lookup in main.js)
export function jwstOffsetUnits(s)  { return 0.8 * Math.pow(10 / 0.8, s); }
export function collisionMarginAt(b, s) // bodyRadiusAt(b, s) × 1.05 + 0.01
export function shipScale(s)        { return 2e-4 * Math.pow(100, s); }  // hull world size; 0.02u at max
export const SCALE_STATE = { s: 0 }; // exaggeration slider: 0 = TRUE SCALE (default), 1 = MAX_EXAG
```

The slider is LOGARITHMIC: HUD position p ∈ [0,100] → s = p/100 → multiplier m = 45^s (equal travel per
decade; the old 10× look sits at p≈61). Labels read "Accurate" → "6.7×" → "45×". MAX_EXAG is derived,
from geometry: Mercury's perihelion (a=0.387 AU, e=0.2056) is 24.6u and the Sun's true display radius is
0.372u, so the Sun's sphere would touch Mercury's orbit at ~66× — the cap is ~0.68 of that (limb at ⅔ of the perihelion distance, ~8u clear). The cap applies
to the MULTIPLIER, uniformly: every body scales by the same m, so body-to-body ratios never distort and
no body is individually capped. Planet orbit geometry (elements, spacing) is exact and NEVER scaled. At
true scale most bodies are far smaller than a pixel, so celestial.js keeps them clickable via invisible
pick proxies floored in screen space (max(displayRadius, camDist×0.004) ≈ 3px). bodies.js bakes defaults
at s=0 (`displayRadius = bodyRadiusTrue`, planets `orbit.a = helioUnits(au)`, moons `orbit.a =
moonOrbitTrue(km)`); main.js `applyExaggeration(s)` re-derives everything live from `SCALE_STATE.s`.
The hull scales with `shipScale(s)` (0.02u at max — ≈2% of Jupiter, ≈18% of Earth display radius, so
planets dominate at the top of the slider); ship.js divides by the 2.6u native hull model size and the
chase-cam offset is hull-locked, so the ship reads as a few-hundred-px model at every slider position.
Belt rocks scale by Vesta's ratio^(s−1) (≈13 km diameter at s=0). Keyboard speed scales via
f(s) = 400^(s−1)/(1+3s) on THRUST 250 (terminal speed has THRUST/DAMP parity with autopilot
CRUISE_SPEED 250); Shift hyperdrive multiplies on top in two levels. Proximity crawl fades speed toward
0.005× inside a 0.5·120^s u bubble around the nearest body (manual and autopilot share it); autopilot
arrival/brake distances are body-radius relative.

Assign `kind`: sun=Sun; gas=Jupiter/Saturn; ice=Uranus/Neptune; rocky=Mercury/Venus/Earth/Mars;
dwarf=Pluto/Ceres; moonBig=Moon/Ganymede/Titan/Callisto/Io/Europa/Enceladus/Triton/Rhea;
moon=Mimas/Umbriel; moonlet=Phobos/Deimos; comet=comets; belt asteroids handled in celestial.js.
Real AU/km stays in `stats`/`radiusKm`. Real Keplerian elements (e, i, Ω, ω, periodDays) preserved.
Sun is landable ('surface', stylized photosphere touchdown).