// Integration spine. Owns the renderer, the scene graph assembly, the mode
// machine and the wiring between systems. Every other module is a factory that
// this file constructs and drives — see docs/CONTRACTS.md for the interfaces.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { CONFIG, SHIP_DERIVED } from './config.js';
import { createState, resetRun } from './core/state.js';
import { createLoop } from './core/loop.js';
import { createInput } from './core/input.js';
import { createShip } from './world/ship.js';
import { createCamera } from './world/camera.js';
import { createRingFactory } from './world/rings.js';
import { createTrack } from './world/track.js';
import { createStarfield } from './world/starfield.js';
import { createNebula } from './world/nebula.js';
import { createEffects } from './world/effects.js';
import { createShields } from './systems/shields.js';
import { computePassScore, loadBest, saveBest } from './systems/scoring.js';
import { loadBoard, loadName, qualifies } from './systems/leaderboard.js';
import { createAudio } from './systems/audio.js';
import { createHud } from './systems/hud.js';
import { judgePass, safetyCheck } from './systems/judge.js';

// ---- scratch (never allocate inside the frame loop) ----
const _prevPos = new THREE.Vector3();
const _startPos = new THREE.Vector3();
const _startDir = new THREE.Vector3();
const _burstPos = new THREE.Vector3();
const _bloomSize = new THREE.Vector2();

const canvas = document.getElementById('scene');

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: CONFIG.render.antialias,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio));
renderer.setClearColor(CONFIG.render.clearColor, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(CONFIG.render.fogColor, CONFIG.render.fogNear, CONFIG.render.fogFar);

// rings.js shades its bands with MeshStandardMaterial, which renders as a flat
// emissive blob with no light at all. A directional light is position-independent
// for direction, so it needs no following as the ship travels thousands of units.
// The ship itself uses MeshBasicMaterial and is unaffected by these.
const keyLight = new THREE.DirectionalLight(0xbfe6ff, 1.5);
keyLight.position.set(0.4, 1, 0.6);
scene.add(new THREE.AmbientLight(0x3a4a66, 1.1), keyLight);

const chaseCamera = createCamera();

let composer = null;
if (CONFIG.bloom.enabled) {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, chaseCamera.camera));
  composer.addPass(new UnrealBloomPass(
    _bloomSize.set(window.innerWidth, window.innerHeight),
    CONFIG.bloom.strength,
    CONFIG.bloom.radius,
    CONFIG.bloom.threshold,
  ));
  composer.addPass(new OutputPass());
}

const state = createState();
const shields = createShields();
const ringFactory = createRingFactory(scene);
const track = createTrack(scene, ringFactory);
const ship = createShip(scene);
const starfield = createStarfield();
const nebula = createNebula();
const effects = createEffects(scene);
const audio = createAudio();
const hud = createHud();
const input = createInput(canvas);

scene.add(starfield.object3D, nebula.object3D);

let best = loadBest();
let lastRingIndex = -1;

// ------------------------------------------------------------- mode changes

function syncBest() {
  state.run.best = best;
  hud.setBest(best);
}

function placeShipAtStart() {
  const ring = state.rings.next;
  if (ring) {
    _startPos.copy(ring.position).addScaledVector(ring.normal, -CONFIG.ship.startOffsetBack);
    _startDir.copy(ring.normal);
  } else {
    _startPos.set(0, 0, CONFIG.ship.startOffsetBack);
    _startDir.set(0, 0, -1);
  }
  ship.reset(_startPos, _startDir);
  // ship.reset() takes no state, so it cannot write state.ship directly. Flush
  // the stored pose with a zero-length step; without this, _prevPos still holds
  // the previous run's position on the first frame of a new run.
  ship.update(0, state);
  chaseCamera.reset();
}

function beginRun() {
  state.mode = 'running';
  resetRun(state);
  syncBest();
  track.reset();
  placeShipAtStart();
  shields.reset();
  lastRingIndex = -1;

  hud.setMode('running');
  hud.setScore(0);
  hud.setCombo(1, 0);
  hud.setShields(shields.value(state), CONFIG.run.maxShields);
  hud.setSpeed(state.ship.speed, SHIP_DERIVED.boostMax);
  hud.setRing(0);
  syncBest();

  audio.unlock();
  audio.startEngine();
}

function toMenu() {
  state.mode = 'menu';
  resetRun(state);
  syncBest();
  track.reset();
  placeShipAtStart();
  shields.reset();
  lastRingIndex = -1;

  hud.setMode('menu');
  hud.setScore(0);
  hud.setCombo(1, 0);
  hud.setShields(CONFIG.run.startShields, CONFIG.run.maxShields);
  hud.setRing(0);
  audio.stopEngine();
}

function pauseRun() {
  if (state.mode !== 'running') return;
  state.mode = 'paused';
  hud.setMode('paused');
  audio.stopEngine();
}

function resumeRun() {
  if (state.mode !== 'paused') return;
  state.mode = 'running';
  hud.setMode('running');
  audio.startEngine();
}

function endRun() {
  state.mode = 'gameover';
  if (state.run.score > best) {
    best = state.run.score;
    saveBest(best);
  }
  syncBest();

  // Hand the board pipeline to the HUD: it renders the table, shows the name
  // form only when this run earns a slot, and owns the save round-trip.
  const board = loadBoard();
  hud.setResults({
    score: state.run.score,
    rings: state.run.passes,
    bestCombo: state.run.bestCombo,
    best,
    perfects: state.run.perfects,
    board,
    qualified: qualifies(state.run.score, board),
    pilotName: loadName(),
  });
  hud.setMode('gameover');
  audio.stopEngine();
}

// --------------------------------------------------------------- judgement

function applyJudgement(j) {
  // Attract mode: rings are still marked so the track can advance, but nothing
  // is scored, no shield is spent and no feedback fires.
  if (state.mode !== 'running') return;

  const run = state.run;
  const tier = j.tier;

  if (tier === 'perfect' || tier === 'clean') {
    const { points, multiplier } = computePassScore(j, {
      speed: state.ship.speed,
      combo: run.combo,
    });

    run.score += points;
    run.passes += 1;
    // Only a PERFECT feeds the streak. A clean pass scores with the streak as
    // it stood before this pass, then breaks the chain — bestCombo still
    // remembers the highest streak actually reached.
    run.bestCombo = Math.max(run.bestCombo, run.combo + (tier === 'perfect' ? 1 : 0));
    run.combo = tier === 'perfect' ? run.combo + 1 : 0;
    if (tier === 'perfect') run.perfects += 1;

    audio.playPass(tier);
    effects.passBurst(j.ring, tier);
    hud.popup(tier === 'perfect' ? `PERFECT +${points}` : `+${points}`, {
      tier, points, multiplier,
    });
    hud.setScore(run.score);
    if (tier === 'perfect') hud.setCombo(multiplier, run.combo);
    else hud.setCombo(1, 0);
    return;
  }

  // clip or miss — both cost a shield, differently.
  run.combo = 0;
  if (tier === 'clip') run.clips += 1; else run.misses += 1;
  hud.setCombo(1, 0);
  hud.popup(tier === 'clip' ? 'CLIPPED' : 'MISSED', { tier, points: 0 });

  let destroyed = false;
  if (shields.canHit(state)) {
    state.run.invulnUntil = state.time + CONFIG.run.invulnTime;
    destroyed = shields.hit(1).destroyed;
    state.run.shields = shields.value(state);
    hud.setShields(shields.value(state), CONFIG.run.maxShields);
  } else {
    hud.toast('Shield recovering');
  }

  const slow = tier === 'clip' ? CONFIG.run.clipSlowdown : CONFIG.run.missSlowdown;
  state.ship.speed = Math.max(CONFIG.ship.hitSpeedFloor, state.ship.speed * slow);

  chaseCamera.shake(tier === 'clip' ? CONFIG.camera.shakeOnClip : CONFIG.camera.shakeOnMiss);
  hud.flash(
    CONFIG.effects.crash.flashColor,
    tier === 'clip' ? CONFIG.effects.crash.flashOpacity * 0.6 : CONFIG.effects.crash.flashOpacity,
  );

  _burstPos.copy(tier === 'clip' ? j.crossPoint : state.ship.position);
  effects.crash(_burstPos, tier === 'clip' ? 0.5 : 1);

  if (tier === 'clip') audio.playPass('clip'); else audio.playCrash();

  if (destroyed) endRun();
}

function judgeAndScore() {
  const ring = state.rings.next;
  if (!ring) return;

  let j = judgePass(_prevPos, state.ship.position, ring, CONFIG.ship.radius);

  if (!j && safetyCheck(state.ship.position, ring) === 'miss') {
    ring.judged = true;
    ring.status = 'missed';
    j = {
      tier: 'miss',
      ring,
      radialDistance: Infinity,
      accuracy: 0,
      crossPoint: _burstPos.copy(ring.position),
    };
  }

  if (j) applyJudgement(j);
}

// ------------------------------------------------------------------- keys

function handleGlobalKeys() {
  if (input.consumePress('mute')) {
    const muted = !audio.isMuted();
    audio.setMuted(muted);
    hud.toast(muted ? 'Sound off' : 'Sound on');
  }

  if (input.consumePress('pause')) {
    if (state.mode === 'running') pauseRun();
    else if (state.mode === 'paused') resumeRun();
  }

  if (input.consumePress('restart')) {
    if (state.mode !== 'menu') beginRun();
  }
}

// ------------------------------------------------------------------ frame

function onFrame(dt, elapsed) {
  state.dt = dt;
  state.time = elapsed;

  input.update();
  state.input.steerX = input.state.steerX;
  state.input.steerY = input.state.steerY;
  state.input.boost = input.state.boost;

  handleGlobalKeys();

  state.camPos.copy(chaseCamera.camera.position);
  if (state.mode === 'running' || state.mode === 'menu') {
    _prevPos.copy(state.ship.position);

    if (state.mode === 'menu') {
      // Attract flight: assist only, no player input.
      state.input.steerX = 0;
      state.input.steerY = 0;
      state.input.boost = false;
    } else {
      state.runTime += dt;
    }

    ship.update(dt, state);
    judgeAndScore();
    track.update(dt, state);

    effects.update(dt, state);
    starfield.update(dt, state);
    nebula.update(dt, state);
    audio.setEngine(state.ship.speed, state.input.boost);
    hud.update(dt, state);

    if (state.rings.index !== lastRingIndex) {
      lastRingIndex = state.rings.index;
      hud.setRing(lastRingIndex);
      hud.setSpeed(state.ship.speed, SHIP_DERIVED.boostMax);
    }
  }

  chaseCamera.update(dt, state);
  render();
}

function render() {
  if (composer) composer.render();
  else renderer.render(scene, chaseCamera.camera);
}

// ------------------------------------------------------------------ resize

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio));
  renderer.setSize(w, h, false);
  if (composer) composer.setSize(w, h);
  chaseCamera.resize(w / h);
}

// -------------------------------------------------------------------- boot

hud.bind('start', beginRun);
hud.bind('resume', resumeRun);
hud.bind('restart', beginRun);
hud.bind('menu', toMenu);
hud.bind('quit', toMenu);

window.addEventListener('resize', onResize);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRun();
});

// Browsers refuse to start an AudioContext outside a user gesture.
function unlockAudioOnce() {
  audio.unlock();
  window.removeEventListener('pointerdown', unlockAudioOnce);
  window.removeEventListener('keydown', unlockAudioOnce);
}
window.addEventListener('pointerdown', unlockAudioOnce);
window.addEventListener('keydown', unlockAudioOnce);

const loop = createLoop({ onFrame });

syncBest();
hud.setMode('menu');
toMenu();
onResize();
loop.start();