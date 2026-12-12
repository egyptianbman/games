// js/autopilot.js — smooth transfer flight to a target body.
//
// Continuous proportional navigation toward the body's CURRENT position
// (moving-target safe): the camera is steered toward the live position and
// throttled by distance, arriving within ~3× displayRadius and then holding
// station slightly off-axis so the body fills the view.
//
// Cancellation (documented):
//   - api.cancel() from anywhere (main wires Escape),
//   - any manual input: a keydown on the window, a mousedown on the page, or
//     mouse-look movement while pointer-locked. These listeners set the
//     `controls.manualInput` flag, which the autopilot polls and clears.
//   - landing.js sets `controls.cancelAutopilot` when a landing/eased
//     approach takes over the camera; the autopilot stands down and leaves
//     manual controls disabled (landing re-enables them on take-off).
// While active, manual controls are disabled via controls.setEnabled(false);
// cancelling on manual input re-enables them.

import * as THREE from 'three';

const CRUISE_SPEED = 60;        // game units/s at long range
const MIN_SPEED = 4;            // never crawl slower than this mid-transfer
const ARRIVE_FACTOR = 3;        // arrive within 3× displayRadius
const HOLD_OFFSET_FACTOR = 1.8; // station-keeping stand-off = 1.8× displayRadius
const STEER_RATE = 2.5;         // slerp responsiveness toward the target (1/s)
const BRAKE_DIST_FACTOR = 6;    // begin ease-out braking inside 6× displayRadius

export function createAutopilot(camera, controls) {
  let active = false;
  let target = null;            // Body
  let targetId = null;
  let getPositionFn = null;

  const _toTarget = new THREE.Vector3();
  const _desired = new THREE.Vector3();
  const _station = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _up = new THREE.Vector3(0, 1, 0);

  // Manual-input detection → cancels the transfer. ONLY steering counts:
  // thrust keys, the brake (X), and real in-game mouse-look (pointer locked
  // to the canvas). UI keys (Tab nav, H help, V view, F info, …) and mouse
  // clicks on the HUD must NOT stand the autopilot down.
  const STEER_KEYS = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyX',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  ]);
  addEventListener('keydown', (e) => {
    if (STEER_KEYS.has(e.code)) controls.manualInput = true;
  });
  document.addEventListener('mousemove', () => {
    // only real in-game look input (pointer locked to the canvas) counts
    const el = document.pointerLockElement;
    if (el && el.tagName === 'CANVAS') controls.manualInput = true;
  });

  function resolveTargetPosition() {
    // main.js passes (id) => position; the ARCHITECTURE contract says (body).
    // Accept both.
    let p = getPositionFn(target);
    if (!p || !p.isVector3) p = getPositionFn(target.id);
    return p;
  }

  function deactivate() {
    active = false;
    target = null;
    targetId = null;
    getPositionFn = null;
  }

  const api = {
    get active() { return active; },
    get targetId() { return targetId; },

    goTo(body, positionFn) {
      target = body;
      targetId = body.id;
      getPositionFn = positionFn;
      active = true;
      controls.setEnabled(false);
      controls.velocity.set(0, 0, 0);
      controls.manualInput = false;
      controls.cancelAutopilot = false;
    },

    cancel() {
      if (!active) return;
      deactivate();
      controls.setEnabled(true);
    },

    update(dt) {
      if (!active) return;

      // manual input or a landing takeover stands the autopilot down
      if (controls.manualInput || controls.cancelAutopilot) {
        const manual = controls.manualInput;
        controls.manualInput = false;
        controls.cancelAutopilot = false;
        // on manual input hand control back; on landing takeover leave the
        // controls disabled — landing owns them until take-off
        if (manual) controls.setEnabled(true);
        deactivate();
        return;
      }

      const bodyPos = resolveTargetPosition();
      if (!bodyPos) { deactivate(); controls.setEnabled(true); return; }

      const r = Math.max(target.displayRadius, 0.5);
      _toTarget.subVectors(bodyPos, camera.position);
      const dist = _toTarget.length();
      if (dist > 1e-6) _toTarget.divideScalar(dist);   // unit direction

      // --- station keeping once arrived -------------------------------
      if (dist <= r * ARRIVE_FACTOR) {
        // hold a point just outside the body along the current approach line
        // so the body fills the view; drift in slowly instead of snapping.
        const holdDist = r * HOLD_OFFSET_FACTOR;
        _station.copy(bodyPos).addScaledVector(_toTarget, -holdDist);
        camera.position.lerp(_station, 1 - Math.exp(-2 * dt));
        _m.lookAt(camera.position, bodyPos, _up);
        _q.setFromRotationMatrix(_m);
        camera.quaternion.slerp(_q, 1 - Math.exp(-3 * dt));
        controls.velocity.set(0, 0, 0);
        return;
      }

      // --- cruise: proportional navigation with distance-based throttle --
      const brakeZone = r * BRAKE_DIST_FACTOR;
      let speed;
      if (dist > brakeZone) {
        speed = CRUISE_SPEED;
      } else {
        // ease-out: throttle linearly down to MIN_SPEED at the arrive radius
        const t = (dist - r * ARRIVE_FACTOR) / (brakeZone - r * ARRIVE_FACTOR);
        speed = MIN_SPEED + (CRUISE_SPEED - MIN_SPEED) * t;
      }

      // steer: slerp toward facing the target, then advance along the facing
      _m.lookAt(camera.position, bodyPos, _up);
      _q.setFromRotationMatrix(_m);
      camera.quaternion.slerp(_q, 1 - Math.exp(-STEER_RATE * dt));

      _desired.set(0, 0, -1).applyQuaternion(camera.quaternion);
      // blend facing-direction advance with direct homing so we converge even
      // when the turn rate lags (pure PN can overshoot on fast transits)
      _desired.lerp(_toTarget, 0.5).normalize();
      camera.position.addScaledVector(_desired, speed * dt);

      // keep the HUD speed readout meaningful during transfer
      controls.velocity.copy(_desired).multiplyScalar(speed);
    },
  };

  return api;
}