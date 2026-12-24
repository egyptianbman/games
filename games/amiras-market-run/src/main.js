// Amira's Market Run — game glue: renderer, camera rig, input, the packing
// state machine and the driving loop. Pure rules live in drive-sim.js,
// route.js, orders.js and config.js.

import * as THREE from 'three';
import {
  DEPOT, INTERACT, ROAD, TRUCK, TRAFFIC_RADIUS,
  BARRIER_RADIUS, HEARTS, INVULN_TIME, MAX_FORWARD_SPEED, STORAGE_KEYS,
} from './config.js';
import {
  ROUTE, RUNS, RUN_BY_ID, chooseRunId, routePose, nearestOnRoute,
} from './route.js';
import { generateOrder, FOOD_BY_ID } from './orders.js';
import { createDriveSim } from './drive-sim.js';
import { createDepot } from './art/depot.js';
import { createTown } from './art/town.js';
import { createCharacter, createTruck, createTrafficCar, createBarrier } from './art/actors.js';
import { createFX } from './art/fx.js';
import {
  damp, clamp, lerp, easeInOutCubic, easeOutBack, angleDelta,
} from './art/kit.js';
import { createAudio } from './audio.js';
import { createHUD } from './hud.js';

/* ============================================================
   Small helpers
   ============================================================ */
const $ = (id) => document.getElementById(id);

function readBest() {
  try {
    const n = parseInt(window.localStorage.getItem(STORAGE_KEYS.best), 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
function writeBest(v) {
  try { window.localStorage.setItem(STORAGE_KEYS.best, String(v)); } catch { /* session only */ }
}
function dist2(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }

/* ============================================================
   Renderer, scene, lights
   ============================================================ */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe7f6, 46, 235);

const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 700);
scene.add(camera);

const hemi = new THREE.HemisphereLight(0xe3f3ff, 0xffdfb2, 1.18);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff0d2, 2.35);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 95;
sun.shadow.camera.left = -27;
sun.shadow.camera.right = 27;
sun.shadow.camera.top = 27;
sun.shadow.camera.bottom = -27;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);

const rim = new THREE.DirectionalLight(0xbfe2ff, 0.38);
rim.position.set(-16, 12, -22);
scene.add(rim);

/* ============================================================
   World cast
   ============================================================ */
const world = new THREE.Group();
world.name = 'world';
scene.add(world);

const depot = createDepot();
world.add(depot.group);

const town = createTown();
world.add(town.group);

const fx = createFX(world);

const player = createCharacter();
world.add(player.group);

const truck = createTruck();
world.add(truck.group);

const TRAFFIC_POOL = Math.max(...RUNS.map((r) => r.traffic.length));
const BARRIER_POOL = Math.max(...RUNS.map((r) => r.barriers.length));
const traffic = Array.from({ length: TRAFFIC_POOL }, (_, i) => {
  const cfg = RUNS[0].traffic[i] || { lane: ROAD.lane, s: 24 + i * 10, dir: -1, speed: 3.4, color: 0x58b7ff };
  const mesh = createTrafficCar(cfg.color);
  world.add(mesh.group);
  mesh.group.visible = false;
  return { ...cfg, s0: cfg.s, s: cfg.s, mesh, x: 0, z: 0, yaw: 0 };
});

const barriers = Array.from({ length: BARRIER_POOL }, (_, i) => {
  const cfg = RUNS[0].barriers[i] || { s: 70 + i * 3, lane: -2.1 };
  const mesh = createBarrier();
  world.add(mesh.group);
  const pose = routePose(RUNS[0].route, cfg.s, cfg.lane);
  mesh.group.position.set(pose.x, 0.02, pose.z);
  mesh.group.rotation.y = pose.yaw;
  mesh.group.visible = false;
  return { ...cfg, mesh, x: pose.x, z: pose.z };
});

/* ============================================================
   Audio + HUD
   ============================================================ */
const audio = createAudio();
const hud = createHUD({
  onPlay: () => startFromMenu(),
  onResume: () => { clickSound(); setPaused(false); },
  onRestart: () => restartOrder(),
  onMenu: () => goMenu(),
  onNext: () => nextOrder(),
  onRetry: () => retryOrder(),
  onPause: () => { clickSound(); togglePause(); },
  onMute: () => toggleMute(),
  onReset: () => { if (state.phase === 'drive' && drive.sub === 'driving') { audio.play('click'); resetTruck(false); } },
  onAction: () => doAction(),
});

function clickSound() {
  audio.unlock();
  audio.play('click');
}

/* ============================================================
   Game state
   ============================================================ */
const state = {
  phase: 'menu', // menu | pack | drive | delivered | failed
  paused: false,
  orderNumber: 1,
  streak: 0,
  delivered: 0,
  orderIds: [],
  hearts: HEARTS,
  best: readBest(),
};
hud.setBest(state.best);

let transitioning = false;
let lastOrderIds = [];

const pack = {
  sub: 'collect', // collect | sealing | ready | carry | bayFly | truckSpawn | done
  time: 0,
  packedIds: [],
  tossing: null,
  from: new THREE.Vector3(),
  fromRotY: 0,
  to: new THREE.Vector3(),
  slot: 0,
};

const walker = {
  x: DEPOT.playerStart.x,
  z: DEPOT.playerStart.z,
  yaw: DEPOT.playerStart.yaw,
  speed: 0,
  radius: 0.36,
  stepTimer: 0,
};

/** What the player is holding: null | {kind:'food', id, station, mesh} | {kind:'box'} */
let carry = null;

const sim = createDriveSim(ROUTE);
let activeRun = RUN_BY_ID.market;
let lastRunId = null;
const drive = {
  sub: 'idle', // idle | driving | delivering | failed | done
  time: 0,
  invuln: 0,
  throttle: false,
  offroadTime: 0,
  warnCd: 0,
  dustTimer: 0,
  smokeTimer: 0,
  unloadFrom: new THREE.Vector3(),
  unloadTo: new THREE.Vector3(),
  boxTmp: new THREE.Vector3(),
  unloadDone: false,
  confetti2: false,
  orbitCenter: new THREE.Vector3(),
  orbitAngle: 0,
};

const TRAFFIC_S_MIN = 16;

/* ============================================================
   Colliders for Amira walking around the depot
   ============================================================ */
const colliders = [];
{
  const t = DEPOT.table;
  colliders.push({ minX: t.x - t.w / 2, maxX: t.x + t.w / 2, minZ: t.z - t.d / 2, maxZ: t.z + t.d / 2 });
  for (const s of DEPOT.stations) {
    colliders.push({ minX: s.x - s.w / 2 - 0.05, maxX: s.x + s.w / 2 + 0.05, minZ: s.z - s.d / 2 - 0.05, maxZ: s.z + s.d / 2 + 0.05 });
  }
}

/* ============================================================
   Camera rig
   ============================================================ */
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const flyFromPos = new THREE.Vector3();
const flyFromLook = new THREE.Vector3();
let flyFromFov = 46;
const chasePosV = new THREE.Vector3();
const chaseLookV = new THREE.Vector3();
const orbitPos = new THREE.Vector3();
const orbitLook = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
let cameraMode = 'menu';
let cameraTime = 0;
let cameraShake = 0;

// Third-person packing camera: a fixed-orientation follow rig tucked south
// of Amira, looking slightly north over her shoulder into the depot. Keeping
// the camera unrotated keeps world-relative WASD / joystick movement intuitive.
const packCamOffset = new THREE.Vector3(0.58, 3.12, 5.35);
const packPosTarget = new THREE.Vector3();
const packLookTarget = new THREE.Vector3();
let packCamFov = 46;
let packCamAspect = -1;
let packLookAhead = 1.55;
let packLookHeight = 1.12;

function packDesiredInto(outPos, outLook) {
  outPos.set(walker.x + packCamOffset.x, packCamOffset.y, walker.z + packCamOffset.z);
  outLook.set(walker.x - packCamOffset.x * 0.35, packLookHeight, walker.z - packLookAhead);
}

function snapPackCamera() {
  packDesiredInto(camPos, camLook);
}

function computePackCamera(snap = false) {
  const aspect = camera.aspect;
  packCamAspect = aspect;
  // Squeeze the rig back and widen the lens on portrait phones so Amira and
  // the depot around her still fit above the touch controls.
  const portrait = clamp((1.04 - aspect) / 0.46, 0, 1);
  packCamFov = lerp(46, 56, portrait);
  packCamOffset.set(
    lerp(0.58, 0.42, portrait),
    lerp(3.12, 3.68, portrait),
    lerp(5.35, 6.9, portrait),
  );
  packLookAhead = lerp(1.55, 1.18, portrait);
  packLookHeight = lerp(1.12, 1.02, portrait);
  if (snap) snapPackCamera();
}
computePackCamera();

function setFov(f) {
  if (Math.abs(camera.fov - f) > 0.01) {
    camera.fov = f;
    camera.updateProjectionMatrix();
  }
}

function chaseDesired(x, z, yaw, outPos, outLook) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  outPos.set(x - fx * 8.8, 4.7, z - fz * 8.8);
  outLook.set(x + fx * 3.0, 1.65, z + fz * 3.0);
}

function applyCamera(pos, look, shake = 0) {
  camera.position.copy(pos);
  if (shake > 0.001) {
    const s = shake * 0.34;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.position.z += (Math.random() - 0.5) * s;
  }
  camera.lookAt(look);
}

function updateCamera(dt, t) {
  cameraTime += dt;
  if (cameraMode === 'menu') {
    const a = 0.46 + Math.sin(t * 0.07) * 0.34;
    const R = 16.4;
    const H = 8.3;
    camPos.set(1.2 + Math.sin(a) * R, H, Math.cos(a) * R);
    camLook.set(0.8, 1.6, -0.2);
    setFov(46);
    applyCamera(camPos, camLook, 0);
    return;
  }
  if (cameraMode === 'pack') {
    if (Math.abs(packCamAspect - camera.aspect) > 1e-4) computePackCamera();
    packDesiredInto(packPosTarget, packLookTarget);
    const kp = 1 - Math.exp(-7.0 * dt);
    const kl = 1 - Math.exp(-9.5 * dt);
    camPos.lerp(packPosTarget, kp);
    camLook.lerp(packLookTarget, kl);
    setFov(packCamFov);
    applyCamera(camPos, camLook, 0);
    return;
  }
  if (cameraMode === 'flyToDrive') {
    const pose = routePose(activeRun.route, 0, 0);
    chaseDesired(pose.x, pose.z, pose.yaw, chasePosV, chaseLookV);
    const k = easeInOutCubic(clamp(pack.time / 1.35, 0, 1));
    camPos.lerpVectors(flyFromPos, chasePosV, k);
    camLook.lerpVectors(flyFromLook, chaseLookV, k);
    setFov(lerp(flyFromFov, 56, k));
    applyCamera(camPos, camLook, 0);
    return;
  }
  if (cameraMode === 'chase') {
    chaseDesired(sim.state.x, sim.state.z, sim.state.yaw, chasePosV, chaseLookV);
    const kp = 1 - Math.exp(-6.5 * dt);
    const kl = 1 - Math.exp(-9 * dt);
    camPos.lerp(chasePosV, kp);
    camLook.lerp(chaseLookV, kl);
    if (camPos.y < 1.45) camPos.y = 1.45;
    setFov(56);
    applyCamera(camPos, camLook, cameraShake);
    return;
  }
  if (cameraMode === 'orbitDelivered' || cameraMode === 'orbitFailed') {
    const delivered = cameraMode === 'orbitDelivered';
    const R = delivered ? 11.8 : 9.0;
    const H = delivered ? 5.3 : 4.5;
    const a = drive.orbitAngle + (delivered ? Math.sin(cameraTime * 0.24) * 0.26 : cameraTime * 0.16);
    orbitPos.set(drive.orbitCenter.x + Math.sin(a) * R, H, drive.orbitCenter.z + Math.cos(a) * R);
    orbitLook.set(drive.orbitCenter.x, delivered ? 1.6 : 1.35, drive.orbitCenter.z - (delivered ? 1.9 : 0.2));
    const k = 1 - Math.exp(-2.4 * dt);
    camPos.lerp(orbitPos, k);
    camLook.lerp(orbitLook, k);
    setFov(48);
    applyCamera(camPos, camLook, cameraShake);
    return;
  }
}

/* ============================================================
   Sun shadow focus
   ============================================================ */
const sunFocus = new THREE.Vector3(2, 0, 0.8);
function updateSun(dt) {
  let tx = 2;
  let tz = 0.8;
  if (state.phase === 'drive' || state.phase === 'delivered' || state.phase === 'failed') {
    tx = state.phase === 'drive' ? sim.state.x : drive.orbitCenter.x;
    tz = state.phase === 'drive' ? sim.state.z : drive.orbitCenter.z;
  }
  const k = 1 - Math.exp(-5 * Math.max(dt, 0.0001));
  sunFocus.x += (tx - sunFocus.x) * k;
  sunFocus.z += (tz - sunFocus.z) * k;
  sun.position.set(sunFocus.x + 16, 29, sunFocus.z + 13);
  sun.target.position.set(sunFocus.x, 0, sunFocus.z);
  sun.target.updateMatrixWorld();
}

/* ============================================================
   Audio state
   ============================================================ */
function updateAudioState() {
  const musicOn = !state.paused && state.phase !== 'drive';
  audio.setMusic(musicOn);
  if (state.paused || state.phase !== 'drive') audio.setEngine(false);
}
function toggleMute() {
  audio.unlock();
  const m = audio.toggleMuted();
  hud.setMuted(m);
  if (!m) audio.play('click');
}

/* ============================================================
   Hazards
   ============================================================ */
function placeTraffic(c) {
  const p = routePose(activeRun.route, c.s, c.lane);
  c.x = p.x;
  c.z = p.z;
  c.yaw = c.dir > 0 ? p.yaw : p.yaw + Math.PI;
  c.mesh.group.position.set(p.x, 0.02, p.z);
  c.mesh.group.rotation.y = c.yaw;
}

function configureHazards(run) {
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    const cfg = run.traffic[i];
    if (!cfg) { c.mesh.group.visible = false; continue; }
    c.lane = cfg.lane;
    c.dir = cfg.dir;
    c.speed = cfg.speed;
    c.s0 = cfg.s;
    c.s = cfg.s;
    c.mesh.setColor(cfg.color);
    placeTraffic(c);
    c.mesh.group.visible = false;
  }
  for (let i = 0; i < barriers.length; i++) {
    const b = barriers[i];
    const cfg = run.barriers[i];
    if (!cfg) { b.mesh.group.visible = false; continue; }
    b.s = cfg.s;
    b.lane = cfg.lane;
    const pose = routePose(run.route, cfg.s, cfg.lane);
    b.x = pose.x;
    b.z = pose.z;
    b.faceYaw = pose.yaw;
    b.mesh.group.position.set(pose.x, 0.02, pose.z);
    b.mesh.group.rotation.y = pose.yaw;
    b.mesh.group.visible = false;
  }
}

function applyRun(run) {
  activeRun = run;
  sim.setRoute(run.route);
  town.setDestination(run);
  hud.setDestination(run);
  configureHazards(run);
}

function resetHazardsForDrive() {
  for (const c of traffic) {
    c.s = c.s0;
    placeTraffic(c);
    c.mesh.group.visible = true;
  }
  for (const b of barriers) b.mesh.group.visible = true;
}

function updateTraffic(dt) {
  const maxS = activeRun.route.length - 5;
  for (const c of traffic) {
    c.s += c.dir * c.speed * dt;
    if (c.s > maxS) c.s -= (maxS - TRAFFIC_S_MIN);
    if (c.s < TRAFFIC_S_MIN) c.s += (maxS - TRAFFIC_S_MIN);
    placeTraffic(c);
    c.mesh.update(dt, c.speed);
  }
}

function truckHazardOverlap(hx, hz, hr) {
  const r = TRUCK.collisionRadius + hr;
  const fx = -Math.sin(sim.state.yaw);
  const fz = -Math.cos(sim.state.yaw);
  const span = TRUCK.collisionHalfSpan;
  let best = null;
  let bestD = Infinity;
  for (const o of [-span, 0, span]) {
    const cx = sim.state.x + fx * o;
    const cz = sim.state.z + fz * o;
    const dx = cx - hx;
    const dz = cz - hz;
    const d = Math.hypot(dx, dz);
    if (d < r && d < bestD) {
      bestD = d;
      best = { cx, cz, dx, dz, d };
    }
  }
  return best;
}

function checkCollisions() {
  for (const c of traffic) {
    const hit = truckHazardOverlap(c.x, c.z, TRAFFIC_RADIUS);
    if (hit) { handleHit(c.x, c.z, c.yaw, hit); return; }
  }
  for (const b of barriers) {
    const hit = truckHazardOverlap(b.x, b.z, BARRIER_RADIUS);
    if (hit) { handleHit(b.x, b.z, b.faceYaw || 0, hit); return; }
  }
}

function handleHit(hx, hz, hyaw, hit) {
  state.hearts = Math.max(0, state.hearts - 1);
  hud.setHearts(state.hearts);
  audio.play('crash');
  audio.play('hurt');
  hud.flashHurt();
  cameraShake = 0.62;
  let dx = hit.cx - hx;
  let dz = hit.cz - hz;
  let d = Math.hypot(dx, dz);
  if (d < 0.001) {
    dx = Math.sin(sim.state.yaw);
    dz = Math.cos(sim.state.yaw);
    d = 1;
  }
  dx /= d;
  dz /= d;
  sim.applyHit(dx * 1.0, dz * 1.0, -2.2);
  const p = tmpV.set(hit.cx, 1.05, hit.cz);
  fx.sparkle(p, { count: 18, speed: 3.8, up: 2.2, size: 1.15 });
  fx.puff(p, { count: 7, size: 1.25, speed: 2.0 });
  fx.ring(new THREE.Vector3(hit.cx, 0.08, hit.cz), { color: 0xff6b6b, from: 0.4, to: 2.4, life: 0.45 });
  drive.offroadTime = 0;
  if (state.hearts <= 0) {
    failRun();
    return;
  }
  drive.invuln = INVULN_TIME;
  hud.toast(state.hearts === 2 ? 'Ouch! 2 hearts left — keep going!' : 'Careful! Only 1 heart left!', 'bad', 1700);
}

/* ============================================================
   Orders / scene reset
   ============================================================ */
function nextOrderIds(avoid = null) {
  const same = (a, b) => {
    if (!b) return false;
    const sa = new Set(a);
    return b.every((id) => sa.has(id));
  };
  let ids = generateOrder();
  for (let i = 0; i < 8 && same(ids, avoid); i++) ids = generateOrder();
  return ids;
}

function resetOrderScene(orderIds) {
  // Clear any mid-air carried / tossed food so nothing leaks between rounds.
  if (pack.tossing && pack.tossing.mesh && pack.tossing.mesh.parent) {
    pack.tossing.mesh.parent.remove(pack.tossing.mesh);
  }
  if (carry && carry.kind === 'food' && carry.mesh && carry.mesh.parent) {
    carry.mesh.parent.remove(carry.mesh);
  }
  pack.tossing = null;
  carry = null;

  // Box back under the depot at its home on the table.
  if (depot.box.group.parent !== depot.group) depot.group.add(depot.box.group);
  depot.resetBox();
  depot.boxRing.visible = true;
  depot.setBayVisible(false);
  depot.resetFoods(orderIds);

  // Amira at the start line.
  player.group.visible = true;
  walker.x = DEPOT.playerStart.x;
  walker.z = DEPOT.playerStart.z;
  walker.yaw = DEPOT.playerStart.yaw;
  walker.speed = 0;
  walker.stepTimer = 0;
  player.group.position.set(walker.x, 0.02, walker.z);
  player.group.rotation.y = walker.yaw;

  pack.sub = 'collect';
  pack.time = 0;
  pack.packedIds = [];

  // Truck tucked away at the bay pose until summoned.
  truck.group.visible = false;
  truck.group.scale.setScalar(1);
  const p0 = routePose(activeRun.route, 0, 0);
  truck.group.position.set(p0.x, 0.02, p0.z);
  truck.group.rotation.y = p0.yaw;
  truck.suspension.position.y = 0;
  truck.suspension.rotation.x = 0;

  // Hazards off the stage until the drive begins.
  for (const c of traffic) { c.s = c.s0; c.mesh.group.visible = false; }
  for (const b of barriers) b.mesh.group.visible = false;

  fx.clear();
}

/* ============================================================
   Walking + packing controls
   ============================================================ */
const keys = new Set();

function releaseAllInputs() {
  keys.clear();
  hud.releaseTouchState();
}

function moveWithColliders(dx, dz) {
  const r = walker.radius;
  const B = DEPOT.bounds;
  let x = walker.x + dx;
  let z = walker.z;
  for (const b of colliders) {
    if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) {
      x = x < (b.minX + b.maxX) / 2 ? b.minX - r : b.maxX + r;
    }
  }
  z = walker.z + dz;
  for (const b of colliders) {
    if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) {
      z = z < (b.minZ + b.maxZ) / 2 ? b.minZ - r : b.maxZ + r;
    }
  }
  x = clamp(x, B.minX + r, B.maxX - r);
  z = clamp(z, B.minZ + r, B.maxZ - r);
  walker.x = x;
  walker.z = z;
}

function updateWalker(dt, t, allowInput) {
  let ix = 0;
  let iz = 0;
  if (allowInput) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    const j = hud.joystick;
    if (j.active || Math.hypot(j.x, j.y) > 0.06) {
      ix += j.x;
      iz += j.y;
    }
  }
  let len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; len = 1; }
  const moving = len > 0.08;
  walker.speed = damp(walker.speed, moving ? 5.0 : 0, moving ? 15 : 19, dt);
  if (moving) {
    const targetYaw = Math.atan2(ix, iz);
    walker.yaw += angleDelta(walker.yaw, targetYaw) * Math.min(1, 13 * dt);
    const step = walker.speed * dt * len;
    if (step > 0.0001) moveWithColliders((ix / len) * step, (iz / len) * step);
    walker.stepTimer -= dt;
    if (walker.stepTimer <= 0) {
      walker.stepTimer = 0.27;
      audio.play('step');
      fx.puff(new THREE.Vector3(walker.x, 0.14, walker.z), { count: 1, size: 0.45, life: 0.32, speed: 0.35, vy: 0.35 });
    }
  } else {
    walker.stepTimer = 0;
  }
}

function getPackAction() {
  if (transitioning || state.paused || state.phase !== 'pack') return null;
  if (pack.tossing) return null;
  if (pack.sub === 'collect') {
    if (carry && carry.kind === 'food') {
      const bh = DEPOT.boxHome;
      if (dist2(walker.x, walker.z, bh.x, bh.z) <= INTERACT.box) {
        return { key: 'box', icon: '📦', label: 'Put in box' };
      }
      return null;
    }
    if (!carry) {
      let bestI = -1;
      let bestD = Infinity;
      for (let i = 0; i < 3; i++) {
        if (!depot.stationFoods[i]) continue;
        const a = depot.anchors.stations[i];
        const d = dist2(walker.x, walker.z, a.x, a.z);
        if (d <= INTERACT.food && d < bestD) { bestD = d; bestI = i; }
      }
      if (bestI >= 0) {
        const f = depot.stationFoods[bestI];
        const food = FOOD_BY_ID[f.id];
        return { key: `food:${bestI}`, icon: food ? food.emoji : '🧺', label: `Pick up ${food ? food.name : 'food'}`, station: bestI };
      }
    }
    return null;
  }
  if (pack.sub === 'ready' && !carry) {
    const bh = DEPOT.boxHome;
    if (dist2(walker.x, walker.z, bh.x, bh.z) <= INTERACT.box) {
      return { key: 'grab', icon: '📦', label: 'Grab the box' };
    }
    return null;
  }
  if (pack.sub === 'carry' && carry && carry.kind === 'box') {
    const c = DEPOT.cargoWorld;
    if (dist2(walker.x, walker.z, c.x, c.z) <= INTERACT.bay) {
      return { key: 'bay', icon: '🚚', label: 'Load the truck' };
    }
  }
  return null;
}

function updatePackHUD(action) {
  if (action) hud.showAction({ icon: action.icon, label: action.label }); else hud.hideAction();

  if (action) {
    if (action.key === 'box') hud.setHint('📦', 'Drop it in the magic box!');
    else if (action.key === 'bay') hud.setHint('🚚', 'Load the box into the truck bay!');
    else if (action.key === 'grab') hud.setHint('📦', 'Lift the sealed box and carry it to the truck!');
    else {
      const f = depot.stationFoods[action.station];
      const food = f && FOOD_BY_ID[f.id];
      hud.setHint(action.icon, `Pick up the ${food ? food.name : 'food'} for the order!`);
    }
  } else if (pack.tossing) {
    hud.setHint('✨', 'Watch it land in the magic box!');
  } else if (carry && carry.kind === 'food') {
    hud.setHint('🏃', 'Carry the food to the magic box on the table.');
  } else if (carry && carry.kind === 'box') {
    hud.setHint('🚚', 'Carry the box to the glowing truck bay!');
  } else if (pack.sub === 'ready') {
    hud.setHint('📦', 'Box sealed! Walk up to the table and grab it.');
  } else if (pack.sub === 'sealing') {
    hud.setHint('✨', 'Taping up your box — you can keep moving!');
  } else if (pack.sub === 'bayFly') {
    hud.setHint('🚚', 'Here comes your truck!');
  } else if (pack.sub === 'truckSpawn') {
    hud.setHint('🚚', `Hop in! Time to drive to ${activeRun.name}!`);
  } else if (pack.sub === 'collect') {
    hud.setHint('🧺', 'Pick up the foods on your ticket and bring them to the magic box.');
  }

  hud.updateChips(pack.packedIds, carry && carry.kind === 'food' ? carry.id : null);
  const step = pack.sub === 'truckSpawn' ? 'drive'
    : (pack.sub === 'carry' || pack.sub === 'bayFly') ? 'load' : 'pack';
  hud.setStep(step);
}

function pickFood(i) {
  const entry = depot.stationFoods[i];
  if (!entry) return;
  const anchor = depot.anchors.stations[i];
  const mesh = depot.takeFood(i);
  if (!mesh) return;
  carry = { kind: 'food', id: entry.id, station: i, mesh };
  player.group.add(mesh);
  mesh.position.set(0, 2.04, 0.06);
  mesh.rotation.set(0.12, 0.4, -0.1);
  mesh.scale.setScalar(0.88);
  audio.play('pickup');
  fx.sparkle(new THREE.Vector3(anchor.x, anchor.y + 0.35, anchor.z), { count: 9, speed: 1.7, up: 1.5, size: 0.8 });
}

function putFoodInBox() {
  if (!carry || carry.kind !== 'food') return;
  const item = carry;
  carry = null;
  const slot = pack.packedIds.length;
  const to = depot.box.getSlotWorld(slot, new THREE.Vector3());
  const from = new THREE.Vector3();
  item.mesh.getWorldPosition(from);
  const startScale = item.mesh.scale.x;
  world.attach(item.mesh);
  pack.tossing = {
    item,
    mesh: item.mesh,
    from,
    to,
    t: 0,
    dur: 0.5,
    slot,
    startScale,
  };
}

function updateToss(dt) {
  const ts = pack.tossing;
  if (!ts) return;
  ts.t += dt;
  const k = clamp(ts.t / ts.dur, 0, 1);
  const e = easeInOutCubic(k);
  tmpV.lerpVectors(ts.from, ts.to, e);
  tmpV.y += Math.sin(k * Math.PI) * 1.15;
  ts.mesh.position.copy(tmpV);
  ts.mesh.rotation.y += dt * 6;
  ts.mesh.rotation.x = Math.sin(k * Math.PI) * 0.7;
  ts.mesh.scale.setScalar(lerp(ts.startScale, 0.78, e));
  if (k < 1) return;

  pack.tossing = null;
  const idx = ts.slot;
  depot.box.addFood(ts.mesh, idx);
  depot.box.kick(0.85);
  pack.packedIds.push(ts.item.id);
  audio.play('pack');
  const top = depot.box.getSlotWorld(idx, new THREE.Vector3()).add(new THREE.Vector3(0, 0.3, 0));
  fx.sparkle(top, { count: 12, speed: 2.3, up: 2.2, size: 0.95 });
  fx.ring(new THREE.Vector3(DEPOT.boxHome.x, DEPOT.table.h + 0.02, DEPOT.boxHome.z), { color: 0xffd75e, from: 0.3, to: 1.7, life: 0.45 });

  if (pack.packedIds.length >= 3) {
    startSealing();
  } else {
    hud.toast(`${pack.packedIds.length} of 3 packed — nice!`, 'good', 1200);
  }
}

function startSealing() {
  pack.sub = 'sealing';
  pack.time = 0;
  hud.hideAction();
  audio.play('seal');
}

function grabPackedBox() {
  if (pack.sub !== 'ready' || carry) return;
  depot.boxRing.visible = false;
  pack.sub = 'carry';
  pack.time = 0;
  carry = { kind: 'box' };
  depot.setBayVisible(true);
  const bh = DEPOT.boxHome;
  fx.sparkle(new THREE.Vector3(bh.x, bh.y + 0.35, bh.z), { count: 12, speed: 2.2, up: 2.0, size: 0.9 });
  player.group.add(depot.box.group);
  depot.box.group.position.set(0, 2.33, 0.05);
  depot.box.group.rotation.set(0, 0, 0);
  depot.box.group.scale.setScalar(1);
  depot.box.kick(0.45);
  audio.play('grab');
  hud.hideAction();
}

function loadBoxIntoTruck() {
  if (pack.sub !== 'carry' || !carry || carry.kind !== 'box') return;
  carry = null;
  pack.sub = 'bayFly';
  pack.time = 0;
  depot.setBayVisible(false);
  player.group.updateWorldMatrix(true, true);
  world.attach(depot.box.group);
  pack.from.copy(depot.box.group.position);
  pack.fromRotY = depot.box.group.rotation.y;
  pack.to.set(DEPOT.cargoWorld.x, DEPOT.cargoWorld.y, DEPOT.cargoWorld.z);
  drive.spawnSpark1 = false;
  drive.spawnHorn = false;
  hud.hideAction();
}

function spawnTruck() {
  // Truck sits at the bay pose; the box snaps onto its cargo anchor.
  const p0 = routePose(activeRun.route, 0, 0);
  truck.group.position.set(p0.x, 0.02, p0.z);
  truck.group.rotation.y = p0.yaw;
  truck.group.scale.setScalar(0.02);
  truck.group.visible = true;
  truck.cargoAnchor.add(depot.box.group);
  depot.box.group.position.set(0, 0, 0);
  depot.box.group.rotation.set(0, 0, 0);
  depot.box.group.scale.setScalar(1);
  player.group.visible = false;
  fx.puff(new THREE.Vector3(walker.x, 0.5, walker.z), { count: 8, size: 1.0, speed: 1.4 });
  fx.ring(new THREE.Vector3(DEPOT.bay.x, 0.09, DEPOT.bay.z), { color: 0xffd75e, from: 0.6, to: 3.4, life: 0.7 });
}

function startDriving() {
  state.phase = 'drive';
  drive.sub = 'driving';
  drive.time = 0;
  drive.invuln = 0;
  drive.offroadTime = 0;
  drive.warnCd = 0;
  drive.dustTimer = 0;
  drive.throttle = false;
  cameraShake = 0;
  pack.sub = 'done';

  const p0 = routePose(activeRun.route, 0, 0);
  sim.setPose(p0.x, p0.z, p0.yaw);
  truck.group.scale.setScalar(1);
  truck.group.visible = true;
  resetHazardsForDrive();

  hud.setPhase('drive');
  hud.setStep('drive');
  hud.setDrivingActive(true);
  state.hearts = HEARTS;
  hud.setHearts(HEARTS);
  hud.setDistance(distToZone());
  hud.setSpeed(0);
  hud.hideAction();
  hud.hideHint();
  hud.toast(`Deliver the box to ${activeRun.name}!`, 'info', 2200);

  chaseDesired(sim.state.x, sim.state.z, sim.state.yaw, chasePosV, chaseLookV);
  camPos.copy(chasePosV);
  camLook.copy(chaseLookV);
  cameraMode = 'chase';
  updateAudioState();
}

/* ============================================================
   Driving / delivering / failing
   ============================================================ */
function distToZone() {
  const z = activeRun.zone;
  return Math.max(0, Math.hypot(sim.state.x - z.x, sim.state.z - z.z) - z.radius);
}

function syncTruckFromSim(dt, t) {
  const s = sim.state;
  truck.group.position.set(s.x, 0.02, s.z);
  truck.group.rotation.y = s.yaw;
  truck.update(dt, t, { speed: s.speed, accel: s.accel, steer: s.steer, offroad: s.offroad });
}

function resetTruck(auto = false) {
  if (state.phase !== 'drive' || drive.sub !== 'driving' || state.paused || transitioning) return;
  const near = nearestOnRoute(activeRun.route, sim.state.x, sim.state.z);
  const s = clamp(near.s - 1.0, 0.3, activeRun.route.length - 6);
  const lateral = s < 3 ? 0 : ROAD.lane;
  sim.resetAt(s, lateral);
  drive.invuln = Math.max(drive.invuln, 1.0);
  drive.offroadTime = 0;
  drive.warnCd = 0;
  drive.throttle = false;
  cameraShake = 0;
  truck.group.visible = true;
  chaseDesired(sim.state.x, sim.state.z, sim.state.yaw, chasePosV, chaseLookV);
  camPos.copy(chasePosV);
  camLook.copy(chaseLookV);
  fx.puff(new THREE.Vector3(sim.state.x, 0.3, sim.state.z), { count: 8, size: 1.1, speed: 1.6 });
  fx.sparkle(new THREE.Vector3(sim.state.x, 1.3, sim.state.z), { count: 10, speed: 2.2, size: 0.9 });
  audio.play('click');
  hud.toast(auto ? 'Whoops! Back on the road.' : 'Back on the road!', 'info', 1300);
}

function startDelivering() {
  drive.sub = 'delivering';
  drive.time = 0;
  drive.unloadDone = false;
  drive.confetti2 = false;
  drive.invuln = 0;
  truck.group.visible = true;
  hud.setDrivingActive(false);
  hud.setSpeed(0);
  hud.hideAction();
  hud.hideHint();

  world.attach(depot.box.group);
  drive.unloadFrom.copy(depot.box.group.position);
  drive.unloadTo.set(activeRun.unload.x, activeRun.unload.y, activeRun.unload.z);

  audio.play('horn');
  audio.play('deliver');
  audio.setEngine(false);
  const dz = activeRun.zone;
  fx.burstConfetti(new THREE.Vector3(dz.x + 1.2, 2.4, dz.z - 1.0), { count: 90, power: 1.15, radius: 2.4 });
  fx.ring(new THREE.Vector3(sim.state.x, 0.1, sim.state.z), { color: 0x66e6a0, from: 0.8, to: 3.4, life: 0.7 });
  hud.toast(`You made it to ${activeRun.name}!`, 'good', 1800);
}

function updateDelivering(dt) {
  if (!drive.unloadDone) {
    const ud = 0.95;
    const k = clamp(drive.time / ud, 0, 1);
    const e = easeInOutCubic(k);
    drive.boxTmp.lerpVectors(drive.unloadFrom, drive.unloadTo, e);
    drive.boxTmp.y += Math.sin(k * Math.PI) * 1.6;
    depot.box.group.position.copy(drive.boxTmp);
    depot.box.group.rotation.y = e * Math.PI * 2;
    depot.box.group.rotation.z = Math.sin(k * Math.PI) * 0.22;
    if (k >= 1) {
      drive.unloadDone = true;
      depot.box.group.position.copy(drive.unloadTo);
      depot.box.group.rotation.set(0, 0, 0);
      depot.box.kick(0.9);
      audio.play('unload');
      const u = activeRun.unload;
      fx.sparkle(new THREE.Vector3(u.x, u.y + 0.3, u.z), { count: 22, speed: 3.0, up: 2.4, size: 1.1 });
      fx.ring(new THREE.Vector3(u.x, 0.12, u.z), { color: 0x66e6a0, from: 0.4, to: 2.6, life: 0.6 });
    }
  }
  if (!drive.confetti2 && drive.time > 0.55) {
    drive.confetti2 = true;
    const u = activeRun.unload;
    fx.burstConfetti(new THREE.Vector3(u.x, 2.6, u.z + 0.4), { count: 70, power: 1.0, radius: 2.6 });
  }
  if (drive.time > 1.95) finishDelivery();
}

function finishDelivery() {
  if (state.phase !== 'drive') return;
  state.phase = 'delivered';
  drive.sub = 'done';
  state.streak += 1;
  state.delivered += 1;
  if (state.streak > state.best) {
    state.best = state.streak;
    writeBest(state.best);
  }
  hud.setBest(state.best);
  hud.setPhase('delivered');
  hud.setStreak(state.streak);
  const stars = clamp(state.hearts, 1, 3);
  const praise = stars === 3
    ? 'Perfect run! Not a single scratch on the truck.'
    : stars === 2
      ? 'Great driving! Just one little bump along the way.'
      : 'You made it! The goodies are safe and sound.';
  const note = `${activeRun.name} got its goodies! ${praise}`;
  hud.showDelivered({ stars, streak: state.streak, hearts: state.hearts, best: state.best, note });
  audio.play('star');
  cameraMode = 'orbitDelivered';
  cameraTime = 0;
  drive.orbitCenter.set(activeRun.zone.x, 0, activeRun.zone.z - 1.2);
  drive.orbitAngle = 0.62;
  releaseAllInputs();
  updateAudioState();
}

function failRun() {
  if (state.phase !== 'drive') return;
  drive.sub = 'failed';
  drive.time = 0;
  drive.invuln = 0;
  drive.throttle = false;
  truck.group.visible = true;
  hud.setDrivingActive(false);
  releaseAllInputs();
  audio.setEngine(false);
  audio.play('fail');
  fx.puff(new THREE.Vector3(sim.state.x, 1.6, sim.state.z), { count: 12, size: 1.4, speed: 1.6, color: 0xd8dce6 });
  fx.sparkle(new THREE.Vector3(sim.state.x, 1.5, sim.state.z), { count: 16, speed: 3.4, up: 2.2, size: 1.0 });
  cameraShake = 0.55;
}

function finishFail() {
  if (state.phase !== 'drive') return;
  state.phase = 'failed';
  state.streak = 0;
  hud.setPhase('failed');
  hud.setStreak(0);
  hud.showFailed({ order: state.orderNumber, best: state.best });
  audio.setMusic(true);
  cameraMode = 'orbitFailed';
  cameraTime = 0;
  drive.orbitCenter.set(sim.state.x, 0, sim.state.z);
  const dx = camPos.x - sim.state.x;
  const dz = camPos.z - sim.state.z;
  drive.orbitAngle = Math.atan2(dx, dz);
  drive.smokeTimer = 0;
  releaseAllInputs();
  updateAudioState();
  audio.setMusic(true);
}

/* ============================================================
   Main per-phase updates
   ============================================================ */
function updatePack(dt, t) {
  pack.time += dt;
  const sub = pack.sub;

  if (sub === 'sealing') {
    const k = clamp(pack.time / 1.25, 0, 1);
    depot.box.setSealProgress(easeInOutCubic(k));
    if (k >= 1) {
      pack.sub = 'ready';
      pack.time = 0;
      const top = new THREE.Vector3(DEPOT.boxHome.x, DEPOT.boxHome.y + 0.45, DEPOT.boxHome.z);
      fx.sparkle(top, { count: 28, speed: 3.3, up: 2.5, size: 1.15 });
      fx.ring(new THREE.Vector3(top.x, DEPOT.table.h + 0.02, top.z), { color: 0xffe27a, from: 0.4, to: 2.4, life: 0.6 });
      depot.box.kick(1.0);
      audio.play('star');
      hud.toast('Box sealed! Grab it from the table!', 'good', 1600);
    }
  } else if (sub === 'bayFly') {
    const k = clamp(pack.time / 0.8, 0, 1);
    const e = easeInOutCubic(k);
    tmpV.lerpVectors(pack.from, pack.to, e);
    tmpV.y += Math.sin(k * Math.PI) * 1.35;
    depot.box.group.position.copy(tmpV);
    depot.box.group.rotation.y = pack.fromRotY + angleDelta(pack.fromRotY, 0) * e;
    depot.box.group.rotation.z = 0;
    if (k >= 1) {
      depot.box.group.position.copy(pack.to);
      depot.box.group.rotation.set(0, 0, 0);
      pack.sub = 'truckSpawn';
      pack.time = 0;
      spawnTruck();
      audio.play('horn');
      audio.play('spawn');
      flyFromPos.copy(camPos);
      flyFromLook.copy(camLook);
      flyFromFov = camera.fov;
      cameraMode = 'flyToDrive';
      cameraTime = 0;
      hud.toast('Your truck is here!', 'good', 1500);
      hud.setStep('drive');
    }
  } else if (sub === 'truckSpawn') {
    const k = clamp(pack.time / 1.35, 0, 1);
    const sc = k >= 1 ? 1 : Math.max(0.03, easeOutBack(k));
    truck.group.scale.setScalar(sc);
    if (!drive.spawnSpark1 && pack.time > 0.18) {
      drive.spawnSpark1 = true;
      fx.sparkle(new THREE.Vector3(DEPOT.bay.x, 1.7, DEPOT.bay.z), { count: 24, speed: 3.1, up: 2.3, size: 1.05 });
      fx.ring(new THREE.Vector3(DEPOT.bay.x, 0.09, DEPOT.bay.z), { color: 0xffd75e, from: 0.7, to: 3.6, life: 0.7 });
      depot.box.kick(0.7);
    }
    if (!drive.spawnHorn && pack.time > 0.32) {
      drive.spawnHorn = true;
      audio.play('horn');
    }
    if (k >= 1) {
      truck.group.scale.setScalar(1);
      startDriving();
    }
  }

  // Tossed food animates even while the player is free to walk.
  if (pack.tossing) updateToss(dt);
  if (pack.sub === 'sealing' && pack.tossing) {
    // (defensive: sealing only starts once the toss has landed)
    pack.tossing = null;
  }

  // Amira can walk freely while collecting, sealing, grabbing and carrying;
  // only the brief box-to-bay toss and truck reveal hold her in place.
  const nowSub = pack.sub;
  const allowInput = nowSub === 'collect' || nowSub === 'sealing' || nowSub === 'ready' || nowSub === 'carry';
  if (state.phase === 'pack') updateWalker(dt, t, allowInput);

  // Player visuals
  player.group.position.set(walker.x, 0.02, walker.z);
  player.group.rotation.y = walker.yaw;
  const carryKind = carry ? carry.kind : null;
  player.update(dt, t, {
    speed: allowInput ? walker.speed : 0,
    carrying: carryKind === 'box' ? 'box' : carryKind === 'food' ? 'food' : null,
  });
  if (carry && carry.kind === 'box' && depot.box.group.parent === player.group) {
    depot.box.group.position.set(0, 2.33 + Math.sin(t * 3.1) * 0.015, 0.05);
  }

  if (state.phase === 'pack') {
    const action = getPackAction();
    updatePackHUD(action);
  }
}

function updateDrivePhase(dt, t) {
  drive.time += dt;

  if (drive.sub === 'driving') {
    const gas = keys.has('KeyW') || keys.has('ArrowUp') || hud.touchState.gas;
    const brake = keys.has('KeyS') || keys.has('ArrowDown') || hud.touchState.brake;
    let steer = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft') || hud.touchState.left) steer += 1;
    if (keys.has('KeyD') || keys.has('ArrowRight') || hud.touchState.right) steer -= 1;
    const handbrake = keys.has('Space');
    sim.update(dt, { throttle: gas, brake, steer, handbrake });
    drive.throttle = gas && !brake && !handbrake;

    if (sim.state.offroad) {
      drive.offroadTime += dt;
      drive.warnCd -= dt;
      if (drive.warnCd <= 0) {
        hud.toast('Off-road! Steer back to the road.', 'bad', 1400);
        drive.warnCd = 2.6;
      }
      drive.dustTimer -= dt;
      if (drive.dustTimer <= 0) {
        drive.dustTimer = 0.085;
        fx.puff(new THREE.Vector3(sim.state.x, 0.25, sim.state.z), { count: 1, size: 0.95, life: 0.5, speed: 1.0, color: 0xe8d8b8 });
      }
      if (drive.offroadTime > 3.4) resetTruck(true);
    } else {
      drive.offroadTime = Math.max(0, drive.offroadTime - dt * 1.6);
    }

    if (drive.sub === 'driving') {
      updateTraffic(dt);
      if (drive.invuln <= 0) checkCollisions();
    }

    if (drive.sub === 'driving') {
      const zone = activeRun.zone;
      if (Math.hypot(sim.state.x - zone.x, sim.state.z - zone.z) < zone.radius) startDelivering();
    }
  } else if (drive.sub === 'delivering') {
    sim.brakeToStop(dt);
    updateTraffic(dt);
    updateDelivering(dt);
  } else if (drive.sub === 'failed') {
    sim.brakeToStop(dt);
    updateTraffic(dt);
    if (drive.time > 0.55) finishFail();
  }

  // Invulnerability blink
  if (drive.sub === 'driving' && drive.invuln > 0) {
    drive.invuln = Math.max(0, drive.invuln - dt);
    truck.group.visible = drive.invuln <= 0 || Math.floor(drive.invuln * 14) % 2 === 0;
  }

  syncTruckFromSim(dt, t);

  if (drive.sub === 'driving') {
    hud.setDistance(distToZone());
    hud.setSpeed(Math.abs(sim.state.speed) * 3.6);
    audio.setEngine(true, clamp(Math.abs(sim.state.speed) / MAX_FORWARD_SPEED, 0, 1.2), drive.throttle ? 1 : 0);
  } else {
    audio.setEngine(false);
  }

  for (const b of barriers) b.mesh.update(t);
}

function updateEndPhase(dt, t) {
  if (state.phase === 'delivered') {
    if (cameraMode !== 'orbitDelivered') {
      cameraMode = 'orbitDelivered';
      cameraTime = 0;
      drive.orbitCenter.set(activeRun.zone.x, 0, activeRun.zone.z - 1.2);
      drive.orbitAngle = 0.62;
    }
    truck.update(dt, t, { speed: 0, accel: 0, steer: 0 });
  } else if (state.phase === 'failed') {
    if (cameraMode !== 'orbitFailed') {
      cameraMode = 'orbitFailed';
      cameraTime = 0;
      drive.orbitCenter.set(sim.state.x, 0, sim.state.z);
      drive.orbitAngle = Math.atan2(camPos.x - sim.state.x, camPos.z - sim.state.z);
    }
    truck.update(dt, t, { speed: 0, accel: 0, steer: 0 });
    drive.smokeTimer -= dt;
    if (drive.smokeTimer <= 0) {
      drive.smokeTimer = 0.36;
      const fx0 = -Math.sin(sim.state.yaw);
      const fz0 = -Math.cos(sim.state.yaw);
      fx.puff(new THREE.Vector3(sim.state.x + fx0 * 1.7, 1.5, sim.state.z + fz0 * 1.7), {
        count: 1, size: 1.15, life: 0.95, speed: 0.5, vy: 1.15, color: 0xcfd4de,
      });
    }
  }
}

/* ============================================================
   Flow: menu / play / pause / next / retry
   ============================================================ */
function transition(mid) {
  if (transitioning) return;
  transitioning = true;
  releaseAllInputs();
  hud.setFade(true);
  window.setTimeout(() => {
    mid();
    window.requestAnimationFrame(() => {
      hud.setFade(false);
      window.setTimeout(() => { transitioning = false; }, 300);
    });
  }, 280);
}

function beginOrder(advanceRun = false) {
  if (advanceRun) {
    activeRun = RUN_BY_ID[chooseRunId(lastRunId)];
    lastRunId = activeRun.id;
  }
  applyRun(activeRun);
  state.orderIds = nextOrderIds(lastOrderIds);
  lastOrderIds = state.orderIds.slice();
  state.hearts = HEARTS;
  state.phase = 'pack';
  state.paused = false;

  resetOrderScene(state.orderIds);
  pack.sub = 'collect';
  pack.time = 0;

  hud.setOrder(state.orderIds, state.orderNumber, state.streak);
  hud.setHearts(HEARTS);
  hud.setStep('pack');
  hud.setPhase('pack');
  hud.showOverlay(null);
  hud.hideToast();
  hud.setDrivingActive(true);

  cameraMode = 'pack';
  cameraTime = 0;
  computePackCamera(true);
  updatePackHUD(null);
  updateAudioState();
  audio.setEngine(false);
  sunFocus.set(2, 0, 0.8);
}

function showMenu() {
  state.phase = 'menu';
  state.paused = false;
  state.orderNumber = 1;
  state.streak = 0;
  state.hearts = HEARTS;
  drive.sub = 'idle';
  lastRunId = null;
  activeRun = RUN_BY_ID.market;
  applyRun(activeRun);
  const ids = nextOrderIds(lastOrderIds);
  state.orderIds = ids;
  resetOrderScene(ids);
  hud.setOrder(ids, 1, 0);
  hud.setPhase('menu');
  hud.setBest(state.best);
  hud.setStep('pack');
  hud.hideToast();
  hud.hideAction();
  hud.hideHint();
  hud.showOverlay('menu');
  // Amira faces the menu camera and waves hello just by idling.
  walker.yaw = 0.42;
  player.group.rotation.y = walker.yaw;
  cameraMode = 'menu';
  cameraTime = 0;
  sunFocus.set(2, 0, 0.8);
  updateAudioState();
}

function startFromMenu() {
  if (transitioning) return;
  clickSound();
  audio.setMusic(true);
  transition(() => {
    state.orderNumber = 1;
    state.streak = 0;
    lastRunId = null;
    beginOrder(true);
  });
}

function nextOrder() {
  if (transitioning) return;
  clickSound();
  transition(() => {
    state.orderNumber += 1;
    beginOrder(true);
  });
}

function retryOrder() {
  if (transitioning) return;
  clickSound();
  transition(() => {
    state.streak = 0;
    beginOrder(false);
  });
}

function restartOrder() {
  if (transitioning) return;
  clickSound();
  transition(() => {
    state.paused = false;
    beginOrder(false);
  });
}

function goMenu() {
  if (transitioning) return;
  clickSound();
  transition(() => {
    state.paused = false;
    showMenu();
  });
}

function setPaused(v) {
  if (transitioning) return;
  if (state.phase !== 'pack' && state.phase !== 'drive') return;
  const want = !!v;
  if (want === state.paused) return;
  state.paused = want;
  releaseAllInputs();
  hud.showOverlay(state.paused ? 'paused' : null);
  if (state.phase === 'drive') hud.setDrivingActive(state.paused ? false : drive.sub === 'driving');
  updateAudioState();
  if (state.paused) audio.play('click');
}

function togglePause() {
  if (state.phase !== 'pack' && state.phase !== 'drive') return;
  setPaused(!state.paused);
}

/* ============================================================
   Actions
   ============================================================ */
function doAction() {
  if (transitioning || state.paused) return;
  if (state.phase !== 'pack') return;
  const action = getPackAction();
  if (!action) return;
  if (action.key === 'box') putFoodInBox();
  else if (action.key === 'bay') loadBoxIntoTruck();
  else if (action.key === 'grab') grabPackedBox();
  else if (action.key.startsWith('food:')) pickFood(action.station);
}

function handlePrimaryKey() {
  if (transitioning) return;
  if (state.paused) { setPaused(false); return; }
  if (state.phase === 'menu') { startFromMenu(); return; }
  if (state.phase === 'delivered') { nextOrder(); return; }
  if (state.phase === 'failed') { retryOrder(); return; }
  if (state.phase === 'pack') doAction();
}

/* ============================================================
   Keyboard + pointer input
   ============================================================ */
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

window.addEventListener('keydown', (e) => {
  const c = e.code;
  const active = document.activeElement;
  const onButton = active && active.tagName === 'BUTTON';
  if (onButton && (c === 'Enter' || c === 'Space')) {
    // Let keyboard-focused buttons behave like real buttons.
    return;
  }
  if (MOVE_KEYS.includes(c)) e.preventDefault();
  if (e.repeat) {
    if (MOVE_KEYS.includes(c) && c !== 'Space') keys.add(c);
    return;
  }
  if (c === 'Tab') return;
  keys.add(c);
  audio.unlock();

  if (c === 'KeyM') { toggleMute(); return; }
  if (c === 'KeyP' || c === 'Escape') { togglePause(); return; }
  if (c === 'KeyR') {
    if (state.phase === 'drive' && drive.sub === 'driving' && !state.paused) resetTruck(false);
    return;
  }
  if (c === 'KeyE' || c === 'Enter') { handlePrimaryKey(); return; }
  if (c === 'Space' && state.phase !== 'drive') { handlePrimaryKey(); return; }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  if (state.phase === 'pack' || state.phase === 'drive') hud.releaseTouchState();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !state.paused && (state.phase === 'pack' || state.phase === 'drive') && !transitioning) {
    setPaused(true);
  }
});

// Pointer clicks blur buttons so Space / Enter stay free for gameplay. Keyboard
// activation (detail === 0) keeps focus for accessibility.
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('button') : null;
  if (btn && e.detail > 0) btn.blur();
  audio.unlock();
}, true);

// Clicking interaction targets in the 3D scene (mouse / pen only).
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let pointerDownInfo = null;
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (e.pointerType === 'touch') { pointerDownInfo = null; return; }
  pointerDownInfo = { x: e.clientX, y: e.clientY, id: e.pointerId };
});
canvas.addEventListener('pointerup', (e) => {
  if (!pointerDownInfo || pointerDownInfo.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - pointerDownInfo.x, e.clientY - pointerDownInfo.y);
  pointerDownInfo = null;
  if (moved > 8) return;
  handleSceneClick(e.clientX, e.clientY);
});

function handleSceneClick(clientX, clientY) {
  if (state.phase !== 'pack' || state.paused || transitioning || pack.tossing) return;
  if (pack.sub !== 'collect' && pack.sub !== 'ready' && pack.sub !== 'carry') return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);

  // While Amira carries the box overhead, ignore the box's own hit sphere so
  // it can't block a click on the glowing truck bay straight ahead.
  const carryingBox = !!(carry && carry.kind === 'box');
  const targets = [];
  if (!carryingBox) targets.push(depot.boxHit);
  for (const h of depot.stationHits) if (h.userData.enabled) targets.push(h);
  if (depot.bayHit.userData.enabled) targets.push(depot.bayHit);
  const hits = raycaster.intersectObjects(targets, false);
  if (!hits.length) return;
  const interact = hits[0].object.userData.interact;
  if (!interact) return;

  let key = null;
  if (interact.type === 'food') key = `food:${interact.index}`;
  else if (interact.type === 'box') key = (pack.sub === 'ready' && !carry) ? 'grab' : 'box';
  else if (interact.type === 'bay') key = 'bay';

  const action = getPackAction();
  if (action && key === action.key) {
    doAction();
    return;
  }
  if (carry && carry.kind === 'food' && interact.type === 'box') {
    hud.toast('Too far from the box — walk closer!', 'info', 1400);
  } else if (interact.type === 'food') {
    hud.toast('Walk closer to pick it up!', 'info', 1200);
  } else if (interact.type === 'bay') {
    hud.toast('Walk closer to the truck bay!', 'info', 1200);
  } else {
    hud.toast('Walk closer!', 'info', 1200);
  }
}

/* ============================================================
   Resize
   ============================================================ */
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  computePackCamera();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => window.setTimeout(onResize, 120));

/* ============================================================
   Main loop
   ============================================================ */
function step(dt, t) {
  cameraShake = Math.max(0, cameraShake - dt * 2.2);

  if (state.phase === 'menu') {
    player.update(dt, t, { speed: 0, carrying: null });
    // Amira waves hello: gentle body sway handled by idle update.
  } else if (state.phase === 'pack') {
    updatePack(dt, t);
  } else if (state.phase === 'drive') {
    updateDrivePhase(dt, t);
  } else if (state.phase === 'delivered' || state.phase === 'failed') {
    updateEndPhase(dt, t);
  }

  updateCamera(dt, t);
  updateSun(dt);
  town.update(dt, t, camera.position);
  depot.update(dt, t);
  fx.update(dt);
}

let lastTime = performance.now();
let elapsed = 0;
function frame(now) {
  window.requestAnimationFrame(frame);
  const raw = (now - lastTime) / 1000;
  lastTime = now;
  const dt = clamp(Number.isFinite(raw) ? raw : 0.016, 0, 0.05);
  if (!state.paused) {
    elapsed += dt;
    step(dt, elapsed);
  }
  renderer.render(scene, camera);
}

/* ============================================================
   Boot + debug handle
   ============================================================ */
onResize();
hud.setMuted(audio.muted);
showMenu();
window.requestAnimationFrame((now) => {
  lastTime = now;
  window.requestAnimationFrame(frame);
});

window.__amira = {
  state,
  pack,
  drive,
  walker,
  sim,
  get route() { return activeRun.route; },
  get activeRun() { return activeRun; },
  runs: RUNS,
  camera,
  scene,
  renderer,
  depot,
  town,
  truck,
  traffic,
  barriers,
  hud,
  audio,
  player,
  fx,
  ready: true,
  actions: {
    play: startFromMenu,
    nextOrder,
    retryOrder,
    restartOrder,
    goMenu,
    doAction,
    resetTruck,
    togglePause,
    setPaused,
    teleportPlayer(x, z) {
      walker.x = clamp(x, DEPOT.bounds.minX + 0.4, DEPOT.bounds.maxX - 0.4);
      walker.z = clamp(z, DEPOT.bounds.minZ + 0.4, DEPOT.bounds.maxZ - 0.4);
      walker.speed = 0;
      if (cameraMode === 'pack') snapPackCamera();
    },
    teleportTruck(x, z, yaw = 0) {
      sim.setPose(x, z, yaw);
      drive.invuln = Math.max(drive.invuln, 0.2);
      chaseDesired(x, z, yaw, chasePosV, chaseLookV);
      camPos.copy(chasePosV);
      camLook.copy(chaseLookV);
    },
    snapCamera() {
      if (state.phase === 'drive') resetTruck(false);
    },
    selectRun(id) {
      const run = RUN_BY_ID[id];
      if (!run) return false;
      if (state.phase === 'drive' && drive.sub !== 'driving') return false;
      lastRunId = run.id;
      applyRun(run);
      if (state.phase === 'drive') {
        const p0 = routePose(run.route, 0, 0);
        sim.setPose(p0.x, p0.z, p0.yaw);
        resetHazardsForDrive();
        hud.setDistance(distToZone());
      }
      return true;
    },
    computePackCamera() { computePackCamera(true); },
  },
  get cameraMode() { return cameraMode; },
  get transitioning() { return transitioning; },
};
