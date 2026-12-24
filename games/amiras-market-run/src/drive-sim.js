// Pure arcade truck physics on the XZ plane. No Three.js in here, so the
// handling, braking, steering and off-road rules can be unit tested.

import { ROAD, MAX_FORWARD_SPEED } from './config.js';
import { nearestOnRoute, routePose } from './route.js';

export const DRIVE = {
  maxForward: MAX_FORWARD_SPEED,
  maxReverse: 4.2,
  accel: 9.8,
  offroadAccel: 6.0,
  offroadMax: 5.0,
  brake: 17.0,
  reverseAccel: 6.5,
  coast: 3.8,
  offroadCoast: 7.5,
  handbrake: 26.0,
  turnRate: 1.95,
  steerLerp: 10.0,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function approach(value, target, maxDelta) {
  if (value < target) return Math.min(target, value + maxDelta);
  if (value > target) return Math.max(target, value - maxDelta);
  return target;
}

export function createDriveSim(route) {
  let activeRoute = route;
  const state = {
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    steer: 0,
    offroad: false,
    offroadDist: 0,
    accel: 0,
    nearest: null,
  };

  function refreshNear() {
    const near = nearestOnRoute(activeRoute, state.x, state.z);
    state.nearest = near;
    state.offroadDist = Math.abs(near.signed);
    state.offroad = state.offroadDist > ROAD.halfWidth + 0.15;
    return near;
  }

  function setPose(x, z, yaw = 0) {
    state.x = x;
    state.z = z;
    state.yaw = yaw;
    state.speed = 0;
    state.steer = 0;
    state.accel = 0;
    refreshNear();
  }

  function resetAt(s, lateral = ROAD.lane) {
    const pose = routePose(activeRoute, s, lateral);
    setPose(pose.x, pose.z, pose.yaw);
  }

  function update(dt, controls = {}) {
    dt = clamp(dt, 0, 0.05);
    if (dt <= 0) return state;

    refreshNear();
    const previousSpeed = state.speed;
    const maxFwd = state.offroad ? DRIVE.offroadMax : DRIVE.maxForward;

    if (controls.handbrake) {
      state.speed = approach(state.speed, 0, DRIVE.handbrake * dt);
    } else if (controls.throttle) {
      const a = state.offroad ? DRIVE.offroadAccel : DRIVE.accel;
      if (state.speed < maxFwd) state.speed = Math.min(maxFwd, state.speed + a * dt);
    } else if (controls.brake) {
      if (state.speed > 0.25) {
        state.speed = Math.max(0, state.speed - DRIVE.brake * dt);
      } else {
        state.speed = Math.max(-DRIVE.maxReverse, state.speed - DRIVE.reverseAccel * dt);
      }
    } else {
      state.speed = approach(state.speed, 0, (state.offroad ? DRIVE.offroadCoast : DRIVE.coast) * dt);
    }

    // Leaving the road caps your speed smoothly, even if you entered fast.
    if (state.speed > maxFwd) {
      state.speed = Math.max(maxFwd, state.speed - 9.0 * dt);
    }
    state.speed = clamp(state.speed, -DRIVE.maxReverse, DRIVE.maxForward);
    state.accel = (state.speed - previousSpeed) / dt;

    const steerTarget = clamp(Number(controls.steer) || 0, -1, 1);
    state.steer += (steerTarget - state.steer) * Math.min(1, DRIVE.steerLerp * dt);

    const speedFactor = clamp(Math.abs(state.speed) / 3.2, 0, 1);
    if (speedFactor > 0) {
      // steer > 0 is LEFT: positive yaw turns the truck counter-clockwise
      // while moving forward. Reversing flips the yaw response like a real car.
      state.yaw += state.steer * DRIVE.turnRate * speedFactor * Math.sign(state.speed) * dt;
    }

    const fx = -Math.sin(state.yaw);
    const fz = -Math.cos(state.yaw);
    state.x += fx * state.speed * dt;
    state.z += fz * state.speed * dt;
    refreshNear();
    return state;
  }

  // Auto-brake used while unloading at the market.
  function brakeToStop(dt) {
    dt = clamp(dt, 0, 0.05);
    if (Math.abs(state.speed) < 0.02) {
      state.speed = 0;
      return state;
    }
    state.speed = approach(state.speed, 0, 24.0 * dt);
    state.accel = -24.0;
    const fx = -Math.sin(state.yaw);
    const fz = -Math.cos(state.yaw);
    state.x += fx * state.speed * dt;
    state.z += fz * state.speed * dt;
    refreshNear();
    return state;
  }

  // Bounce away from a hazard. (pushX, pushZ) is a world-space shove.
  function applyHit(pushX, pushZ, newSpeed = -1.8) {
    state.x += pushX;
    state.z += pushZ;
    state.speed = newSpeed;
    state.steer = 0;
    refreshNear();
  }

  function setRoute(nextRoute) {
    activeRoute = nextRoute;
    refreshNear();
  }

  return { state, setPose, resetAt, setRoute, update, brakeToStop, applyHit };
}
