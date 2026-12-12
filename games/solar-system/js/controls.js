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

const LOOK_SPEED = 0.0022;                    // radians per pixel of mouse movement
const TOUCH_LOOK_SPEED = 0.004;               // radians per pixel of finger drag — tuned by feel: a
                                              // full-width swipe should turn the camera ~180°
const MAX_PITCH = Math.PI / 2 - 0.01;         // clamp just short of straight up/down
const THRUST = 100;                           // game units/s^2 — top speed ≈ THRUST/DAMPING = 100 u/s
const DAMPING = 1.0;                          // exponential damping per second (gentle, space-sim feel)
const BRAKE_DAMPING = 5.0;                    // X-key hard damp
const BOOST = 4;                              // Shift multiplies thrust (and top speed)
const TAP_MAX_DIST = 10;                      // px — movement under this on release counts as a tap…
const TAP_MAX_MS = 350;                       // …and the press must be under this long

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
    }
  });

  // ---------- mouse-look ----------
  document.addEventListener('mousemove', (e) => {
    if (!enabled) return;
    if (document.pointerLockElement !== dom) return;   // only while locked = real look input
    targetYaw -= e.movementX * LOOK_SPEED;
    targetPitch -= e.movementY * LOOK_SPEED;
    targetPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, targetPitch));
  });

  // ---------- keys ----------
  addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space') {
      // Space cancels all velocity (dead-stop).
      velocity.set(0, 0, 0);
      e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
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

      // modifiers: Shift boost ×4, X brake
      const boost = (keys.ShiftLeft || keys.ShiftRight) ? BOOST : 1;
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

      velocity.addScaledVector(_acc, THRUST * boost * dt);

      // exponential damping (forgiving: thrust accelerates, release coasts to a stop)
      const damp = braking ? BRAKE_DAMPING : DAMPING;
      velocity.multiplyScalar(Math.max(0, 1 - damp * dt));

      camera.position.addScaledVector(velocity, dt);
    },
  };

  return api;
}