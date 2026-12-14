// Purrfect Stack — physics slice: cannon-es world, cat bodies, settle + topple.
import * as CANNON from 'cannon-es';

const FIXED_DT = 1 / 120;
const MAX_SUBSTEPS = 5;
const SETTLE_SPEED = 0.3;      // |v| threshold — loose: tower jitter kept resetting the hold,
const SETTLE_SPIN = 0.4;       // |ω| threshold   so re-arm time grew with stack height
const SETTLE_HOLD = 0.25;      // sustained seconds before "settled"
const TOPPLE_DROP = 0.35;       // fall below resting y
const TOPPLE_TILT = (55 * Math.PI) / 180; // tilt from upright
const FLOOR_Y = 0.25;           // cat touching the floor while stacked

export function createPhysics() {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82 * 1.6, 0) });
  world.allowSleep = true;

  const groundMat = new CANNON.Material('ground');
  const catMat = new CANNON.Material('cat');
  world.addContactMaterial(
    new CANNON.ContactMaterial(groundMat, catMat, { friction: 0.9, restitution: 0.05 })
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(catMat, catMat, { friction: 0.9, restitution: 0.05 })
  );

  // Static ground plane, top at y = 0.
  const ground = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane(), material: groundMat });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);

  // Invisible walls keep cats in the room: x = ±6, z = ±4.
  const walls = [
    { pos: [-6, 0, 0], rotY: Math.PI / 2 },   // faces +x
    { pos: [6, 0, 0], rotY: -Math.PI / 2 },   // faces -x
    { pos: [0, 0, -4], rotY: 0 },             // faces +z
    { pos: [0, 0, 4], rotY: Math.PI },        // faces -z
  ];
  for (const w of walls) {
    const body = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane(), material: groundMat });
    body.position.set(w.pos[0], w.pos[1], w.pos[2]);
    body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), w.rotY);
    world.addBody(body);
  }

  /** Live cat entries (for topple scan). */
  const bodies = [];
  let accumulator = 0;

  const _up = new CANNON.Vec3();
  const _rotCenter = new CANNON.Vec3();

  function addCat(cat, position, quaternion) {
    const spec = cat.spec;
    const body = new CANNON.Body({ mass: spec.mass, material: catMat });
    body.linearDamping = 0.18;
    body.angularDamping = 0.45;
    body.allowSleep = true;

    const [cx, cy, cz] = spec.center;
    for (const part of spec.parts) {
      let shape;
      if (part.shape === 'box') {
        shape = new CANNON.Box(new CANNON.Vec3(part.half[0], part.half[1], part.half[2]));
      } else {
        shape = new CANNON.Sphere(part.r);
      }
      body.addShape(shape, new CANNON.Vec3(part.offset[0], part.offset[1], part.offset[2]));
    }

    // Body center = group origin (release position) + center offset, rotated by release yaw.
    if (quaternion) {
      body.quaternion.copy(quaternion);
      quaternion.vmult(new CANNON.Vec3(cx, cy, cz), _rotCenter);
      body.position.set(position.x + _rotCenter.x, position.y + _rotCenter.y, position.z + _rotCenter.z);
    } else {
      body.position.set(position.x + cx, position.y + cy, position.z + cz);
    }

    world.addBody(body);
    const entry = { body, mesh3d: null, cat, restY: null, settleHold: 0, settled: false };
    bodies.push(entry);
    return entry;
  }

  function step(dt) {
    accumulator += Math.min(dt, 0.1);
    let n = 0;
    while (accumulator >= FIXED_DT && n < MAX_SUBSTEPS) {
      world.step(FIXED_DT);
      accumulator -= FIXED_DT;
      n++;
    }
    if (n === MAX_SUBSTEPS) accumulator = 0; // don't let a slow frame snowball
  }

  function isSettled(entry) {
    if (entry.settled) return true;
    const v = entry.body.velocity.length();
    const w = entry.body.angularVelocity.length();
    if (entry.body.sleepState === CANNON.Body.SLEEPING || (v < SETTLE_SPEED && w < SETTLE_SPIN)) {
      entry.settleHold += FIXED_DT; // frame-agnostic: caller runs ~per-frame; bounded error
      if (entry.settleHold >= SETTLE_HOLD) {
        entry.settled = true;
        entry.restY = entry.body.position.y;
        entry.body.sleep();
        return true;
      }
    } else {
      entry.settleHold = 0;
    }
    return false;
  }

  function checkTopple(entries, floorY) {
    const list = entries || bodies;
    for (const entry of list) {
      if (!entry.settled) continue;
      const b = entry.body;
      if (b.position.y < entry.restY - TOPPLE_DROP) return { entry, reason: 'dropped' };
      b.quaternion.vmult(new CANNON.Vec3(0, 1, 0), _up);
      if (Math.acos(Math.min(1, Math.max(-1, _up.y))) > TOPPLE_TILT) return { entry, reason: 'tilted' };
      if (list.length >= 2 && b.position.y < (floorY ?? FLOOR_Y)) return { entry, reason: 'floor' };
    }
    return null;
  }

  function reset() {
    for (const entry of bodies) world.removeBody(entry.body);
    bodies.length = 0;
    accumulator = 0;
  }

  return { world, bodies, addCat, step, isSettled, checkTopple, reset };
}