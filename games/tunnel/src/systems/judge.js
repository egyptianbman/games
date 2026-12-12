import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Shared because judgePass runs every frame and must not allocate; the caller
// copies crossPoint on the same frame it receives it (main.js does), so it is
// only guaranteed valid until the NEXT judgePass call.
const _crossPoint = new THREE.Vector3();

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function judgePass(prevPos, shipPos, ring, shipRadius) {
  if (ring.judged) return null;

  const n = ring.normal;
  const c = ring.position;

  const dPrev =
    (prevPos.x - c.x) * n.x + (prevPos.y - c.y) * n.y + (prevPos.z - c.z) * n.z;
  const dNow =
    (shipPos.x - c.x) * n.x + (shipPos.y - c.y) * n.y + (shipPos.z - c.z) * n.z;

  // Only a negative -> positive crossing counts: flying through the front face
  // along +normal. dPrev <= 0 accepts a ship that starts exactly on the plane
  // (reported as a crossing at t = 0); dNow === 0 is deliberately left to the
  // next frame, so a ship that lands exactly on the plane is still judged
  // instead of wedging the course on this ring.
  if (!(dPrev <= 0 && dNow > 0)) return null;

  // dPrev <= 0 < dNow makes the denominator strictly negative, so t is finite;
  // no epsilon guard needed.
  const t = dPrev / (dPrev - dNow);
  _crossPoint.set(
    prevPos.x + (shipPos.x - prevPos.x) * t,
    prevPos.y + (shipPos.y - prevPos.y) * t,
    prevPos.z + (shipPos.z - prevPos.z) * t,
  );

  // Radial distance is measured IN the ring plane, not the 3D ship-to-centre
  // distance. Stripping the normal component keeps it correct even if the lerp
  // drifted slightly off-plane (exact while ring.normal is unit, per contract).
  let ox = _crossPoint.x - c.x;
  let oy = _crossPoint.y - c.y;
  let oz = _crossPoint.z - c.z;
  const along = ox * n.x + oy * n.y + oz * n.z;
  ox -= along * n.x;
  oy -= along * n.y;
  oz -= along * n.z;
  const r = Math.sqrt(ox * ox + oy * oy + oz * oz);

  const radius = ring.radius;
  // cleanLimit goes negative for a ring narrower than the ship, which no
  // non-negative r satisfies — such a ring can then only be perfect or a clip,
  // which is the right verdict.
  const cleanLimit = radius - shipRadius;

  let tier;
  if (r <= radius * CONFIG.pass.perfectFraction) tier = 'perfect';
  else if (r <= cleanLimit) tier = 'clean';
  else if (r <= radius) tier = 'clip';
  else tier = 'miss';

  const accuracy = tier === 'miss' ? 0 : clamp01(1 - r / radius);

  // track.js advances the course off this flag — skipping it wedges ring 0.
  ring.judged = true;
  ring.status = tier === 'perfect' || tier === 'clean' ? 'passed' : 'missed';

  return { tier, ring, radialDistance: r, accuracy, crossPoint: _crossPoint };
}

// Purely a verdict: main.js sets ring.judged / ring.status itself on this path,
// so judgePass owns the ring mutation and this function must not.
export function safetyCheck(shipPos, ring) {
  if (ring.judged) return null;

  const n = ring.normal;
  const c = ring.position;
  const dx = shipPos.x - c.x;
  const dy = shipPos.y - c.y;
  const dz = shipPos.z - c.z;

  // Only behind the ring plane: a ship that overshot but stayed in front will
  // still cross on a later frame.
  if (dx * n.x + dy * n.y + dz * n.z >= 0) return null;

  const range =
    ring.radius * CONFIG.judge.safetyRangeFactor + CONFIG.judge.safetyRangeOffset;
  return dx * dx + dy * dy + dz * dz > range * range ? 'miss' : null;
}