import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Scratch — update must not allocate.
const _desired = new THREE.Vector3();
const _camUp = new THREE.Vector3();

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function createCamera() {
  const camCfg = CONFIG.camera;
  const camera = new THREE.PerspectiveCamera(
    camCfg.fovBase,
    window.innerWidth / Math.max(1, window.innerHeight),
    camCfg.near,
    camCfg.far,
  );

  // Smoothed aim point (per-instance, built once).
  const lookTarget = new THREE.Vector3();
  let snap = true;      // first update after reset() places instead of lerps
  let trauma = 0;
  let lastFov = camCfg.fovBase;

  return {
    camera,

    reset() {
      snap = true;
      trauma = 0;
    },

    shake(amount) {
      trauma = Math.min(trauma + amount, 2);
    },

    update(dt, state) {
      const ship = state.ship;

      // Desired chase pose in ship space: behind and above along ship axes.
      _desired.copy(ship.position)
        .addScaledVector(ship.forward, -camCfg.followDistance)
        .addScaledVector(ship.up, camCfg.followHeight);

      if (snap) {
        camera.position.copy(_desired);
        lookTarget.copy(ship.position).addScaledVector(ship.forward, camCfg.lookAhead);
        snap = false;
      } else {
        // Frame-rate independent exponential smoothing.
        camera.position.lerp(_desired, 1 - Math.exp(-camCfg.positionLerp * dt));
        _desired.copy(ship.position).addScaledVector(ship.forward, camCfg.lookAhead);
        lookTarget.lerp(_desired, 1 - Math.exp(-camCfg.lookLerp * dt));
      }

      // Trauma decays linearly; offset is trauma-squared so small hits barely
      // nudge and big ones rattle. Sines on state.time — deterministic, no alloc.
      trauma = Math.max(0, trauma - camCfg.shakeDecay * dt);
      if (trauma > 0) {
        const amp = camCfg.shakeAmp * trauma * trauma;
        const t = state.time;
        camera.position.x += Math.sin(t * 127.1) * amp;
        camera.position.y += Math.sin(t * 173.3 + 1.7) * amp * 0.8;
        camera.position.z += Math.sin(t * 269.9 + 4.2) * amp;
      }

      // Bank: rotate the ship up vector by a fraction of the visual roll.
      _camUp.copy(ship.up).applyAxisAngle(ship.forward, ship.roll * camCfg.rollFactor);
      camera.up.copy(_camUp);
      camera.lookAt(lookTarget);

      // FOV widens with speed; only touch the projection matrix on real change.
      const speedSpan = CONFIG.ship.maxSpeed - CONFIG.ship.baseSpeed;
      const frac = speedSpan > 0
        ? clamp01((ship.speed - CONFIG.ship.baseSpeed) / speedSpan)
        : 0;
      const fov = camCfg.fovBase + (camCfg.fovMax - camCfg.fovBase) * frac;
      if (Math.abs(fov - lastFov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
        lastFov = fov;
      }
    },

    resize(aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    },

    dispose() {
      // Nothing allocated beyond the camera itself; nothing to tear down.
    },
  };
}