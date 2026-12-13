import * as THREE from 'three';
import { CONFIG, SHIP_DERIVED } from '../config.js';

// Scratch — update/reset paths must not allocate.
const _v1 = new THREE.Vector3();
const _zero = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _qRoll = new THREE.Quaternion();
const _axisZ = new THREE.Vector3(0, 0, 1);
const _worldUp = new THREE.Vector3(0, 1, 0);
const _worldZ = new THREE.Vector3(0, 0, 1);
const _glowBase = new THREE.Color(0x9fe8ff);
const _glowTmp = new THREE.Color();

const deg2rad = Math.PI / 180;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Non-degenerate reference axis for building a frame around `dir`.
function refAxis(dir) {
  return Math.abs(dir.dot(_worldUp)) > 0.98 ? _worldZ : _worldUp;
}

function buildHull() {
  // Nose faces -Z. Sized to ~ship.radius scale: ~7 wide, ~11 long.
  const hull = new THREE.Group();

  const bodyMat = new THREE.MeshBasicMaterial({ color: 0x232c40 });
  const trimMat = new THREE.MeshBasicMaterial({ color: 0x3d4f78 });
  const accentMat = new THREE.MeshBasicMaterial({ color: 0x59e6ff });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0x9fe8ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Fuselage: hex prism tapering toward the nose.
  const fuselageGeo = new THREE.CylinderGeometry(0.15, 1.1, 7.5, 6, 1);
  fuselageGeo.rotateX(-Math.PI / 2);
  const fuselage = new THREE.Mesh(fuselageGeo, bodyMat);
  fuselage.position.z = 0.5;
  hull.add(fuselage);

  const noseGeo = new THREE.ConeGeometry(1.1, 3.2, 6);
  noseGeo.rotateX(-Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, trimMat);
  nose.position.z = -4.6;
  hull.add(nose);

  // Canopy strip — the one bright thing on top, reads as a cockpit.
  const canopyGeo = new THREE.BoxGeometry(0.5, 0.28, 2.2);
  const canopy = new THREE.Mesh(canopyGeo, accentMat);
  canopy.position.set(0, 0.72, -1.6);
  hull.add(canopy);

  // Swept wings with slight dihedral and glowing tips.
  const wingGeo = new THREE.BoxGeometry(3.4, 0.14, 1.7);
  const tipGeo = new THREE.BoxGeometry(0.16, 0.5, 1.1);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(wingGeo, bodyMat);
    wing.position.set(side * 2.1, -0.1, 1.4);
    wing.rotation.y = side * -0.5;
    wing.rotation.z = side * 0.12;
    hull.add(wing);

    const tip = new THREE.Mesh(tipGeo, accentMat);
    tip.position.set(side * 3.65, 0.05, 1.9);
    tip.rotation.y = side * -0.5;
    hull.add(tip);
  }

  const finGeo = new THREE.BoxGeometry(0.14, 1.3, 1.4);
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(finGeo, trimMat);
    fin.position.set(side * 0.85, 0.75, 3.2);
    fin.rotation.z = side * -0.25;
    hull.add(fin);
  }

  // Engine block + additive glow cone per side; glow tracks speed.
  const engineGeo = new THREE.CylinderGeometry(0.42, 0.5, 1.2, 8);
  engineGeo.rotateX(Math.PI / 2);
  const glowGeo = new THREE.ConeGeometry(0.42, 3.4, 8, 1, true);
  glowGeo.rotateX(Math.PI / 2); // apex trails behind, along +Z
  const glows = [];
  for (const side of [-1, 1]) {
    const engine = new THREE.Mesh(engineGeo, trimMat);
    engine.position.set(side * 0.72, -0.15, 3.9);
    hull.add(engine);

    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.set(side * 0.72, -0.15, 5.6);
    hull.add(glow);
    glows.push(glow);
  }

  return { hull, glowMat, glows };
}

export function createShip(scene) {
  const { hull, glowMat, glows } = buildHull();
  scene.add(hull);

  // reset() gets no state, so the state.ship pose is applied on the next
  // update; main.js always runs ship.update before judge and camera that frame.
  const pending = {
    position: new THREE.Vector3(),
    direction: new THREE.Vector3(0, 0, -1),
    snap: true,
  };

  return {
    group: hull,

    reset(startPosition, startDirection) {
      pending.position.copy(startPosition);
      pending.direction.copy(startDirection).normalize();
      pending.snap = true;
      // Snap the visible mesh too so the first rendered frame is already right.
      hull.position.copy(pending.position);
      _basis.lookAt(_zero, pending.direction, refAxis(pending.direction));
      hull.quaternion.setFromRotationMatrix(_basis);
    },

    update(dt, state) {
      const ship = state.ship;
      const input = state.input;
      const cfg = CONFIG.ship;

      if (pending.snap) {
        ship.position.copy(pending.position);
        ship.forward.copy(pending.direction);
        // Gram-Schmidt the reference axis against forward for a clean triad.
        const ref = refAxis(ship.forward);
        ship.up.copy(ref).addScaledVector(ship.forward, -ship.forward.dot(ref)).normalize();
        ship.right.crossVectors(ship.forward, ship.up);
        ship.speed = 0;
        ship.roll = 0;
        ship.velocity.set(0, 0, 0);
        pending.snap = false;
      }

      // Speed ramps toward the target and never snaps: main.js drops
      // state.ship.speed directly on hits and we just climb back from there.
      const target = Math.min(
        cfg.baseSpeed * (input.boost ? cfg.boostMultiplier : 1),
        cfg.maxSpeed,
      );
      const rate = target > ship.speed ? cfg.accelerate : cfg.decelerate;
      ship.speed += clamp(target - ship.speed, -rate * dt, rate * dt);
      ship.speed = clamp(ship.speed, 0, cfg.maxSpeed);

      // Steering, with ring assist as an additive nudge on the steer vector.
      // Additive means a held full-deflection input always wins; assistStrength
      // of 0 skips the block entirely, so no assist and no NaN paths.
      let steerX = input.steerX;
      let steerY = input.steerY;

      if (cfg.assistStrength > 0) {
        const ring = state.rings.next;
        if (ring) {
          _v1.subVectors(ring.position, ship.position);
          const dist = _v1.length();
          if (dist > 1e-6 && dist < cfg.assistRange) {
            _v1.divideScalar(dist);
            if (_v1.dot(ship.forward) > Math.cos(cfg.assistConeDeg * deg2rad)) {
              steerX += _v1.dot(ship.right) * cfg.assistStrength;
              steerY += _v1.dot(ship.up) * cfg.assistStrength;
              steerX = clamp(steerX, -1, 1);
              steerY = clamp(steerY, -1, 1);
            }
          }
        }
      }

      // Flight attitude — contract signs: steerY>0 nose up, steerX>0 nose right.
      const turn = cfg.turnRate * dt;
      ship.forward.applyAxisAngle(ship.right, steerY * turn);
      ship.forward.applyAxisAngle(ship.up, -steerX * turn);
      ship.forward.normalize();
      ship.up.applyAxisAngle(ship.right, steerY * turn);
      ship.up.applyAxisAngle(ship.up, -steerX * turn);
      ship.up.addScaledVector(ship.forward, -ship.up.dot(ship.forward)).normalize();
      ship.right.crossVectors(ship.forward, ship.up);

      // Roll is visual bank only; eases toward -steerX * maxRoll and decays to
      // level (slower, via autoLevel) when there is no lateral steer.
      const rollTarget = -steerX * cfg.maxRollDeg * deg2rad;
      const rollRate = Math.abs(steerX) > 0.05 ? cfg.steerResponse : cfg.steerResponse * cfg.autoLevel;
      ship.roll += (rollTarget - ship.roll) * (1 - Math.exp(-rollRate * dt));

      ship.velocity.copy(ship.forward).multiplyScalar(ship.speed);
      ship.position.addScaledVector(ship.velocity, dt);

      // Pose the mesh: frame basis with nose (-Z local) along forward, then
      // the visual roll about the local Z axis.
      hull.position.copy(ship.position);
      _v1.copy(ship.forward).negate();
      _basis.makeBasis(ship.right, ship.up, _v1);
      hull.quaternion.setFromRotationMatrix(_basis);
      _qRoll.setFromAxisAngle(_axisZ, ship.roll);
      hull.quaternion.multiply(_qRoll);

      // Engine glow: brightness and length track the speed fraction, scaled to
      // the boosted ceiling so the glow peaks exactly at max attainable speed.
      const t = clamp(
        (ship.speed - cfg.baseSpeed) / (SHIP_DERIVED.boostMax - cfg.baseSpeed),
        0,
        1,
      );
      _glowTmp.copy(_glowBase).multiplyScalar(0.55 + t * 1.6);
      glowMat.color.copy(_glowTmp);
      glowMat.opacity = 0.55 + t * 0.45;
      const glowScale = 0.6 + t * 1.3;
      for (const glow of glows) glow.scale.set(1, 1, glowScale);
    },

    dispose() {
      scene.remove(hull);
      hull.traverse((obj) => {
        if (obj.isMesh) {
          obj.geometry.dispose();
          obj.material.dispose();
        }
      });
    },
  };
}