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

const EYE_HEIGHT = 1.7;         // base camera height above surface; touchdown also adds 0.7×r
const APPROACH_TIME = 2.5;      // seconds for the eased descent

const HOVER_FACTOR = 2.5;       // hover/flyby station = 2.5× displayRadius
const TAKEOFF_IMPULSE = 30;     // u/s radial kick on take-off — clears the collision margin

export function createLanding(camera, controls, scene) {
  let state = 'flight';
  let landedBody = null;
  let landedGroup = null;


  let targetBody = null;
  let targetGroup = null;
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

    // approach direction: body → camera, fixed at capture so we descend onto
    // the hemisphere the camera is on (the body's spin carries the anchor).
    _v2.subVectors(camera.position, wp);
    if (_v2.lengthSq() < 1e-8) _v2.set(0, 1, 0);
    _v2.normalize();
    group.getWorldQuaternion(_q1).invert();
    approachLocal.copy(_v2).applyQuaternion(_q1).normalize();

    const dr = body.displayRadius;
    touchLocal.copy(approachLocal).multiplyScalar(EYE_HEIGHT + dr * 1.7);

    // long-range landings glide in gently (L works from ANY distance now)
    const startDist = camera.position.distanceTo(wp);
    duration = startDist > dr * 8 ? Math.min(10, startDist / 40) : APPROACH_TIME;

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
      // impulse along the local surface normal, scaled so the damped travel
      // (impulse/damping ≈ impulse units) clears the body's capture radius ×2
      landedGroup.getWorldQuaternion(_q1);
      _v1.copy(approachLocal).applyQuaternion(_q1);          // world normal
      const kick = Math.max(TAKEOFF_IMPULSE, 2 * Math.max(4 * landedBody.displayRadius, 12));
      controls.velocity.copy(_v1).multiplyScalar(kick);

      state = 'flight';
      landedBody = null;
      landedGroup = null;
      targetBody = null;
      targetGroup = null;

      controls.setEnabled(true);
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

      // ---- flight: hover/flyby station-keeping (comets & asteroids) ----
      // Surface landing is manual only (L key) — no auto-capture (user rule).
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