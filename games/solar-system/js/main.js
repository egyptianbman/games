// js/main.js — integration owner: bootstrap, game loop, state wiring.
// Owns: renderer/composer setup, orbit→scene sync, spin, key routing, HUD wiring.
// All module contracts live in ARCHITECTURE.md.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { BODIES, BODY_MAP } from './data/bodies.js';
import { SIM, bodyPosition } from './orbits.js';
import { createAllBodies, applyBodyScale, applyBodyVisualScale, applyOrbitLine } from './celestial.js';
import { SCALE_STATE, AU, bodyRadiusAt, moonOrbitAt, exagRatio, collisionMarginAt, visFloorUnits } from './data/scale.js';
import { createStarfield, setupLighting } from './environment.js';
import { createControls, boostMultiplier, boostLevel } from './controls.js';
import { createAutopilot } from './autopilot.js';
import { createLanding } from './landing.js';
import { createRingRunner } from './rings.js';
import { initHUD, updateHUD, showInfoCard, hideInfoCard, showRingRunResult, hideRingRunResult, showHint, setPickLabel, updateNavDistances } from './hud.js';
import { createShip } from './ship.js';
import { buildProbes, updateProbes, probePosition, PROBE_MAP } from './probes.js';
import { onLoadProgress, texturesSettled } from './textures.js';



// ---------- renderer / scene / camera ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 30000);
camera.position.set(0, 40, 260);
camera.lookAt(0, 0, 0);
scene.add(camera); // required so camera children (ship rig) render

setupLighting(scene); // single PointLight at the Sun + faint ambient
scene.add(createStarfield());

// ---------- bodies ----------
const { groups, extras } = createAllBodies(BODIES, BODY_MAP);
if (extras.orbitLines) scene.add(extras.orbitLines);
for (const group of groups.values()) scene.add(group);

// Groups sit at scene root, so group.position IS the world position.
const getPositionFn = (ref) => {
  const g = groups.get(typeof ref === 'string' ? ref : ref && ref.id);
  return g ? g.position : null;
};
const bodiesList = BODIES.map((body) => ({ body, group: groups.get(body.id) }));
const pickProxies = bodiesList.map(({ group }) => group.userData.pickProxy).filter(Boolean);

// ---------- scale exaggeration ----------
// s ∈ [0,1]: 0 = TRUE SCALE, 1 = MAX_EXAG up-scale (geometric, js/data/scale.js).
function applyExaggeration(s) {
  SCALE_STATE.s = s;
  for (const b of BODIES) {
    b.displayRadius = bodyRadiusAt(b, s);
    if (b.type === 'moon') b.orbit.a = moonOrbitAt(b.orbit.km, bodyRadiusAt(BODY_MAP[b.parent], s), b.orbit.ringed, s);
    applyBodyScale(b);
    applyOrbitLine(b);
  }
  // representative asteroid (Vesta) drives belt rock size
  const k = Math.pow(exagRatio(BODY_MAP.vesta), s - 1);
  extras.belt?.userData.setRockScale?.(k);
  for (const tail of extras.tails.values()) tail.userData.setExaggeration?.();
}
applyExaggeration(0);

// ---------- deep-space probes ----------
// Real probes (Voyagers, Pioneers, New Horizons, JWST) on approximate linear
// interstellar tracks — js/probes.js. Positioned each frame; JWST follows Earth.
const probes = buildProbes();
scene.add(probes);
const getProbePos = (ref) => probePosition(
  typeof ref === 'string' ? PROBE_MAP[ref] : ref, SIM.time, groups.get('earth').position);
// destination-list distances resolve bodies AND probes
const navPosFn = (ref) => getPositionFn(ref) ?? getProbePos(ref);

// ---------- flight systems ----------
const controls = createControls(camera, renderer.domElement);
const autopilot = createAutopilot(camera, controls);
const landing = createLanding(camera, controls, scene);
const ship = createShip(camera);

// ---------- ring-run flight assist ----------
// while the HUD pill reads RING RUN spawns a tunnel of rings from the camera's
// current world position to the destination; the path curves gently (wander +
// gravity-well deflections around nearby bodies, never through them) and the
// player pilots through the rings.
let assistMode = 'AUTOPILOT'; // 'AUTOPILOT' | 'RINGRUN'
let ringTargetId = null;
const ringRunner = createRingRunner(camera, scene, {
  onFinish(result) { showRingRunResult(result); },
});
function abortRingRun() {
  if (ringRunner.active) ringRunner.abort();
  ringTargetId = null;
}
function startRingRun(targetId, destPos) {
  abortRingRun();
  const from = new THREE.Vector3();
  camera.getWorldPosition(from);
  // gravity wells for the course path (rings.js bends around them, clearance-checked)
  const obstacles = bodiesList.map(({ body, group }) => ({
    position: group.position.clone(),
    radius: Math.max(body.displayRadius, 0.5),
  }));
  ringRunner.start(from, destPos, obstacles);
  ringTargetId = targetId;
}

// ---------- HUD ----------
initHUD(document.getElementById('hud'), {
  onSelectBody(id) {
    const body = BODY_MAP[id];
    if (!body || !groups.has(id)) return;
    hideInfoCard();
    // autopilot math is world-space: never run it with the camera parented
    // to a body group (landed/approach) — detach first (user repro #6)
    if (landing.state === 'landed') landing.takeOff();
    else if (landing.state === 'approach') landing.abortApproach();
    if (assistMode === 'RINGRUN') startRingRun(id, getPositionFn(id));
    else autopilot.goTo(body, getPositionFn);
  },
  onSelectProbe(id) {
    const probe = PROBE_MAP[id];
    if (!probe) return;
    hideInfoCard();
    if (landing.state === 'landed') landing.takeOff();
    else if (landing.state === 'approach') landing.abortApproach();
    if (assistMode === 'RINGRUN') startRingRun(id, getProbePos(id));
    else autopilot.goTo(probe, getProbePos);
  },
  onAssistToggle() {
    // AUTOPILOT mode + a selected target + idle = engage the transfer;
    // otherwise the pill flips mode (RINGRUN) as before
    if (assistMode === 'AUTOPILOT' && autopilot.targetId && !autopilot.active) {
      const b = BODY_MAP[autopilot.targetId] || PROBE_MAP[autopilot.targetId];
      if (b) { autopilot.goTo(b); return; }
    }
    assistMode = assistMode === 'AUTOPILOT' ? 'RINGRUN' : 'AUTOPILOT';
    if (assistMode === 'RINGRUN' && !hintsShown.rings) {
      hintsShown.rings = true;
      showHint('Fly through the rings for style points');
    }
    abortRingRun();
    hideRingRunResult();
    if (assistMode === 'AUTOPILOT' && autopilot.targetId && !autopilot.active) {
      const b = BODY_MAP[autopilot.targetId] || PROBE_MAP[autopilot.targetId];
      if (b) autopilot.goTo(b);   // re-engaging after a ring-run detour
    }
  },
  onTimeScale(v) { SIM.setTimeScale(v); },
  onTakeOff() {
    if (landing.state === 'landed') { landing.takeOff(); hideInfoCard(); }
  },
  onThrust(on) { controls.virtual.thrust = on ? 1 : 0; },
  onBrake(on) { controls.virtual.brake = !!on; },
  onLandOrTakeOff() { landOrTakeOff(); },
  onNavOpen() { updateNavDistances(_camWorld, navPosFn); },
  onExaggeration: applyExaggeration,
});


// L key / touch LAND button: take off when landed, otherwise glide onto the
// current target — autopilot target if it's landable, else the nearest
// surface body — from ANY distance and speed (no restrictions; the approach
// glides in automatically).
function landOrTakeOff() {
  if (landing.state === 'landed') { landing.takeOff(); hideInfoCard(); return; }
  let best = null;
  const tgt = autopilot.targetId ? BODY_MAP[autopilot.targetId] : null;
  if (tgt?.landing === 'surface' && groups.has(tgt.id)) {
    best = { body: tgt, group: groups.get(tgt.id) };
  } else {
    let bestD = Infinity;
    for (const { body, group } of bodiesList) {
      if (body.landing !== 'surface') continue;
      const d = camera.position.distanceTo(group.position);
      if (d < bestD) { best = { body, group }; bestD = d; }
    }
  }
  if (best) { hideInfoCard(); autopilot.cancel(); abortRingRun(); landing.capture(best.body, best.group); }
}

// ---------- keys ----------
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { autopilot.cancel(); abortRingRun(); }
  // View-mode cycling. NOTE (hud.js owner): add help-overlay line ['V','View mode'] to HELP_KEYS in hud.js.
  if (e.code === 'KeyV') ship.cycleView();
  if (e.code === 'KeyL') landOrTakeOff();
});
const thrustKeys = new Set();
addEventListener('keydown', (e) => thrustKeys.add(e.code));
addEventListener('keyup', (e) => thrustKeys.delete(e.code));

// ---------- resize ----------
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});


// body picking: open the info card for the body under an NDC point (comets
// included — they have fact cards too). Desktop: while pointer-locked, a
// click picks the crosshair center (NDC 0,0). Touch: a quick tap picks under
// the finger (wired via controls.onTap below); tapping empty space is a no-op.
const _pickRay = new THREE.Raycaster();
const _pickNdc = new THREE.Vector2();
function pickBodyAt(ndcX, ndcY) {
  _pickRay.setFromCamera(_pickNdc.set(ndcX, ndcY), camera);
  const hits = _pickRay.intersectObjects([...groups.values(), probes], true);
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.body) o = o.parent;
    if (o?.userData.body) { showInfoCard(o.userData.body.id); return; }
  }
}
renderer.domElement.addEventListener('click', (e) => {
  if (e.button !== 0) return;   // right/middle must not pick — some browsers fire click for those
  if (!document.pointerLockElement || landing.state === 'approach') return;
  pickBodyAt(0, 0);
});

// tap-to-pick on touch devices (js/controls.js fires onTap for quick taps)
controls.onTap = (x, y) => {
  if (landing.state === 'approach') return;
  const nx = (x / innerWidth) * 2 - 1;
  const ny = -(y / innerHeight) * 2 + 1;
  pickBodyAt(nx, ny);
};

// ---------- post-processing ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { samples: 4 })); // MSAA: 1px orbit lines shimmered otherwise
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(
  new THREE.Vector2(innerWidth, innerHeight),
  0.25, // strength — tightened again so Sun-adjacent hull glare stays contained
  0.2,  // radius
  8, // threshold — only true HDR emitters (Sun disc/core) bloom, not lit hulls
));
composer.addPass(new OutputPass()); // must be last

// ---------- loop ----------
const clock = new THREE.Clock();
const SUN_POS = new THREE.Vector3(0, 0, 0);
const _camWorld = new THREE.Vector3();
const _shipW = new THREE.Vector3();
const _fwdV = new THREE.Vector3();
const _vBod = new THREE.Vector3(), _vCol = new THREE.Vector3();
let lastState = 'flight';
let nearestId = null;
let firstFrame = true;

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  const tDays = SIM.advance(dt);
  const dDays = dt * SIM.timeScale;

  // orbit positions + axial spin (BODIES order guarantees parents before children)
  for (const { body, group } of bodiesList) {
    group.position.copy(bodyPosition(body, tDays, getPositionFn));
    // axial tilt + spin live in celestial.js (userData.rotate), around the tilted axis
    group.userData.rotate?.(dDays, SIM.timeScale);
  }

  // probes ride their approximate tracks (Earth first: JWST follows it)
  updateProbes(tDays, groups.get('earth').position);
  if (extras.orbitLines && extras.orbitLines.userData.sync) extras.orbitLines.userData.sync();

  // comet tails point away from the Sun; belt drifts
  if (extras.tails) {
    for (const [id, tail] of extras.tails) {
      const g = groups.get(id);
      if (tail.userData && typeof tail.userData.aimAtSun === 'function') tail.userData.aimAtSun(SUN_POS);
      else if (typeof tail.update === 'function') tail.update(g.position);
    }
  }
  if (extras.belt) extras.belt.rotation.y += (2 * Math.PI / 1600) * dDays;
  // Earth cloud shell (celestial.js exposes userData.updateClouds when present)
  for (const g of groups.values()) g.userData.updateClouds?.(dt);

  // flight
  // clamp sim dt: a throttled tab delivers multi-second frames; integrating cruise
  // thrust or station easing with that dt teleports the camera a frame at a time
  const sdt = Math.min(dt, 0.05);
  controls.update(sdt);
  if (autopilot.active) autopilot.update(sdt);
  landing.update(sdt, bodiesList);
  if (ringRunner.active) {
    camera.getWorldPosition(_camWorld);
    ringRunner.update(dt, _camWorld);
  }

  // solid-body collision (flight only): the camera can't fly through planets,
  // moons, or the Sun. Flyby bodies (comets/asteroids) pass; the autopilot's
  // own target is exempt so its station-keeping isn't fought.
  if (landing.state === 'flight') {
    camera.getWorldPosition(_camWorld);
    for (const { body, group } of bodiesList) {
      if (body.landing === 'flyby') continue;
      if (autopilot.active && autopilot.targetId === body.id) continue;
      group.getWorldPosition(_vBod);
      _vCol.subVectors(_camWorld, _vBod);
      const d = _vCol.length();
      const minD = collisionMarginAt(body, SCALE_STATE.s);
      if (d < minD && d > 1e-6) {
        _vCol.divideScalar(d);                             // outward normal
        camera.position.addScaledVector(_vCol, minD - d); // push out
        const vn = controls.velocity.dot(_vCol);
        if (vn < 0) controls.velocity.addScaledVector(_vCol, -vn); // slide along, don't bounce
      }
    }
  }

  // nearest body → HUD reticle (camera may be parented to a body group → use world pos)
  camera.getWorldPosition(_camWorld);
  let bestD = Infinity;
  for (const { body, group } of bodiesList) {
    const d = _camWorld.distanceTo(group.position);
    if (d < bestD) { bestD = d; nearestId = body.id; }
    const marker = extras.markers?.get(body.id);
    const proxy = group.userData.pickProxy;
    if (proxy) proxy.scale.setScalar(Math.max(body.displayRadius, d * 0.004)); // screen-space pick floor
    applyBodyVisualScale(body, Math.max(body.displayRadius, visFloorUnits(d)));
    if (marker) marker.visible = d > body.displayRadius * 30 && landing.state !== 'landed';
  }
  // Crosshair hover label: name whatever body sits under the reticle (desktop,
  // pointer-locked, in flight) so click-to-pick is visible before the first click.
  if (document.pointerLockElement && landing.state === 'flight') {
    _pickRay.setFromCamera(_pickNdc.set(0, 0), camera);
    const hit = _pickRay.intersectObjects(pickProxies, false)[0];
    let hoverId = null;
    if (hit) {
      let o = hit.object;
      while (o && !o.userData.body) o = o.parent;
      hoverId = o?.userData.body?.id ?? null;
    }
    setPickLabel(hoverId);
  } else setPickLabel(null);
  // adaptive near plane: follows the nearest body AND the hull — at true scale the hull
  // sits milli-units from the camera (a body-distance-only near would clip it away), and
  // a fixed 0.05 would clip bodies the autopilot parks hundredths of a unit from
  ship.rig.getWorldPosition(_shipW);
  const _near = Math.min(0.05, Math.max(1e-5, Math.min(bestD, _camWorld.distanceTo(_shipW)) * 0.001));
  if (camera.near !== _near) { camera.near = _near; camera.updateProjectionMatrix(); }

  // ship visuals (hidden when landed — camera is anchored to the surface).
  // cockpit: live telemetry for the instrument screens (ship.js renders them).
  ship.rig.visible = landing.state !== 'landed';

  const camDistU = _camWorld.length();                    // sun sits at the origin
  const sunAU = camDistU / AU;                            // inverse of helioUnits(au)
  camera.getWorldDirection(_fwdV);
  ship.update(dt, {
    speed: controls.velocity.length(),
    freeLook: controls.freeLook,
    thrusting: thrustKeys.has('KeyW') || thrustKeys.has('KeyS') || controls.speedMul > 1
      || controls.virtual.thrust !== 0,
    landed: landing.state === 'landed',
    cockpit: {
      sunAU,
      sunLight: 1 / Math.max(sunAU * sunAU, 1e-6),        // vs Earth-insolation = 1
      nearestId,
      nearestDist: bestD === Infinity ? null : bestD,     // game units to nearest body
      headingDeg: (Math.atan2(_fwdV.x, -_fwdV.z) * 180 / Math.PI + 360) % 360,
      bodies: bodiesList,                                 // [{ body, group }] live positions
      camWorld: _camWorld,
    },
  });

  // state transitions → info card
  if (landing.state !== lastState) {
    if (landing.state === 'landed') showInfoCard(landing.landedBody.id);
    else if (lastState === 'landed') hideInfoCard();
    lastState = landing.state;
  }

  const mode = landing.state === 'landed' ? 'LANDED'
    : landing.state === 'approach' ? 'APPROACH'
    : autopilot.active ? 'AUTOPILOT' : 'FLIGHT';
  const tgtId = autopilot.targetId ?? ringTargetId ?? nearestId;
  const tgtP = tgtId ? (groups.get(tgtId)?.position ?? navPosFn(tgtId)) : null;
  const tgtD = tgtP ? _camWorld.distanceTo(tgtP) : bestD;
  const spd = controls.velocity.length();
  const eta = autopilot.active && spd > 1e-6 ? tgtD / spd : null;

  // Contextual hints (each shows once; any input dismisses — see hud.js)
  if (landing.state === 'flight' && userActed && !autopilot.active && spd < 0.5) driftT += dt; else driftT = 0;
  if (userActed && !hintsShown.tab && driftT > 4) { hintsShown.tab = true; showHint('Tab to pick a destination'); }
  if (!hintsShown.ap && autopilot.active && document.pointerLockElement) {
    hintsShown.ap = true;
    showHint('Esc frees the mouse · autopilot keeps flying · hold right-click to look around');
  }
  const nearBody = nearestId ? BODY_MAP[nearestId] : null;
  if (!hintsShown.land && landing.state === 'flight' && nearBody?.landing === 'surface'
    && bestD < Math.max(1, 20 * nearBody.displayRadius)) {
    hintsShown.land = true;
    showHint('L to land');
  }
  engageT = autopilot.active ? engageT + dt : 0;   // wall-clock: hints must not lag on slow frames (sdt is physics-clamped)
  if (!hintsShown.shift && autopilot.active && engageT > 4 && eta != null && eta > 45 && boostLevel() === 0) {
    hintsShown.shift = true;
    showHint('1 Shift = boost · 2 Shifts = hyperdrive');
  }
  if (document.querySelector('.nav-list.open') && (navRefreshT -= dt) <= 0) {
    navRefreshT = 1;
    updateNavDistances(_camWorld, navPosFn);
  }
  updateHUD({
    speed: controls.velocity.length(),
    boost: boostMultiplier(),
    targetId: tgtId,
    explicitTarget: autopilot.targetId ?? ringTargetId,
    sunAU,
    nearestDist: tgtD, eta,
    mode,
    timeScale: SIM.timeScale,
    position: camera.position,
    assist: assistMode,
    ringRun: ringRunner.active ? ringRunner.hud() : null,
  });

  composer.render();

  if (firstFrame) {
    firstFrame = false;
    sceneReady = true;
    maybeDismissSplash();
  }
}

// ---------- intro card: real texture progress → auto-dismiss ----------
let splashReady = false;
let sceneReady = false;
function maybeDismissSplash() {
  if (!splashReady || !sceneReady) return;
  const s = document.getElementById('splash');
  if (!s || s.dataset.gone) return;
  s.dataset.gone = '1';
  s.classList.add('hidden');
  setTimeout(() => s.remove(), 700);   // outlive the 0.6s fade
  scheduleHints();
}
const prettyTex = (url) => {
  const word = url.split('/').pop().replace(/\.[^.]+$/, '').split('_')[0];
  return word[0].toUpperCase() + word.slice(1);
};
onLoadProgress((url, loaded, total) => {
  const bar = document.querySelector('.splash-bar');
  const st = document.querySelector('.splash-status');
  if (bar) bar.style.width = `${Math.round((100 * loaded) / total)}%`;
  if (st) st.textContent = `Loading ${prettyTex(url)}…`;
});
texturesSettled.then(() => { splashReady = true; maybeDismissSplash(); });
// Safety net: textures.js resolves hung loads at 8s; never let the card outlive that.
setTimeout(() => { splashReady = true; maybeDismissSplash(); }, 10000);

// ---------- contextual hints: one-time each, bottom-center ----------
const hintsShown = { move: false, tab: false, shift: false, land: false, rings: false, ap: false };
let userActed = false;
let driftT = 0;
let engageT = 0;
let navRefreshT = 0;
addEventListener('keydown', () => { userActed = true; });
addEventListener('pointerdown', () => { userActed = true; });
function scheduleHints() {
  // nothing touched 8s after the card is gone → movement hint
  setTimeout(() => {
    if (!userActed && !hintsShown.move) {
      hintsShown.move = true;
      showHint('W A S D to fly — click for mouse look');
    }
  }, 8000);
}
frame();

// debug hook: scene introspection — smoke/E2E verification drives this
window.__sv = { THREE, scene, camera, groups, BODIES, BODY_MAP, landing, composer, autopilot, controls, ship };
