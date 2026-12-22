// js/landing.js — capture-radius approach, eased touchdown, anchored landed
// camera, take-off. State machine: 'flight' → 'approach' → 'landed'.
//
// flight: landing is MANUAL ONLY — the L key (main.js) calls capture(). No
// auto-capture (user rule: it gets in the way of slow maneuvering).
//   Comets/asteroids ('flyby') still get gentle station-keeping: the camera
//   is held at 2.5×displayRadius facing the body, re-anchored each frame
//   (drift compensation keeps up with the body's orbit).
// approach: ~2.5 s smoothstep ease (position lerp + quaternion slerp) to a
//   touchdown point on the hemisphere facing the approach direction, 'up' =
//   surface normal. Anchor is recomputed every frame in the body's rotating
//   frame, so a spinning planet carries the touchdown point with it.
// landed: camera is reparented into the body's group at surface + 1.7 units
//   along the local normal, so it inherits orbit + rotation for free.
// takeOff(): scene.attach(camera) preserves the world transform, a small
//   radial impulse is given, controls re-enable.
//
// Interaction with autopilot: entering approach sets controls.cancelAutopilot
// (polled by autopilot.js), which stands the autopilot down and leaves manual
// controls disabled until take-off.

import * as THREE from 'three';

const FILL_FACTOR = 2.2;       // stand-off = 2.2× displayRadius: body fills the view without clipping (user's per-body ideals all land on this ratio)
const APPROACH_TIME = 2.5;      // seconds for the eased descent
const RETREAT_TIME = 1.2;      // seconds for the eased takeoff retreat

const HOVER_FACTOR = 2.5;       // hover/flyby station = 2.5× displayRadius

export function createLanding(camera, controls, scene) {
  let state = 'flight';
  let landedBody = null;
  let landedGroup = null;


  let targetBody = null;
  let targetGroup = null;
  let touchDist = 0;              // touchdown radius from center, set at capture
  let tRet = 0, fromDist = 0, toDist = 0;   // eased retreat progress/radii
  const _rd = new THREE.Vector3();          // fixed world retreat normal
  let t = 0;
  let duration = APPROACH_TIME;

  const fromPos = new THREE.Vector3();
  const fromQuat = new THREE.Quaternion();
  const approachLocal = new THREE.Vector3();  // unit local dir of touchdown meridian
  const touchLocal = new THREE.Vector3();     // local touchdown point (dir × (r + EYE))



  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
  const _v4 = new THREE.Vector3();
  const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
  const _m = new THREE.Matrix4();
  const _up = new THREE.Vector3(0, 1, 0);

  function enterApproach(body, group) {
    targetBody = body;
    targetGroup = group;
    group.updateWorldMatrix(true, false);
    const wp = group.getWorldPosition(_v1);

    fromPos.copy(camera.position);
    fromQuat.copy(camera.quaternion);

    // approach direction: body → sun, fixed at capture, so touchdown is on the
    // day side (night-side landings render black under the linear sun falloff;
    // the sun sits at the origin)
    _v2.copy(wp).negate();
    if (_v2.lengthSq() < 1e-8) _v2.set(0, 1, 0);
    _v2.normalize();
    group.getWorldQuaternion(_q1).invert();
    approachLocal.copy(_v2).applyQuaternion(_q1).normalize();

    const dr = body.displayRadius;
    touchDist = dr * FILL_FACTOR;
    touchLocal.copy(approachLocal).multiplyScalar(touchDist);

    // long-range landings glide in gently (L works from ANY distance now)
    const startDist = camera.position.distanceTo(wp);
    duration = startDist > dr * 8 ? Math.min(10, Math.max(2.5, startDist / (dr * 4))) : APPROACH_TIME;

    t = 0;
    state = 'approach';
    controls.cancelAutopilot = true;   // autopilot stands down (polled by it)
    controls.setEnabled(false);
    controls.velocity.set(0, 0, 0);
  }

  function finishApproach() {
    // Parent into the OUTER group (which does NOT spin) so the planet's spin
    // stays visible from the landed camera — the surface turns beneath it at
    // the true rate. Orientation: look at the body center with up = ecliptic
    // north projected into the view plane (user rule: top = solar-system north).
    targetGroup.updateWorldMatrix(true, false);
    _v1.copy(touchLocal);
    targetGroup.localToWorld(_v1);                          // eye (world touchdown)
    _v2.copy(approachLocal).applyQuaternion(targetGroup.getWorldQuaternion(_q1)); // world normal (outward)
    _v3.set(0, 1, 0);                                       // ecliptic north
    if (Math.abs(_v3.dot(_v2)) > 0.98) _v3.set(1, 0, 0);   // near-pole fallback
    _v3.addScaledVector(_v2, -_v3.dot(_v2)).normalize();   // project ⊥ view axis
    _v4.copy(_v1).addScaledVector(_v2, -200);               // target: through the body center
    _m.lookAt(_v1, _v4, _v3);
    _q2.setFromRotationMatrix(_m);                          // world quaternion
    targetGroup.add(camera);
    camera.position.copy(touchLocal);                       // local = group frame
    targetGroup.getWorldQuaternion(_q1).invert();
    camera.quaternion.copy(_q2).premultiply(_q1);
    state = 'landed';
    landedBody = targetBody;
    landedGroup = targetGroup;
  }

  const api = {
    get state() { return state; },
    get landedBody() { return landedBody; },

    capture(body, group) {
      if (state !== 'flight') return;
      enterApproach(body, group);
    },

    // bail out of an in-progress eased approach (e.g. user picked a new
    // destination mid-descent): hand the camera back to the scene, no impulse
    abortApproach() {
      if (state !== 'approach') return;
      scene.attach(camera);
      state = 'flight';

      targetBody = null;
      targetGroup = null;

      controls.setEnabled(true);
    },

    takeOff() {
      if (state !== 'landed') return;
      // preserve world transform across the reparent
      scene.attach(camera);
      // eased body-frame retreat to 2× the landing standoff (double screen-fill);
      // the old 30 u/s impulse bounced the ship millions of km at these scales
      targetGroup.getWorldQuaternion(_q1);
      _rd.copy(approachLocal).applyQuaternion(_q1);       // fixed world normal
      fromDist = touchDist;
      toDist = touchDist * 2;
      tRet = 0;
      state = 'takeoff';
      landedBody = null;
      landedGroup = null;
    },

    update(dt, bodies) {


      if (state === 'approach') {
        controls.setEnabled(false);          // stay disabled even if something re-enabled
        controls.velocity.set(0, 0, 0);
        controls.cancelAutopilot = true;
        t = Math.min(1, t + dt / duration);
        const k = t * t * (3 - 2 * t);       // smoothstep

        targetGroup.updateWorldMatrix(true, false);
        // anchor in the body's rotating frame → world, every frame
        _v1.copy(touchLocal);
        targetGroup.localToWorld(_v1);
        camera.position.lerpVectors(fromPos, _v1, k);

        // orientation: look at the body center, up = ecliptic north (⊥ view)
        targetGroup.getWorldQuaternion(_q2);
        _v2.copy(approachLocal).applyQuaternion(_q2);       // world normal (outward)
        _v3.set(0, 1, 0);
        if (Math.abs(_v3.dot(_v2)) > 0.98) _v3.set(1, 0, 0);
        _v3.addScaledVector(_v2, -_v3.dot(_v2)).normalize();
        _v4.copy(camera.position).addScaledVector(_v2, -200);
        _m.lookAt(camera.position, _v4, _v3);
        _q1.setFromRotationMatrix(_m);
        camera.quaternion.slerpQuaternions(fromQuat, _q1, k);

        if (t >= 1) finishApproach();

        return;
      }

      if (state === 'landed') {
        controls.setEnabled(false);

        return;
      }

      if (state === 'takeoff') {
        controls.setEnabled(false);
        tRet = Math.min(1, tRet + dt / RETREAT_TIME);
        const k = tRet * tRet * (3 - 2 * tRet);           // smoothstep
        targetGroup.updateWorldMatrix(true, false);
        targetGroup.getWorldPosition(_v1);
        camera.position.copy(_v1).addScaledVector(_rd, fromDist + (toDist - fromDist) * k);
        if (tRet >= 1) {
          state = 'flight';
          targetBody = null;
          targetGroup = null;
          controls.setEnabled(true);
        }
        return;
      }

      // ---- flight: hover/flyby station-keeping (comets & asteroids) ----
      // Surface landing is manual only (L key) — no auto-capture (user rule).
      // autopilot (or any camera owner) disables controls: it owns the camera —
      // station-keeping here would fight it (equilibrium trap near flyby bodies)
      if (!controls.enabled) return;
      for (const { body, group } of bodies) {
        if (body.landing === 'surface') continue;
        group.updateWorldMatrix(true, false);
        const wp = group.getWorldPosition(_v1);
        const dr = Math.max(body.displayRadius, 0.1);
        const dist = camera.position.distanceTo(wp);
        const stationDist = HOVER_FACTOR * dr;
        const zone = Math.max(stationDist * 1.5, 14);
        if (dist < zone) {
          _v2.subVectors(camera.position, wp);
          if (_v2.lengthSq() < 1e-8) _v2.set(0, 1, 0);
          _v2.divideScalar(_v2.length());                 // body → camera
          _v3.copy(wp).addScaledVector(_v2, stationDist); // station (body-relative)
          // drift compensation: the station is defined relative to the
          // body's live position, so lerping toward it follows the orbit.
          const rate = dist < stationDist ? 3 : 0.8;
          camera.position.lerp(_v3, 1 - Math.exp(-rate * dt));
          // face the body
          _m.lookAt(camera.position, wp, _up);
          _q1.setFromRotationMatrix(_m);
          camera.quaternion.slerp(_q1, 1 - Math.exp(-1.2 * dt));
        }
      }
    },
  };

  return api;
}