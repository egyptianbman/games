import * as THREE from 'three';
import { CONFIG } from '../config.js';

const DEG = Math.PI / 180;

// Scratch, so the recycle path never allocates.
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _refUp = new THREE.Vector3(0, 1, 0);
const _refSide = new THREE.Vector3(1, 0, 0);

export function createTrack(scene, ringFactory) {
  // `scene` is part of the contract signature; rings.js owns every mesh the
  // track puts into it.
  void scene;

  const cursor = {
    position: new THREE.Vector3(),
    direction: new THREE.Vector3(0, 0, -1),
  };
  const turn = { yaw: 0, pitch: 0 };

  const rings = [];
  let nextIndex = 0;
  let headIndex = 0;
  let marked = null;
  // Captured from the first update(): reset() takes no arguments, but main.js
  // reads state.rings.next right after reset(), so the fresh window has to be
  // published into the state we have already seen.
  let bound = null;

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function difficulty(state) {
    const t = state.runTime * CONFIG.track.difficultyRamp / CONFIG.track.difficultyMax;
    return t < 1 ? t : 1;
  }

  // Exponential smoothing of the per-ring turn target: raw random headings make
  // the course jitter, an EMA of them makes it snake. Both axes stay inside
  // maxTurnPerRingDeg by construction, so the ramp plateaus instead of
  // becoming unflyable.
  function stepTurn(t) {
    // The ramp floor is load-bearing: difficulty() only reaches 1 after ~26min,
    // so the whole early game sits at t=0. A low floor here made the opening
    // course read as a straight line.
    const cap = CONFIG.track.maxTurnPerRingDeg * DEG * lerp(0.75, 1, t);
    const bias = CONFIG.track.verticalBias;
    const s = CONFIG.track.turnSmoothness;
    turn.yaw += ((Math.random() * 2 - 1) * cap * (1 - bias) - turn.yaw) * s;
    turn.pitch += ((Math.random() * 2 - 1) * cap * bias - turn.pitch) * s;
  }

  function spawn(t) {
    const spacing = lerp(CONFIG.track.spacingMax, CONFIG.track.spacingMin, t);
    const radius = lerp(CONFIG.track.radiusMax, CONFIG.track.radiusMin, t);
    stepTurn(t);

    // World up degenerates once the course nears vertical; fall back to world X.
    const ref = Math.abs(cursor.direction.y) > 0.98 ? _refSide : _refUp;
    _right.copy(ref).cross(cursor.direction).normalize();
    _up.crossVectors(cursor.direction, _right).normalize();

    // A ring's normal is the heading the course arrived with, so it is placed
    // before the heading is bent for the following leg.
    const ring = ringFactory.acquire(nextIndex, cursor.position, cursor.direction, radius);
    rings.push(ring);
    nextIndex += 1;

    cursor.direction
      .applyAxisAngle(_right, turn.yaw)
      .applyAxisAngle(_up, turn.pitch)
      .normalize();
    cursor.position.addScaledVector(cursor.direction, spacing);
  }

  function findPending() {
    for (let i = 0; i < rings.length; i += 1) {
      if (rings[i].status === 'pending') return i;
    }
    return -1;
  }

  // Judged rings linger for `recycleBehind` slots so the ones just flown stay
  // visible behind the ship. The head is the ring the player is aiming at.
  function recycle(t) {
    const limit = headIndex - CONFIG.track.recycleBehind;
    while (rings.length > 0 && rings[0].status !== 'pending' && rings[0].index < limit) {
      ringFactory.release(rings.shift());
      spawn(t);
    }
    while (rings.length < CONFIG.track.ringCount) spawn(t);
  }

  function publish(state, pending) {
    const list = state.rings.active;
    list.length = 0;
    for (let i = 0; i < rings.length; i += 1) list.push(rings[i]);

    state.rings.next = pending >= 0 ? rings[pending] : null;
    state.rings.index = pending >= 0 ? rings[pending].index : nextIndex;

    const target = pending >= 0 ? rings[pending] : null;
    if (marked !== target) {
      if (marked) marked.mesh.userData.isNext = false;
      marked = target;
      if (marked) marked.mesh.userData.isNext = true;
    }
  }

  function reset(state) {
    ringFactory.releaseAll();
    rings.length = 0;
    marked = null;
    nextIndex = 0;
    headIndex = 0;
    turn.yaw = 0;
    turn.pitch = 0;

    cursor.position.set(0, 0, CONFIG.track.firstRingDistance);
    cursor.direction.set(0, 0, -1);

    for (let i = 0; i < CONFIG.track.ringCount; i += 1) spawn(0);

    if (bound) publish(bound, 0);
    if (state) publish(state, 0);
  }

  function update(dt, state) {
    bound = state;
    const t = difficulty(state);

    const before = findPending();
    headIndex = before >= 0 ? rings[before].index : nextIndex;
    recycle(t);

    publish(state, findPending());

    for (let i = 0; i < rings.length; i += 1) ringFactory.animate(rings[i], dt, state);
  }

  function dispose() {
    ringFactory.releaseAll();
    rings.length = 0;
    marked = null;
    ringFactory.dispose();
  }

  return { reset, update, dispose };
}