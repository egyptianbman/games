// js/orbits.js — Keplerian propagator (from docs/research/orbits.md §1). Pure math + SIM clock.
//
// HOW main.js CALLS THIS (integration contract):
//   import { SIM, bodyPosition } from './orbits.js';
//   const getPositionFn = (id) => groups.get(id).position;   // id -> THREE.Vector3 (world)
//   const tDays = SIM.advance(dtSeconds);                    // sim clock, days since epoch
//   group.position.copy(bodyPosition(body, tDays, getPositionFn));
//
// Coordinates: math runs in the ecliptic Z-up frame, then swaps to Three.js Y-up via
// (x, y, z)_three = (x, z, -y)_ecliptic — ecliptic plane = XZ, +Y = ecliptic north.
//
// Orbit elements are already in GAME UNITS (js/data/scale.js): a in game units, angles in
// degrees, periods in days. periodDays < 0 is a retrograde FLAG ONLY (Triton, Halley):
// mean motion uses |periodDays|; the retrograde direction comes from iDeg > 90 (orbit
// normal points south of the ecliptic). Negating n as well would double-negate → prograde.

import { Vector3 } from 'three';

const DEG = Math.PI / 180;
const TWO_PI = 2 * Math.PI;

/** Solve Kepler's equation M = E - e·sinE (Newton–Raphson, 5 iters; <1e-10 rad for e<0.97). */
function solveKepler(M, e) {
  M %= TWO_PI;
  if (M < 0) M += TWO_PI;
  let E = M + e * Math.sin(M); // good starter for all real e (incl. Halley 0.967)
  for (let k = 0; k < 5; k++) {
    E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  }
  return E;
}

/**
 * Position on the Keplerian ellipse at time t, in Three.js world axes (Y-up, ecliptic = XZ).
 * @param orbit {a, e, iDeg, nodeDeg, periDeg, m0Deg, periodDays} — game units, degrees, days.
 *        nodeDeg = Ω, periDeg = ω, m0Deg = M0 at epoch (J2000), periodDays magnitude = T.
 * @param tDays days since epoch (any sign, any magnitude — Kepler is analytic, no drift).
 * @returns {THREE.Vector3} fresh vector, offset from the focus (sun for planets, parent for moons).
 */
export function propagate(orbit, tDays) {
  const n = TWO_PI / Math.abs(orbit.periodDays); // |T| — direction comes from i, not n's sign
  const E = solveKepler(orbit.m0Deg * DEG + n * tDays, orbit.e);
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + orbit.e) * Math.sin(E / 2),
    Math.sqrt(1 - orbit.e) * Math.cos(E / 2),
  );
  const r = orbit.a * (1 - orbit.e * Math.cos(E));
  const i = orbit.iDeg * DEG;
  const Om = orbit.nodeDeg * DEG;
  const u = orbit.periDeg * DEG + nu; // argument of latitude
  const cu = Math.cos(u), su = Math.sin(u);
  const cO = Math.cos(Om), sO = Math.sin(Om);
  const ci = Math.cos(i), si = Math.sin(i);
  // R = Rz(Ω)·Rx(i)·Rz(ω) collapsed (ecliptic Z-up):
  const x = r * (cO * cu - sO * su * ci);
  const y = r * (sO * cu + cO * su * ci);
  const z = r * (su * si);
  // ecliptic Z-up → Three.js Y-up: (x, z, -y) keeps right-handedness
  return new Vector3(x, z, -y);
}

/**
 * World position of a body at time t.
 * @param body  entry from BODIES; orbit === null (Sun) → fixed at origin;
 *              parent === null → heliocentric; else parent-relative (moon/comet system).
 * @param tDays days since epoch.
 * @param getPositionFn (parentId) => THREE.Vector3 — current world position of the parent's
 *              group (main.js supplies `id => groups.get(id).position`). Only called for moons.
 * @returns {THREE.Vector3} fresh vector — safe to .copy() into a group's position.
 */
export function bodyPosition(body, tDays, getPositionFn) {
  if (!body.orbit) return new Vector3(0, 0, 0); // Sun: fixed at origin
  const p = propagate(body.orbit, tDays);
  if (body.parent && getPositionFn) p.add(getPositionFn(body.parent)); // p is fresh; add is safe
  return p;
}

/**
 * Simulation clock: days per real second, HUD-adjustable.
 * timeScale is clamped to [0, 1]; paused freezes the accumulator (advance still returns it).
 */
export const SIM = {
  timeScale: 0.1 / 24, // 0.1 hrs/sec default — slower drift near bodies reads calmer
  paused: false,
  time: 0, // tDays accumulator (days since epoch)
  setTimeScale(v) {
    this.timeScale = Math.min(30, Math.max(0, v));   // matches the slider's 1-30 d/s band; the old 1 d/s clamp yanked the knob back to mid-slider
    return this.timeScale;
  },
  advance(dtSeconds) {
    if (!this.paused) this.time += dtSeconds * this.timeScale;
    return this.time;
  },
};

/**
 * Trace the full ellipse as THREE.Vector3[] (for orbit lines / sanity checks).
 * Uniform in time over one |periodDays| orbit — points bunch near aphelion, where
 * the body actually moves slowly. Returns `segments` points, NOT closed (first ≠ last);
 * use THREE.LineLoop, or append points[0] for a closed THREE.Line.
 */
export function sampleOrbitPoints(orbit, segments = 256) {
  const T = Math.abs(orbit.periodDays);
  const pts = new Array(segments);
  for (let k = 0; k < segments; k++) pts[k] = propagate(orbit, (T * k) / segments);
  return pts;
}
