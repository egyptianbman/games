// Pure 2D route maths (XZ plane, Y is up). The road ribbon, the truck
// physics, traffic cars, the town set-dressing and the tests all query the
// same sampled Catmull-Rom route.

import {
  ROUTE_POINTS, SHARED_ROUTE_POINTS, SHARED_FORK_POINTS, RUN_DESTINATIONS, BOX,
} from './config.js';

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (
      2 * p1.x +
      (-p0.x + p2.x) * t +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3
    ),
    z: 0.5 * (
      2 * p1.z +
      (-p0.z + p2.z) * t +
      (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
      (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3
    ),
  };
}

export function buildRoute(points = ROUTE_POINTS, samplesPerSegment = 28) {
  const ctrl = points.map(([x, z]) => ({ x, z }));
  const raw = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let j = 0; j < samplesPerSegment; j++) {
      raw.push(catmullRom(p0, p1, p2, p3, j / samplesPerSegment));
    }
  }
  raw.push({ ...ctrl[ctrl.length - 1] });

  const samples = raw.map((p, i) => {
    const a = raw[Math.max(0, i - 1)];
    const b = raw[Math.min(raw.length - 1, i + 1)];
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    // "Right" of travel. Heading north (0, -1) → right is east (1, 0).
    const rx = -tz;
    const rz = tx;
    return { x: p.x, z: p.z, tx, tz, rx, rz, s: 0 };
  });

  let s = 0;
  for (let i = 0; i < samples.length; i++) {
    if (i > 0) {
      s += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
    }
    samples[i].s = s;
  }

  return { samples, length: s };
}

function lowerBound(samples, s) {
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Interpolated sample at arc distance s.
export function sampleRoute(route, s) {
  const { samples } = route;
  const clamped = Math.max(0, Math.min(route.length, s));
  const hi = Math.max(1, lowerBound(samples, clamped));
  const lo = hi - 1;
  const a = samples[lo];
  const b = samples[hi];
  const span = b.s - a.s || 1;
  const k = (clamped - a.s) / span;
  return {
    x: a.x + (b.x - a.x) * k,
    z: a.z + (b.z - a.z) * k,
    tx: a.tx + (b.tx - a.tx) * k,
    tz: a.tz + (b.tz - a.tz) * k,
    rx: a.rx + (b.rx - a.rx) * k,
    rz: a.rz + (b.rz - a.rz) * k,
    s: clamped,
  };
}

// World point at arc distance s and lateral offset (positive = right of travel).
export function routePose(route, s, lateral = 0) {
  const p = sampleRoute(route, s);
  return {
    x: p.x + p.rx * lateral,
    z: p.z + p.rz * lateral,
    tx: p.tx,
    tz: p.tz,
    yaw: Math.atan2(-p.tx, -p.tz),
    s: p.s,
  };
}

// Closest sampled point on the route. `signed` is signed lateral distance
// (positive = right of travel).
export function nearestOnRoute(route, x, z) {
  const { samples } = route;
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const sm = samples[i];
    const dx = x - sm.x;
    const dz = z - sm.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  const sm = samples[best];
  const dx = x - sm.x;
  const dz = z - sm.z;
  return {
    index: best,
    s: sm.s,
    dist: Math.sqrt(bestD2),
    signed: dx * sm.rx + dz * sm.rz,
    x: sm.x,
    z: sm.z,
    tx: sm.tx,
    tz: sm.tz,
    rx: sm.rx,
    rz: sm.rz,
  };
}

function buildRun(meta, index) {
  const route = buildRoute([...SHARED_ROUTE_POINTS, ...SHARED_FORK_POINTS, ...meta.tail]);
  const store = { ...meta.store };
  store.frontZ = store.z + store.depth / 2;
  const unload = {
    x: store.x + 2.35,
    y: 0.02 + BOX.halfH,
    z: store.frontZ + 1.45,
  };
  return {
    ...meta,
    index,
    route,
    store,
    zone: { ...meta.zone },
    unload,
    barriers: meta.barriers.map((b) => ({ ...b })),
    traffic: meta.traffic.map((t) => ({ ...t })),
  };
}

// All playable runs, in menu order. RUN_BY_ID.market is the classic market run.
export const RUNS = RUN_DESTINATIONS.map(buildRun);
export const RUN_BY_ID = Object.fromEntries(RUNS.map((r) => [r.id, r]));

export const ROUTE = RUN_BY_ID.market.route;

// The town's trunk road (shared by every run) and the arc distance where the
// three branches split off.
export const SHARED_ROUTE = buildRoute([...SHARED_ROUTE_POINTS, ...SHARED_FORK_POINTS]);
export const FORK_S = nearestOnRoute(SHARED_ROUTE, SHARED_FORK_POINTS[0][0], SHARED_FORK_POINTS[0][1]).s;

// Pick the next run. The first round (no previous run) goes to Amira's Market;
// after that the destination always changes so no two rounds in a row repeat.
export function chooseRunId(previousId = null, rng = Math.random) {
  const ids = RUNS.map((r) => r.id);
  if (!previousId || !ids.includes(previousId)) return ids[0];
  const other = ids.filter((id) => id !== previousId);
  const k = Math.min(other.length - 1, Math.floor(rng() * other.length));
  return other[Math.max(0, k)];
}
