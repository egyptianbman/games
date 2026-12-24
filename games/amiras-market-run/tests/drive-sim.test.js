import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveSim, DRIVE } from '../src/drive-sim.js';
import { ROUTE, RUN_BY_ID, routePose } from '../src/route.js';
import { ROAD, MAX_FORWARD_SPEED } from '../src/config.js';

function freshSim(s = 0, lateral = 0) {
  const sim = createDriveSim(ROUTE);
  sim.resetAt(s, lateral);
  return sim;
}
function run(sim, seconds, controls, dt = 1 / 60) {
  for (let t = 0; t < seconds; t += dt) sim.update(dt, controls);
  return sim.state;
}

test('throttle accelerates forward along the route and caps at max speed', () => {
  const sim = freshSim(0, 0);
  const s1 = run(sim, 0.5, { throttle: true });
  assert.ok(s1.speed > 4 && s1.speed < 6, `speed after 0.5s: ${s1.speed}`);
  assert.ok(s1.z < 5.4, 'truck moved north');
  // Reaches top speed in a little over a second; stay on the straight section
  // near the depot so the route's first bend doesn't (rightly) flag off-road.
  const s2 = run(sim, 1.0, { throttle: true });
  assert.ok(Math.abs(s2.speed - MAX_FORWARD_SPEED) < 1e-6);
  assert.equal(s2.offroad, false);
});

test('coasting slows down smoothly and brake reverses', () => {
  const sim = freshSim(0, 0);
  run(sim, 2, { throttle: true });
  const before = sim.state.speed;
  run(sim, 0.5, {});
  assert.ok(sim.state.speed < before && sim.state.speed > 0);
  run(sim, 1.2, { brake: true });
  assert.ok(sim.state.speed < 0.3, `expected near stop, got ${sim.state.speed}`);
  const rev = run(sim, 2, { brake: true });
  assert.ok(rev.speed < -1, 'holding brake from standstill reverses');
  assert.ok(rev.speed >= -DRIVE.maxReverse - 1e-6);
});

test('steering left increases yaw when moving forward and mirrors in reverse', () => {
  const sim = freshSim(10, ROAD.lane);
  run(sim, 1, { throttle: true });
  const yaw0 = sim.state.yaw;
  run(sim, 0.6, { throttle: true, steer: 1 });
  assert.ok(sim.state.yaw > yaw0 + 0.3, `yaw didn't increase: ${yaw0} -> ${sim.state.yaw}`);
  const x1 = sim.state.x;
  run(sim, 0.5, { throttle: true, steer: -1 });
  assert.ok(sim.state.steer < 0 && sim.state.x !== x1);
  // Reverse steering flips the yaw direction.
  const back = freshSim(10, ROAD.lane);
  run(back, 1.2, { brake: true });
  const yawR = back.state.yaw;
  run(back, 0.8, { brake: true, steer: 1 });
  assert.ok(back.state.yaw < yawR, 'reversing with left steer should decrease yaw');
});

test('steering response scales with speed (no spinning in place)', () => {
  const sim = freshSim(10, ROAD.lane);
  const y0 = sim.state.yaw;
  run(sim, 1, { steer: 1 });
  assert.ok(Math.abs(sim.state.yaw - y0) < 1e-9, 'stationary truck must not rotate');
});

test('handbrake stops faster than coasting', () => {
  const a = freshSim(10, ROAD.lane);
  const b = freshSim(10, ROAD.lane);
  run(a, 2, { throttle: true });
  run(b, 2, { throttle: true });
  run(a, 0.4, { handbrake: true });
  run(b, 0.4, {});
  assert.ok(Math.abs(a.state.speed) < Math.abs(b.state.speed) - 3);
});

test('off-road slows the truck, caps speed, and clears when back on the road', () => {
  const sim = freshSim(10, ROAD.lane);
  run(sim, 2, { throttle: true });
  assert.equal(sim.state.offroad, false);

  // Place the truck well off the road on the grass.
  const grass = routePose(ROUTE, 30, ROAD.halfWidth + 8);
  sim.setPose(grass.x, grass.z, grass.yaw);
  assert.equal(sim.state.offroad, true);
  const st = run(sim, 2, { throttle: true });
  assert.ok(st.offroad);
  assert.ok(st.speed <= DRIVE.offroadMax + 1e-6, `offroad speed ${st.speed}`);
  assert.ok(st.speed > 2, 'still able to drive back');

  // Put it back on the road: flag clears.
  const lane = routePose(ROUTE, 30, ROAD.lane);
  sim.setPose(lane.x, lane.z, lane.yaw);
  assert.equal(sim.state.offroad, false);
});

test('resetAt snaps to a route pose and clears motion', () => {
  const sim = freshSim(0, 0);
  run(sim, 2, { throttle: true, steer: 1 });
  sim.resetAt(55, ROAD.lane);
  const expected = routePose(ROUTE, 55, ROAD.lane);
  assert.ok(Math.abs(sim.state.x - expected.x) < 1e-9);
  assert.ok(Math.abs(sim.state.z - expected.z) < 1e-9);
  assert.ok(Math.abs(sim.state.yaw - expected.yaw) < 1e-9);
  assert.equal(sim.state.speed, 0);
  assert.equal(sim.state.steer, 0);
  assert.equal(sim.state.offroad, false);
});

test('applyHit bounces the truck and applies knockback', () => {
  const sim = freshSim(20, ROAD.lane);
  run(sim, 1, { throttle: true });
  const x0 = sim.state.x;
  const z0 = sim.state.z;
  sim.applyHit(0.8, -0.3, -2.2);
  assert.ok(Math.abs(sim.state.x - (x0 + 0.8)) < 1e-9);
  assert.ok(Math.abs(sim.state.z - (z0 - 0.3)) < 1e-9);
  assert.equal(sim.state.speed, -2.2);
  assert.equal(sim.state.steer, 0);
});

test('brakeToStop brings the truck to a full stop while still rolling', () => {
  const sim = freshSim(80, ROAD.lane);
  run(sim, 2, { throttle: true });
  const z0 = sim.state.z;
  for (let i = 0; i < 90; i++) sim.brakeToStop(1 / 60);
  assert.equal(sim.state.speed, 0);
  assert.notEqual(sim.state.z, z0);
});

test('dt is clamped so huge frame gaps cannot teleport the truck', () => {
  const sim = freshSim(0, 0);
  run(sim, 1, { throttle: true });
  const before = { x: sim.state.x, z: sim.state.z };
  sim.update(5.0, { throttle: true });
  const moved = Math.hypot(sim.state.x - before.x, sim.state.z - before.z);
  assert.ok(moved <= MAX_FORWARD_SPEED * 0.05 + 1e-6, `moved ${moved}`);
});

test('setRoute switches path queries and resetPose for a different destination', () => {
  const sim = freshSim(10, ROAD.lane);
  const cafe = RUN_BY_ID.cafe;
  sim.setRoute(cafe.route);
  sim.resetAt(cafe.route.length - 10, ROAD.lane);
  const expected = routePose(cafe.route, cafe.route.length - 10, ROAD.lane);
  assert.ok(Math.abs(sim.state.x - expected.x) < 1e-9);
  assert.ok(Math.abs(sim.state.z - expected.z) < 1e-9);
  assert.equal(sim.state.offroad, false);
  assert.ok(Math.abs(sim.state.nearest.s - (cafe.route.length - 10)) < 0.5);
});
