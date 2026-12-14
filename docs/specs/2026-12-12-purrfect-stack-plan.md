# Purrfect Stack — Implementation Plan

Date: 2026-12-12 · Spec: `docs/specs/2026-12-12-purrfect-stack-design.md` · Maker: Anna

Stack: vanilla ES modules + three r160 + cannon-es 0.20.0, all vendored under
`games/purrfect-stack/vendor/` (no CDN, no build step). Study
`games/tunnel/` (Ring Runner) for house style: `docs/CONTRACTS.md`,
`src/config.js`, `src/main.js`, `styles/main.css`, `index.html` importmap +
`file://` guard.

## File ownership (disjoint — do not touch other slices' files)

| File | Owner | Role |
|---|---|---|
| `games/purrfect-stack/index.html` | integrator | importmap, canvas, DOM skeleton, file:// guard |
| `games/purrfect-stack/src/main.js` | integrator | glue: renderer, RAF loop, input, wire modules |
| `games/purrfect-stack/registry.json` (repo `games/registry.json`) | integrator | portal entry (creator: Anna) |
| `games/purrfect-stack/src/cats.js` | Agent Art | procedural cat factory |
| `games/purrfect-stack/src/scene.js` | Agent Art | bedroom environment + lights |
| `games/purrfect-stack/src/bag.js` | Agent Art | magic bag + sparkles + pull anim |
| `games/purrfect-stack/src/physics.js` | Agent Mech | cannon-es world + cat bodies + topple |
| `games/purrfect-stack/src/gameplay.js` | Agent Mech | state machine, drag-aim-drop, scoring |
| `games/purrfect-stack/src/audio.js` | Agent Mech | WebAudio manager over `assets/audio/` |
| `games/purrfect-stack/src/hud.js` | Agent Mech | DOM HUD/overlay controller |
| `games/purrfect-stack/styles/main.css` | Agent Mech | all styling (HUD, overlays, screens) |

## World conventions (binding on every slice)

- Right-handed, **Y-up**. Floor top at `y = 0`. Stack axis at world origin
  `(0, 0, 0)`. Bag sits at `(-2.6, 0, 0.3)` on the rug.
- Camera default `(0.6, 2.7, 8.4)` looking at `(0, 1.7, 0)` — three-quarter
  front view; rig rises/pulls back with tower height (scene owns rig).
- Placement is single-file: drag moves the held cat on the plane `z = 0`,
  `x ∈ [-3.4, 3.4]`. Cats may tumble freely in 3D once physics takes over.
- 1 world unit ≈ 10 cm. Sitting cat height 0.9–1.3 units (per-cat scale).
- Fixed physics timestep 1/120 s with accumulator, max 5 substeps per frame.
- All randomness through a seeded RNG passed in (deterministic per round).

## Cross-slice contracts (exact)

### `src/cats.js` (Agent Art)
```js
export function createRng(seed)        // () => [0,1), mulberry32-style
export function createCat({ rng, scale })  // scale ∈ [0.85, 1.25]
// → {
//   group,      // THREE.Group; ORIGIN = bottom-center (contact point);
//               // cat faces +Z; visual built around origin
//   spec: {
//     center: [x, y, z],   // group origin → physics body center offset
//     parts: [ {shape:'sphere', r, offset:[x,y,z]}
//            | {shape:'box', half:[hx,hy,hz], offset:[x,y,z]} ],  // rel. to center
//     mass      // ≈ 1.2 · scale³
//   },
//   height,     // bounding-box height, units
//   radius,     // max horizontal radius, units
//   breedId,    // e.g. 'tuxedo'
//   update(dt, t)  // optional idle anim (tail sway, breathing, blink); cheap
// }
export const BREEDS  // ≥ 12 entries: { id, name, ... } — orange tabby,
                     // tuxedo, calico, Siamese seal-point, gray, black,
                     // white odd-eyed, cream, brown mackerel tabby,
                     // cow-spotted, blue point, ginger
```
Cuteness bar: chibi proportions (oversized head ≈ 45% of height), huge eyes
with highlight spots, tiny muzzle, stubby legs, curved expressive tail, soft
fur-toned materials (MeshStandardMaterial, roughness ~0.9). Accessories
randomized per cat: bow, bell collar, tiny star hat. Every cat visually
distinct (palette × markings × ears × tail × accessory × size).

### `src/scene.js` (Agent Art)
```js
export function createBedroom({ THREE })  // → {
//   group,          // everything; add to scene at origin
//   update(dt, t),  // lamp flicker, dust motes, moon glow — subtle
//   cameraRig: {
//     camera,                 // THREE.PerspectiveCamera, initial pose above
//     update(towerTopY, dt),  // smooth rise + pull-back; slight pointer
//                             // parallax via setParallax(px, py) ∈ [-1,1]
//     setParallax(px, py),
//     resize(w, h)
//   }
// }
```
Bedroom at night: wood floor, round rug under stack origin, two walls
(back + left), window with moon + cool rim light, warm bedside lamp (key
light, gentle flicker), bed silhouette, bookshelf, toy mouse. Cozy palette;
soft shadows (PCFSoft, one shadow-casting light only — iPad perf).

### `src/bag.js` (Agent Art)
```js
export function createMagicBag({ THREE })  // → {
//   group,                 // positioned at bag anchor (-2.6, 0, 0.3) by caller
//   holdPoint,             // THREE.Vector3 world-ish local point above mouth
//                          // where a pulled cat appears: ≈ (0, 1.5, 0) local
//   update(dt, t),         // idle wiggle/breath; excitement scales with state
//   playPull(),            // pull-out burst: lid/mouth opens, sparkles fly
//   playRecess(),          // cat goes back / bag settles
//   setExcitement(0..1),
//   sparkleBurst(pos)      // optional one-shot shimmer at world pos
// }
```
Purple velvet sack, gold stars, glowing seam, drawstring mouth; particle
sparkles (THREE.Points, pooled). No DOM.

### `src/physics.js` (Agent Mech)
```js
import * as CANNON from 'cannon-es'  // via importmap 'cannon-es'
export function createPhysics()  // → {
//   world,
//   addCat(cat /* createCat result */, position /* THREE.Vector3-like
//            {x,y,z} of group origin at release */, quaternion),
//        → { body, mesh3d /* caller binds cat.group to body */ , cat }
//   bodies,            // live cat entries (for topple scan)
//   step(dt),          // fixed-step accumulator inside
//   isSettled(entry),  // velocity+angular low for N frames
//   checkTopple(entries, floorY) → null | { entry, reason }
//   reset()
// }
```
Ground: static plane y=0 + invisible walls at x=±6, z=±4 (keep cats near
room). Cat material: friction 0.9, restitution 0.05, linearDamping 0.12,
angularDamping 0.12. Bodies sleep when settled. `checkTopple`: any settled
entry whose body origin drops > 0.35 below its resting y, OR tilts > 55°, OR
touches floor (y < 0.25 while another cat is stacked) → topple.

### `src/gameplay.js` (Agent Mech)
```js
export function createGameplay({ THREE, physics, bag, hud, audio, rng })
// → {
//   state,             // 'menu' | 'aiming' | 'held' | 'dropping' | 'settling' | 'toppling' | 'gameover'
//   score, best, combo,
//   stackTopY(),       // current tower top (world y) for camera
//   pointerDown(x, y), pointerMove(x, y), pointerUp(),  // NDC-free client px
//   update(dt, t),     // drives everything per frame
//   start(),           // from menu
//   heldCat,           // current createCat result while held/dropping (null otherwise)
//   sceneObjects,      // { heldGroup, landedGroups } integrator adds to scene
//   onGameOver(cb)
// }
```
Flow: `start()` → bag.playPull(), cat spawns at bag holdPoint, state
`held`. pointerMove slides held cat to `x ∈ [-3.4, 3.4]` at
`y = stackTopY() + 2.0`, z=0 (lerped, slight dangle sway). pointerUp →
physics.addCat at release point, state `dropping` → `settling` (wait
isSettled or 4 s timeout) → score: horizontal offset from tower center-axis
< 0.12 → "Perfect!" (+2, combo++), < 0.35 → +1, combo reset; else +1 and
lean penalty (physics handles emergent lean). Random meow on pull and on
land; purr-loop starts after 5-cat streak, stops on topple. checkTopple →
state `toppling` (2.5 s of tumbling, distress meow) → `gameover`: hud shows
score/best (localStorage `purrfect-stack.best`), cats remain as scenery.
`start()` from gameover resets world (physics.reset, clear groups).

### `src/audio.js` (Agent Mech)
```js
export function createAudio()  // → {
//   unlock(),            // resume ctx on first gesture (iOS)
//   play(name),          // 'meow-a'…'meow-high', 'meow-food', 'yowl'→ use
//                        // 'meow-high'/'meow-begging' for collapse distress
//   playRandomMeow(),    // uniform over the 9 meows
//   startPurr(), stopPurr(),   // purr-loop.mp3, loop=true, gain 0.35
//   setMuted(bool), muted,     // persists 'purrfect-stack.muted'
//   toggleMute()
// }
```
Fetch + decodeAudioData all `assets/audio/*.mp3` at init (lazy after first
gesture). Never throw if a sound is missing — warn once, continue silent.

### `src/hud.js` (Agent Mech) + `styles/main.css`
Binds the DOM skeleton in `index.html` (ids are binding):
```js
export function createHud()  // → {
//   showScreen(name),   // 'menu' | 'play' | 'gameover'  (data-mode on #overlay)
//   setScore(n), setCombo(n), setBest(n),
//   toast(text, kind),  // 'perfect' | 'info' — floating popup
//   onStart(cb), onRestart(cb), onMuteToggle(cb),
//   setMutedIcon(bool)
// }
```
Screens: **menu** — title "Purrfect Stack", tagline, controls hint
("Hold to pull a cat out · drag to aim · release to drop"), big Play button,
"Made by Anna ♥" footer; **gameover** — score, best, perfect count, retry;
HUD during play — score top-center, combo chip, mute button top-right.
CSS: cozy night palette matching bedroom, large touch targets (≥ 44 px),
`touch-action: none` on canvas, safe-area insets, system font stack with a
rounded feel, works 320 px → 4K, portrait + landscape.

## `index.html` (integrator, written before fan-out)
Importmap: `"three": "./vendor/three/three.module.js"`,
`"three/addons/": "./vendor/three/examples/jsm/"`,
`"cannon-es": "./vendor/cannon-es/cannon-es.js"`. Canvas `#scene`,
`#overlay` with `data-mode`, HUD ids per contract, `file://` guard copied
from Ring Runner, `viewport-fit=cover`.

## `src/main.js` (integrator, after Art+Mech return)
Wire: renderer (antialias, PCFSoft shadows, sRGB, dpr cap 2), scene+fog,
createBedroom, createMagicBag at anchor, createGameplay, createHud,
createAudio (unlock on first pointerdown), pointer events → gameplay,
RAF loop: `dt = clamp(clock, 0.05)`; order: hud n/a → gameplay.update →
bag.update → scene.update → cameraRig.update(gameplay.stackTopY(), dt) →
physics inside gameplay → render. Resize handler. `visibilitychange` →
pause clock.

## Verification
1. `python3 -m http.server` in repo root → open `/?game=purrfect-stack` and
   standalone `/games/purrfect-stack/` in headless browser (eval `browser`):
   menu renders, no console errors, Play → hold/drag/release drops a cat,
   cats stack, score updates, topple → gameover → restart works.
2. Screenshot for cover: `assets/img/covers/purrfect-stack.jpg` (mid-stack
   moment, portal convention).
3. iPad-ish viewport pass (820×1180 portrait + 1180×820 landscape): layout,
   touch targets, no overflow.
4. `git add` + commit via eval `commit` namespace (spec, plan, game folder,
   registry, cover).

## Rollout
- Fan out ONE parallel `task` batch: Agent Art (cats/scene/bag) ∥ Agent Mech
  (physics/gameplay/audio/hud/css).
- Integrator (me): index.html first (shared), then main.js glue after both
  return, then verify + registry + cover + commit.

## Rev 2 — post-release feedback (2026-12-13)
- **Score clarity:** HUD big number = cats stacked (label "CATS"), a points
  chip below it (2 pts/cat, +1 per perfect), best = most cats. Gameover card
  shows Cats stacked / Perfects / Best.
- **Puns:** perfect drop toasts a random Purrfect! / Fur-tastic! /
  Meow-nificent! / Paw-some! / Whisker-ific!; good drop: Nice! / So fluffy! /
  Pawsitively nice! / Cute drop!; topple: "Oh furget!"; gameover title
  "A meow-gical topple!".
- **Bag interaction:** only a press on the bag pulls a cat (raycast gate);
  aim unprojects the pointer onto the play plane so the kitten lands under
  the cursor (no free center drops); presses during a drop are queued and
  chain on landing; a cat settling off the kitten bed = fall = run over,
  which kills click-spam dropping.
- **Travelling kitten bed:** the platform is a kitten bed (paw-print condo
  base, cat-ear headboard, corner pillow/blanket) and travels to a RANDOM
  scene each run — bedroom / park / backyard / space / moon / spaceship —
  never the same twice in a row. Camera re-centered so bed + stack sit
  mid-frame.
- **Cats/scene polish:** smile is one wide soft arc (two tiny arcs read as
  teeth at play scale); space texture supersampled 4× (porthole moiré gone).

## Rev 3 — playtest feedback (2026-12-14)
- **No second stack:** the first cat's spot is the run's axis; a cat that
  settles beyond the tower's reach (2× cat half-width) can't be part of the
  stack — run over. Off-bed drops and click-spam were already fatal.
- **Spawn at the pointer:** a bag press aims before spawning, and the kitten
  appears at the pointer's x — clicking the bag drops it beside the bed
  (run over), never at the previous cat's spot.
- **Lies down mid-air:** the sploing pose tween now runs during the drop, so
  kittens land flat instead of sitting then flopping after a height-scaled
  delay.
- **Faster re-arm on tall stacks:** settle thresholds loosened (jitter on a
  wobbly tower kept resetting the hold, so re-arm time grew with height).
- **Topple sync:** all bodies wake when a topple starts — the struck cat no
  longer slides before the tower renders falling.
- **Spaceship porthole:** backdrop moved 1cm off the wall face (z-fighting).
- **Audio/credit cleanup:** meow-high removed (two-burst blip, not a meow;
  meow-food deleted unreferenced); "Made by Anna ♥" removed from the in-game
  modals (the portal card carries the credit).