// js/controls.js — pointer-lock mouse-look + WASD/QE thrust with damping;
// on touch devices (coarse pointer) also pointer-drag look, tap-to-pick, and
// virtual thrust from on-screen buttons. Desktop path is untouched.
// World-space velocity lives here; autopilot/landing/main read it.
// Contract: ARCHITECTURE.md §flight slice.
//
// Extra (documented, additive) fields on the returned object:
//   cancelAutopilot — flag other systems (landing.js) set to request that the
//                     autopilot stand down; the autopilot polls and clears it.
//   manualInput     — set true by any manual input while active; autopilot polls it.
//   onTap           — quick-tap callback (clientX, clientY); main.js wires body picking.
//   virtual         — { thrust: -1..1, brake: bool } written by the HUD touch buttons.

import * as THREE from 'three';
import { SCALE_STATE } from './data/scale.js';
import { BODIES, BODY_MAP } from './data/bodies.js';
import { SIM, propagate } from './orbits.js';

const LOOK_SPEED = 0.0022;                    // radians per pixel of mouse movement
const TOUCH_LOOK_SPEED = 0.004;               // radians per pixel of finger drag — tuned by feel: a
                                              // full-width swipe should turn the camera ~180°
const MAX_PITCH = Math.PI / 2 - 0.01;         // clamp just short of straight up/down
const THRUST = 250;                           // base game units/s^2 at s=1; scaled by f(s)=400^(s-1) below (x2.5: chase-able cruise)
const DAMPING = 1.0;                          // exponential damping per second (gentle, space-sim feel)
const BRAKE_DAMPING = 5.0;                    // X-key hard damp
const TAP_MAX_DIST = 10;                      // px — movement under this on release counts as a tap…
const TAP_MAX_MS = 350;                       // …and the press must be under this long
const CRAWL_MIN = 0.005;                       // crawl floor: terminal approach crawls at ANY slider position

// Per-frame body-position memo: SIM.time advances once per frame before update(),
// so the cache self-invalidates each new frame. Parents precede children in
// BODIES; the recursion covers moons of moons either way.
let _posT = NaN;
const _posCache = new Map();
function bodyWorldPos(b) {
  if (_posT !== SIM.time) { _posT = SIM.time; _posCache.clear(); }
  let p = _posCache.get(b.id);
  if (p === undefined) {
    p = b.orbit ? propagate(b.orbit, SIM.time) : new THREE.Vector3();
    if (b.parent) p.add(bodyWorldPos(BODY_MAP[b.parent]));
    _posCache.set(b.id, p);
  }
  return p;
}

// Proximity auto-crawl factor (shared with autopilot.js): 1 in free flight,
// fading linearly to CRAWL_MIN inside the crawl zone around the NEAREST body.
// Zone = 0.5·120^s u — a 0.5u precision bubble at true scale, 60u at full
// exaggeration (geometric, so both ends stay useful).
export function crawlFactor(cameraPos) {
  let best = null, bestD2 = Infinity;
  for (const b of BODIES) {
    const d2 = cameraPos.distanceToSquared(bodyWorldPos(b));
    if (d2 < bestD2) { bestD2 = d2; best = b; }
  }
  const zone = 0.5 * Math.pow(120, SCALE_STATE.s);
  return Math.min(1, Math.max(CRAWL_MIN, Math.sqrt(bestD2) / zone));
}

// Shift hyperdrive: distinct shift keys currently down — 0 normal, 1 fast, 2 very-fast.
// Shift boosts WITHOUT cancelling the autopilot (manual + autopilot both read
// boostMultiplier()). Owned by the key handlers below; blur / lock loss clear it.
const _shifts = new Set();
export function boostLevel() { return _shifts.size; }

// Shift hyperdrive multiplier — single source for manual flight and autopilot: strong
// at true scale (terminal speeds are tiny there), easing to ~1x (level 1) / 3x (level 2) at max scale.
export function boostMultiplier() {
  const s = SCALE_STATE.s;
  return _shifts.size === 2 ? 3 * (1 + 99 * (1 - s))
    : _shifts.size === 1 ? 1 + 9 * (1 - s) : 1;
}

// Terminal flight speed (thrust / damping) at the current slider position.
// rings.js paces its course to this so time-between-rings is slider-independent.
export function terminalSpeed() {
  return THRUST * Math.pow(400, SCALE_STATE.s - 1) / (1 + 3 * SCALE_STATE.s) / DAMPING;
}

export function createControls(camera, dom) {
  const keys = Object.create(null);
  const velocity = new THREE.Vector3();

  // Yaw/pitch are derived from the camera quaternion lazily: manual look only
  // adjusts yaw/pitch when control is enabled, so autopilot/landing rotations
  // are not clobbered by a stale euler.
  let yaw = 0, pitch = 0;
  let needLookSync = true;

  let enabled = true;
  let speedMul = 1;

  // Smoothing for mouse-look (targets vs. applied values).
  let targetYaw = 0, targetPitch = 0;

  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _acc = new THREE.Vector3();

  function syncLookFromCamera() {
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    yaw = targetYaw = euler.y;
    pitch = targetPitch = euler.x;
    needLookSync = false;
  }

  // ---------- pointer lock ----------
  // Pointer lock is a desktop-only affordance: skip the request on coarse
  // pointers (iPadOS may expose the function but never locks — a dead gesture).
  if (!matchMedia('(pointer: coarse)').matches) {
    dom.addEventListener('click', () => {
      if (dom.requestPointerLock) dom.requestPointerLock();
    });
  }

  // ---------- touch look / tap ----------
  // Pointer-event mirror of the mouse-look path for touch/pen: only the FIRST
  // active touch looks (extra fingers are ignored), and a quick press with
  // almost no movement is a tap → api.onTap (body picking), not steering.
  // A real drag also sets manualInput so the autopilot stands down, matching
  // the pointer-locked mousemove behavior above.
  let touchId = null;      // pointerId of the looking finger, null when free
  let touchX = 0, touchY = 0;
  let touchStartX = 0, touchStartY = 0, touchStartT = 0;
  let touchMoved = false;

  dom.addEventListener('pointerdown', (e) => {
    // NB: no `enabled` check here — a drag must still register while the
    // autopilot is active (it disables manual controls) so manualInput can
    // stand it down, exactly like the autopilot's own locked-mousemove poll.
    if (e.pointerType === 'mouse' || touchId !== null) return;
    touchId = e.pointerId;
    touchX = touchStartX = e.clientX;
    touchY = touchStartY = e.clientY;
    touchStartT = performance.now();
    touchMoved = false;
    try { dom.setPointerCapture(e.pointerId); } catch { /* element gone mid-gesture */ }
  });

  dom.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touchId) return;
    const dx = e.clientX - touchX, dy = e.clientY - touchY;
    touchX = e.clientX; touchY = e.clientY;
    if (!touchMoved && Math.hypot(e.clientX - touchStartX, e.clientY - touchStartY) > TAP_MAX_DIST) {
      touchMoved = true;
      api.manualInput = true;   // steering by finger = manual input (polled by autopilot)
    }
    if (!enabled || !touchMoved) return;   // a tap-in-progress must not steer
    targetYaw -= dx * TOUCH_LOOK_SPEED;
    targetPitch -= dy * TOUCH_LOOK_SPEED;
    targetPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, targetPitch));
  });

  function endTouch(e) {
    if (e.pointerId !== touchId) return;
    touchId = null;
    try { dom.releasePointerCapture(e.pointerId); } catch { /* capture already gone */ }
    // tap (vs. look-drag): quick and nearly motionless → body pick, never steering
    if (!touchMoved
      && performance.now() - touchStartT < TAP_MAX_MS
      && Math.hypot(e.clientX - touchStartX, e.clientY - touchStartY) <= TAP_MAX_DIST) {
      if (api.onTap) api.onTap(e.clientX, e.clientY);
    }
  }
  dom.addEventListener('pointerup', endTouch);
  dom.addEventListener('pointercancel', endTouch);

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== dom) {
      // release all keys when focus/lock is lost so nothing sticks
      for (const k in keys) keys[k] = false;
      rightDown = false;
      api.freeLook = false;
    }
  });

  // ---------- mouse-look ----------
  // Right button held while pointer-locked = free-look: rotates the camera
  // directly (autopilot pauses orientation writes and holds the path on pure
  // homing; releasing eases the view back). Plain mousemove never steers or
  // cancels anything.
  let rightDown = false;
  document.addEventListener('mousedown', (e) => { if (e.button === 2) rightDown = true; });
  document.addEventListener('mouseup', (e) => { if (e.button === 2) { rightDown = false; api.freeLook = false; } });
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== dom) return;   // only while locked = real look input
    if (!enabled) {
      if (rightDown) {
        euler.setFromQuaternion(camera.quaternion, 'YXZ');
        euler.y -= e.movementX * LOOK_SPEED;
        euler.x = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, euler.x - e.movementY * LOOK_SPEED));
        camera.quaternion.setFromEuler(euler);
        api.freeLook = true;
      }
      return;
    }
    targetYaw -= e.movementX * LOOK_SPEED;
    targetPitch -= e.movementY * LOOK_SPEED;
    targetPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, targetPitch));
  });

  // ---------- keys ----------
  addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { _shifts.add(e.code); }
    if (e.code === 'Space') {
      // Space cancels all velocity (dead-stop).
      velocity.set(0, 0, 0);
      e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { _shifts.delete(e.code); }
  });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; _shifts.clear(); rightDown = false; api.freeLook = false; });
  // Virtual thrust from on-screen touch buttons (js/hud.js touch cluster).
  const virtual = { thrust: 0, brake: false };

  const api = {
    velocity,
    get speedMul() { return speedMul; },
    setEnabled(b) {
      enabled = b;
      if (b) needLookSync = true;   // re-derive yaw/pitch from current orientation on re-enable
      for (const k in keys) keys[k] = false;
      // a held touch button must not survive the mode switch (same as keys)
      virtual.thrust = 0;
      virtual.brake = false;
      speedMul = 1;
    },
    // additive: set by landing.js to make the autopilot stand down (polled + cleared by it)
    cancelAutopilot: false,
    // additive: manual-input flag (poll + clear in autopilot)
    manualInput: false,
    // additive: right-button free-look active (autopilot holds path, skips orientation)
    freeLook: false,
    // additive: touch UI hooks — onTap(clientX, clientY) set by main.js for
    // tap-to-pick; virtual read/written by the HUD touch buttons.
    onTap: null,
    virtual,

    update(dt) {
      if (!enabled) return;
      if (needLookSync) syncLookFromCamera();

      // smooth look toward targets
      const k = 1 - Math.exp(-20 * dt);           // fast exponential smoothing
      yaw += (targetYaw - yaw) * k;
      pitch += (targetPitch - pitch) * k;
      camera.quaternion.setFromEuler(euler.set(pitch, yaw, 0, 'YXZ'));

      // modifiers: Shift hyperdrive, X brake
      const boost = boostMultiplier();
      const crawl = crawlFactor(camera.position);   // proximity auto-crawl (shared with autopilot)
      const braking = !!keys.KeyX || virtual.brake;
      speedMul = boost;

      // camera-local thrust axes
      _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      _right.set(1, 0, 0).applyQuaternion(camera.quaternion);

      _acc.set(0, 0, 0);
      if (keys.KeyW) _acc.add(_fwd);
      if (keys.KeyS) _acc.sub(_fwd);
      if (keys.KeyD) _acc.add(_right);
      if (keys.KeyA) _acc.sub(_right);
      if (keys.KeyQ) _acc.y -= 1;                 // Q/E vertical (world Y)
      if (keys.KeyE) _acc.y += 1;
      if (_acc.lengthSq() > 0) _acc.normalize();
      // virtual thrust only when no flight keys are held — keyboard wins;
      // single axis, so no normalize (keeps fractional values honest)
      else if (virtual.thrust !== 0) _acc.addScaledVector(_fwd, virtual.thrust);

      velocity.addScaledVector(_acc, terminalSpeed() * boost * crawl * dt);

      // exponential damping (forgiving: thrust accelerates, release coasts to a stop)
      const damp = braking ? BRAKE_DAMPING : DAMPING;
      velocity.multiplyScalar(Math.max(0, 1 - damp * dt));

      camera.position.addScaledVector(velocity, dt);
    },
  };

  return api;
}