// js/autopilot.js — smooth transfer flight to a target body.
//
// Continuous proportional navigation toward the body's CURRENT position
// (moving-target safe): the camera is steered toward the live position and
// throttled by distance, arriving within ~3× displayRadius and then holding
// station slightly off-axis so the body fills the view.
//
// Cancellation (documented):
//   - api.cancel() from anywhere (main wires Escape),
//   - deliberate steering only: a STEER_KEYS keydown or a touch look-drag.
//     These set the `controls.manualInput` flag, which the autopilot polls
//     and clears. Plain mousemove NEVER cancels — held right mouse is
//     free-look (controls.freeLook): the camera rotates, the transfer holds
//     its path on pure homing, and releasing eases the view back to target.
//   - landing.js sets `controls.cancelAutopilot` when a landing/eased
//     approach takes over the camera; the autopilot stands down and leaves
//     manual controls disabled (landing re-enables them on take-off).
// While active, manual controls are disabled via controls.setEnabled(false);
// cancelling on manual input re-enables them.

import * as THREE from 'three';
import { SCALE_STATE } from './data/scale.js';
import { crawlFactor, boostMultiplier } from './controls.js';

const CRUISE_SPEED = 250;       // = THRUST/DAMP so autopilot cruise equals manual terminal speed (x2.5 earlier, parity now)
const MIN_SPEED = 4;            // terminal ease-out speed floor (same scaling) — never crawl below this in free flight
const STEER_RATE = 2.5;         // slerp responsiveness toward the target (1/s)
const RECOVER_RATE = 8;         // faster slerp right after a free-look release — glides back, no snap
const RECOVER_TIME = 0.6;       // seconds of pure-homing path hold while the view eases back
const BRAKE_DIST_FACTOR = 6;    // begin ease-out braking inside 6× displayRadius (floored by margin)
const BRAKE_MARGIN_FACTOR = 2.5;   // brake floor vs the collision margin — 6r alone is sub-0.01u at true scale

export function createAutopilot(camera, controls) {
  let active = false;
  let apSpd = 0;                // ramped cruise speed (manual-inertia feel)
  let target = null;            // Body
  let targetId = null;
  let getPositionFn = null;
  let recover = 0;              // recovery timer after a free-look release
  let wasFreeLook = false;

  const _toTarget = new THREE.Vector3();
  const _desired = new THREE.Vector3();
  const _station = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _up = new THREE.Vector3(0, 1, 0);
  const _prevBody = new THREE.Vector3();
  const _step = new THREE.Vector3();   // body's per-frame displacement (station ride)
  let prevId = null;   // target id _prevBody was synced to

  // Manual-input detection → cancels the transfer. ONLY deliberate steering
  // counts: thrust keys and the brake (X). UI keys (Tab nav, H help, V view,
  // F info, …), HUD clicks, and plain mouse-look must NOT stand the autopilot
  // down — held right mouse is free-look (controls.freeLook) instead.
  const STEER_KEYS = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyX',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  ]);
  addEventListener('keydown', (e) => {
    if (STEER_KEYS.has(e.code)) controls.manualInput = true;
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

    goTo(body, positionFn = getPositionFn) {
      target = body;
      targetId = body.id;
      getPositionFn = positionFn;
      active = true;
      controls.setEnabled(false);
      controls.velocity.set(0, 0, 0);
      apSpd = 0;                       // next leg starts from standstill — a stale hyperdrive ramp would slingshot the first frames
      controls.manualInput = false;
      controls.cancelAutopilot = false;
      controls.freeLook = false;
      recover = 0;
      wasFreeLook = false;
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

      // free-look state: entering pauses orientation writes; releasing starts
      // the recovery window — fast slerp back on a pure-homing path, no snap
      const fl = !!controls.freeLook;
      if (wasFreeLook && !fl) recover = RECOVER_TIME;
      wasFreeLook = fl;
      if (recover > 0) recover -= dt;

      const bodyPos = resolveTargetPosition();
      if (!bodyPos) { deactivate(); controls.setEnabled(true); return; }
      // the target body's own speed (u/s): the approach floor below must beat
      // it or the body simply drifts out from under the homing path. The step
      // vector is kept for station-keeping's rigid ride.
      // target switched: _prevBody still holds the OLD body — resync, or the
      // ride below adds ~the whole position as a one-frame "step" (teleport)
      if (prevId !== targetId) { prevId = targetId; _prevBody.copy(bodyPos); }
      _step.subVectors(bodyPos, _prevBody);
      const bodySpeed = _step.length() / Math.max(dt, 1e-6);
      _prevBody.copy(bodyPos);

      const r = target.displayRadius;
      const s = SCALE_STATE.s;
      // distance thresholds are radius-relative: 2.75×r arrive shell, hold at
      // 0.8× = 2.2×r — the user-tuned screen-filling stand-off (body fills the
      // view without top/bottom clipping). No floors: tiny bodies need tiny shells
      const arrive = r * 2.75;
      const m = target.displayRadius + 1.3 * s;        // scale term for brakeZone
      // hold strictly INSIDE the arrive shell: station-keeping lerps to hold and
      // must never cross back out, or the cruise branch re-triggers and the pair
      // chatters every frame (visible thrusting + distance flicker at moving bodies)
      const hold = arrive * 0.8;
      const brakeZone = Math.max(r * BRAKE_DIST_FACTOR, BRAKE_MARGIN_FACTOR * m, 8);
      // speeds: same global s scale as the keyboard, times the proximity crawl
      // and the held-Shift hyperdrive (Shift boosts WITHOUT cancelling)
      const sf = Math.pow(400, s - 1) / (1 + 3 * s);   // accel/terminal slower at larger scales (parity with manual)
      const crawl = crawlFactor(camera.position);
      const bmul = boostMultiplier();
      const cruise = CRUISE_SPEED * sf * crawl * bmul;
      const minSpd = MIN_SPEED * sf * crawl * bmul;
      // rigid ride BEFORE the branch decision: carry the camera by the body's
      // per-frame step so the measured distance is body-frame at any timescale
      // (at 1 day/s Pluto steps 0.0036u/frame > the whole shell — measuring
      // pre-ride made cruise re-fire every frame = speed spikes + scene jitter)
      camera.position.add(_step);
      _toTarget.subVectors(bodyPos, camera.position);
      const dist = _toTarget.length();
      if (dist > 1e-6) _toTarget.divideScalar(dist);   // unit direction

      // --- station keeping once arrived -------------------------------
      if (dist <= arrive) {
        // ride WITH the body: ease the camera's offset from it toward hold in
        // the body's frame. A world-space hold point turns station-keeping into
        // a chase — the orbiting body outruns the lag, the shell re-triggers
        // cruise, repeat (the old catch-up flicker) — while a body-frame offset
        // carries the camera along at orbital speed for free.
        _station.copy(camera.position).sub(bodyPos);
        const len = _station.length() || 1e-6;
        _station.divideScalar(len);
        const newLen = len + (hold - len) * (1 - Math.exp(-4 * dt));
        camera.position.copy(bodyPos).addScaledVector(_station, newLen);
        if (!controls.freeLook) {   // free-look: hold the view where the user left it
          _m.lookAt(camera.position, bodyPos, _up);
          _q.setFromRotationMatrix(_m);
          camera.quaternion.slerp(_q, 1 - Math.exp(-3 * dt));
        }
        controls.velocity.set(0, 0, 0);
        return;
      }

      // --- cruise: proportional navigation with distance-based throttle --
      let speed;
      if (dist > brakeZone) {
        speed = cruise;
      } else {
        // ease-out: throttle linearly down to minSpd at the arrive radius
        const t = (dist - arrive) / (brakeZone - arrive);
        speed = minSpd + (cruise - minSpd) * t * t;
      }
      // frame-rate-independent arrival: never faster than covering the
      // remaining distance in 0.3 s, so a slow frame can't tunnel the shell
      speed = Math.min(speed, (dist - arrive) / 0.3);
      // arrival floor in the ease-out zone: the proximity crawl can freeze the
      // last stretch at true scale (minSpd×crawl ≈ 0) and an orbiting body
      // drifts out from under the homing path — guarantee closure against both:
      // shell reached in ~0.25 s and 3× the body's own speed at any timescale
      if (dist <= brakeZone) speed = Math.min(cruise * 2, Math.max(speed, (dist - arrive) / 0.25, 3 * bodySpeed));

      // orientation: slerp toward facing the target — faster during the
      // recovery window so a free-look release glides back instead of snapping
      if (!fl) {
        _m.lookAt(camera.position, bodyPos, _up);
        _q.setFromRotationMatrix(_m);
        camera.quaternion.slerp(_q, 1 - Math.exp(-(recover > 0 ? RECOVER_RATE : STEER_RATE) * dt));
      }
      if (fl || recover > 0) {
        // free-look (and the glide back after release): hold the transfer path
        // on pure homing so swinging the view can't kink the course
        _desired.copy(_toTarget);
      } else {
        // advance along the facing, blended with direct homing so we converge
        // even when the turn rate lags (pure PN can overshoot on fast transits)
        _station.set(0, 0, -1).applyQuaternion(camera.quaternion);
        if (_station.dot(_toTarget) < 0) camera.quaternion.copy(_q);   // facing away: snap, don't retreat
        _desired.set(0, 0, -1).applyQuaternion(camera.quaternion);
        _desired.lerp(_toTarget, 0.5).normalize();
      }
      apSpd += (speed - apSpd) * (1 - Math.exp(-dt / 1.5)); // ramp like manual accel, not an instant jump
      // cap the MOVE (not just the ramp target) at the arrival rule: the hyperdrive
      // ramp (tau 1.5 s) cannot decay inside the brake zone, so unclamped the last
      // frames tunnel through the shell at ~cruise×300 — the twitchy arrival
      const eff = Math.min(apSpd, (dist - arrive) / 0.3);
      camera.position.addScaledVector(_desired, eff * dt);

      // keep the HUD speed readout meaningful during transfer
      controls.velocity.copy(_desired).multiplyScalar(eff);
    },
  };

  return api;
}