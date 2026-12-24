import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTE, RUNS, SHARED_ROUTE, FORK_S, buildRoute, sampleRoute, routePose, nearestOnRoute, chooseRunId } from '../src/route.js';
import { DEPOT, ROAD, ROUTE_POINTS, ZONE } from '../src/config.js';

test('route starts at the loading bay heading north', () => {
  const start = routePose(ROUTE, 0, 0);
  assert.ok(Math.abs(start.x - DEPOT.bay.x) < 1e-6);
  assert.ok(Math.abs(start.z - DEPOT.bay.z) < 1e-6);
  assert.ok(Math.abs(start.yaw) < 0.05, `start yaw ${start.yaw}`);
  // At the start the east side is the right side of travel.
  const p1 = routePose(ROUTE, 1, 0);
  assert.ok(p1.z < start.z, 'moving forward decreases z (north)');
  const right = routePose(ROUTE, 5, 2);
  const mid = routePose(ROUTE, 5, 0);
  assert.ok(right.x > mid.x, 'positive lateral is to the right (east) when heading north');
});

test('route is continuous with monotonic arc length', () => {
  assert.ok(ROUTE.length > 100);
  for (let i = 1; i < ROUTE.samples.length; i++) {
    const a = ROUTE.samples[i - 1];
    const b = ROUTE.samples[i];
    assert.ok(b.s > a.s);
    const step = Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok(step < 2.0, `sample jump too large: ${step}`);
  }
});

test('sampleRoute clamps out-of-range arc distances', () => {
  const a = sampleRoute(ROUTE, -50);
  const b = sampleRoute(ROUTE, ROUTE.length + 50);
  assert.deepEqual({ x: a.x, z: a.z, s: a.s }, { x: ROUTE.samples[0].x, z: ROUTE.samples[0].z, s: 0 });
  const last = ROUTE.samples[ROUTE.samples.length - 1];
  assert.ok(Math.abs(b.x - last.x) < 1e-9 && Math.abs(b.z - last.z) < 1e-9);
  assert.equal(b.s, ROUTE.length);
});

test('route ends at Amira\'s Market drop-off', () => {
  const end = routePose(ROUTE, ROUTE.length, ROAD.lane);
  const distToZone = Math.hypot(end.x - ZONE.x, end.z - ZONE.z);
  assert.ok(distToZone < ZONE.radius, `end is ${distToZone.toFixed(2)}m from zone centre`);
  const endCentre = routePose(ROUTE, ROUTE.length, 0);
  assert.ok(Math.abs(endCentre.z - ROUTE_POINTS[ROUTE_POINTS.length - 1][1]) < 0.01);
});

test('every destination run is smooth, unique and ends inside its drop-off zone', () => {
  assert.equal(RUNS.length, 3);
  const ids = new Set(RUNS.map((r) => r.id));
  assert.equal(ids.size, 3);
  const centres = new Set();
  for (const run of RUNS) {
    const z = run.zone;
    const end = routePose(run.route, run.route.length, ROAD.lane);
    const d = Math.hypot(end.x - z.x, end.z - z.z);
    assert.ok(d < z.radius, `${run.id}: right lane ends ${d.toFixed(2)}m from zone`);
    centres.add(`${z.x.toFixed(1)},${z.z.toFixed(1)}`);
    // The route must stay driveable: no hairpin tighter than a 4.5 m radius.
    let minRadius = Infinity;
    for (let s = 0.5; s < run.route.length - 0.5; s += 0.5) {
      const a = routePose(run.route, s - 0.5, 0);
      const b = routePose(run.route, s + 0.5, 0);
      const dy = Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)));
      if (dy > 1e-5) minRadius = Math.min(minRadius, 1 / dy);
    }
    assert.ok(minRadius > 4.5, `${run.id}: tight corner radius ${minRadius.toFixed(2)}m`);
    // Hazards stay away from the spawn point and the delivery zone.
    for (const c of run.traffic) {
      assert.ok(c.s > 20 && c.s < run.route.length - 5, `${run.id} traffic s=${c.s}`);
    }
    for (const b of run.barriers) {
      const p = routePose(run.route, b.s, b.lane);
      assert.ok(Math.hypot(p.x - z.x, p.z - z.z) > z.radius + 2, `${run.id} barrier in zone`);
    }
  }
  assert.equal(centres.size, 3, 'destinations use three different drop-off locations');
});

test('routes fork early past the depot and stay genuinely different', () => {
  assert.ok(FORK_S > 20 && FORK_S < 35, `shared trunk before fork should be short, got ${FORK_S.toFixed(1)}m`);
  assert.ok(SHARED_ROUTE.length < 35);
  const byId = Object.fromEntries(RUNS.map((r) => [r.id, r]));
  // Ordered west / centre / east through the middle of town.
  const midS = FORK_S + 45;
  const midX = Object.fromEntries(RUNS.map((r) => [r.id, routePose(r.route, midS, 0).x]));
  assert.ok(midX.bakery < midX.market - 8, `bakery should run west of centre (${JSON.stringify(midX)})`);
  assert.ok(midX.cafe > midX.market + 8, `cafe should run east of centre (${JSON.stringify(midX)})`);
  // Past the immediate fan-out, no branch stays close to another branch.
  const ids = RUNS.map((r) => r.id);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = byId[ids[i]].route;
      const b = byId[ids[j]].route;
      const maxS = Math.min(a.length, b.length);
      let minSep = Infinity;
      for (let s = FORK_S + 30; s < maxS - 6; s += 1) {
        const pa = routePose(a, s, 0);
        const pb = routePose(b, s, 0);
        minSep = Math.min(minSep, Math.hypot(pa.x - pb.x, pa.z - pb.z));
      }
      assert.ok(minSep > 6.5, `${ids[i]} and ${ids[j]} stay too close after the fork (${minSep.toFixed(1)}m)`);
    }
  }
  // Routes differ in length and each has its own hazards out on its branch.
  const lengths = RUNS.map((r) => r.route.length);
  assert.ok(Math.max(...lengths) - Math.min(...lengths) > 2, `route lengths should vary: ${lengths.map((n) => n.toFixed(1))}`);
  for (const run of RUNS) {
    assert.ok(run.traffic.some((c) => c.s > FORK_S + 30), `${run.id} needs traffic on its branch`);
    assert.ok(run.barriers.every((b) => b.s > FORK_S + 20), `${run.id} barriers belong on its branch`);
  }
});

test('consecutive rounds never repeat the same destination', () => {
  assert.equal(chooseRunId(null), 'market');
  for (const previous of ['market', 'bakery', 'cafe']) {
    for (const r of [0, 0.34, 0.67, 0.999]) {
      const next = chooseRunId(previous, () => r);
      assert.notEqual(next, previous);
      assert.ok(RUNS.some((run) => run.id === next));
    }
  }
});

test('nearestOnRoute finds the road and reports signed lateral offset', () => {
  const p = routePose(ROUTE, 42, 0);
  const near = nearestOnRoute(ROUTE, p.x, p.z);
  assert.ok(Math.abs(near.s - 42) < 1.2, `s=${near.s}`);
  assert.ok(near.dist < 0.2);

  const right = routePose(ROUTE, 42, 2.05);
  const nr = nearestOnRoute(ROUTE, right.x, right.z);
  assert.ok(nr.signed > 1.5 && nr.signed < 2.6, `signed=${nr.signed}`);

  const left = routePose(ROUTE, 42, -2.05);
  const nl = nearestOnRoute(ROUTE, left.x, left.z);
  assert.ok(nl.signed < -1.5 && nl.signed > -2.6, `signed=${nl.signed}`);
});

test('routePose yaw aligns the truck forward vector (-sin, -cos) with travel', () => {
  for (const s of [0, 15, 34, 58, 80, 100]) {
    const p = routePose(ROUTE, s, 0);
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    assert.ok(fx * p.tx + fz * p.tz > 0.98, `yaw mismatch at s=${s}`);
  }
});

test('buildRoute honours custom waypoints', () => {
  const custom = buildRoute([[0, 0], [0, -10]], 4);
  assert.equal(custom.samples.length, 5);
  const end = routePose(custom, custom.length, 0);
  assert.ok(Math.abs(end.x) < 1e-6 && Math.abs(end.z + 10) < 0.05);
});
