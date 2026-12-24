// Amira, the self-sealing box, the delivery truck, traffic cars and road
// barriers. All built from rounded primitives and canvas-painted signs.

import * as THREE from 'three';
import {
  mat, add, roundedBox, sphereGeo, cylGeo, coneGeo, boxGeo, signPlane, glowSprite,
  damp, clamp, lerp, easeOutBack,
} from './kit.js';
import { BOX } from '../config.js';

/* ============================================================
   AMIRA — chibi delivery hero (group origin at feet, faces +Z)
   ============================================================ */

// A smooth scalp shell that wraps the whole head, with a face-framing
// hairline baked into its boundary. Because the shell is one continuous
// surface (no cut triangles and no separate cap), no patch of skin can show
// through at the hairline or temples from any viewing angle.
const HAIR_SHELL = {
  rx: 0.392, ry: 0.37, rz: 0.3996, cx: 0, cy: 0.04, cz: -0.03,
};
function hairThetaEnd(absPhi) {
  const s = (u) => {
    const c = Math.max(0, Math.min(1, u));
    return c * c * (3 - 2 * c);
  };
  if (absPhi <= 0.72) {
    const t = s(absPhi / 0.72);
    return 0.96 + (1.62 - 0.96) * t;
  }
  if (absPhi <= 1.12) {
    const t = s((absPhi - 0.72) / 0.4);
    return 1.62 + (2.18 - 1.62) * t;
  }
  const t = s((absPhi - 1.12) / (Math.PI - 1.12));
  return 2.18 + (2.62 - 2.18) * t;
}
function makeHairShellGeometry() {
  const { rx, ry, rz, cx, cy, cz } = HAIR_SHELL;
  const N_PHI = 96;
  const N_V = 20;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i < N_PHI; i++) {
    const phi = -Math.PI + (i / N_PHI) * Math.PI * 2;
    const thEnd = hairThetaEnd(Math.abs(phi));
    for (let j = 0; j < N_V; j++) {
      const v = j / (N_V - 1);
      const theta = j === 0 ? 0.0001 : thEnd * v;
      const sp = Math.sin(theta);
      pos.push(
        cx + rx * sp * Math.sin(phi),
        cy + ry * Math.cos(theta),
        cz + rz * sp * Math.cos(phi),
      );
      uv.push(i / N_PHI, v);
    }
  }
  for (let i = 0; i < N_PHI; i++) {
    const ni = (i + 1) % N_PHI;
    for (let j = 0; j < N_V - 1; j++) {
      const a = i * N_V + j;
      const b = ni * N_V + j;
      const c = a + 1;
      const d = b + 1;
      if (j > 0) idx.push(a, c, b);
      idx.push(b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function createCharacter() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skin = mat(0xf2c096, { roughness: 0.68 });
  const skinShade = mat(0xe0a375, { roughness: 0.74 });
  const freckle = mat(0xcf9070, { roughness: 0.8 });
  const hair = mat(0x4b2c22, { roughness: 0.56 });
  const hairLight = mat(0x5c382b, { roughness: 0.52 });
  const hairDeep = mat(0x3c221a, { roughness: 0.6 });
  const lash = mat(0x2b1a16, { roughness: 0.5 });
  const teal = mat(0x25b6a6, { roughness: 0.7 });
  const tealDark = mat(0x1a8f84, { roughness: 0.74 });
  const tealLight = mat(0x58d8c8, { roughness: 0.66 });
  const navy = mat(0x2f3b60, { roughness: 0.8 });
  const yellow = mat(0xffd75e, { roughness: 0.6 });
  const yellowDeep = mat(0xf5b93b, { roughness: 0.65 });
  const coral = mat(0xf0545b, { roughness: 0.6 });
  const coralDeep = mat(0xd63f47, { roughness: 0.64 });
  const wood = mat(0xb5743f, { roughness: 0.82 });
  const dark = mat(0x2b1d1a, { roughness: 0.5 });
  const white = mat(0xffffff, { roughness: 0.4 });
  const cream = mat(0xfff6ea, { roughness: 0.5 });
  const blush = mat(0xf29b8f, { roughness: 0.82 });
  const iris = mat(0x3a221a, { roughness: 0.35 });
  const irisAmber = mat(0x9c5b33, { roughness: 0.4 });
  const irisGlow = mat(0xc9803f, { roughness: 0.45 });
  const pupil = mat(0x1d100c, { roughness: 0.3 });
  const mouthMat = mat(0x7a3a34, { roughness: 0.55 });
  const sparkleMat = new THREE.MeshStandardMaterial({ color: 0xfffdf8, emissive: 0xfff2d8, emissiveIntensity: 0.35, roughness: 0.2 });
  sparkleMat.userData.disposable = true;

  const unitSphere = sphereGeo(1, 24, 18);
  const blob = (parent, material, x, y, z, sx, sy, sz, opts = {}) => add(
    parent, unitSphere, material, x, y, z, { sx, sy, sz, ...opts },
  );

  // ---- legs (animated separately so the torso can bob) ----
  function makeLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.145, 0.6, 0);
    add(leg, roundedBox(0.2, 0.44, 0.22, 0.08), navy, 0, -0.22, 0);
    add(leg, roundedBox(0.205, 0.065, 0.225, 0.03), white, 0, -0.425, 0.01);
    add(leg, roundedBox(0.235, 0.17, 0.345, 0.075), coral, 0, -0.495, 0.075);
    add(leg, roundedBox(0.245, 0.055, 0.355, 0.025), white, 0, -0.56, 0.075);
    // yellow velcro strap + tiny button on the outer side
    add(leg, roundedBox(0.24, 0.045, 0.075, 0.02), yellow, 0, -0.462, 0.165);
    add(leg, sphereGeo(0.03, 10, 8), white, side * 0.112, -0.495, 0.06, { sx: 0.45, cast: false });
    root.add(leg);
    return leg;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // ---- torso & apron ----
  add(body, roundedBox(0.6, 0.6, 0.4, 0.17), teal, 0, 0.88, 0);
  // apron waistband wrapping around the body
  add(body, roundedBox(0.625, 0.085, 0.425, 0.05), yellowDeep, 0, 0.955, 0);
  // apron front panel + bib
  add(body, roundedBox(0.45, 0.5, 0.07, 0.085), yellow, 0, 0.83, 0.208);
  add(body, roundedBox(0.3, 0.23, 0.065, 0.06), yellow, 0, 1.065, 0.205);
  // stitched pocket + coral heart
  add(body, roundedBox(0.25, 0.165, 0.035, 0.045), yellowDeep, 0, 0.752, 0.249);
  add(body, roundedBox(0.255, 0.02, 0.028, 0.012), yellow, 0, 0.828, 0.254, { cast: false });
  const heartShape = new THREE.Shape();
  heartShape.moveTo(0, -0.045);
  heartShape.bezierCurveTo(-0.02, -0.02, -0.065, 0.005, -0.065, 0.035);
  heartShape.bezierCurveTo(-0.065, 0.07, -0.02, 0.075, 0, 0.04);
  heartShape.bezierCurveTo(0.02, 0.075, 0.065, 0.07, 0.065, 0.035);
  heartShape.bezierCurveTo(0.065, 0.005, 0.02, -0.02, 0, -0.045);
  const heartGeo = new THREE.ExtrudeGeometry(heartShape, { depth: 0.02, bevelEnabled: false });
  add(body, heartGeo, coral, 0, 0.765, 0.27, { cast: false, sx: 0.82, sy: 0.82, sz: 1 });
  // wooden spoon tucked into the pocket
  const spoon = new THREE.Group();
  spoon.position.set(0.088, 0.89, 0.245);
  spoon.rotation.z = -0.2;
  add(spoon, cylGeo(0.016, 0.016, 0.17, 8), wood, 0, 0.02, 0);
  blob(spoon, wood, 0, 0.125, 0, 0.036, 0.048, 0.017, { cast: false });
  body.add(spoon);

  // shoulder straps + buttons
  for (const s of [-1, 1]) {
    add(body, roundedBox(0.05, 0.27, 0.065, 0.02), yellow, s * 0.125, 1.16, 0.176, { rz: s * 0.29 });
    add(body, sphereGeo(0.027, 8, 6), white, s * 0.11, 1.065, 0.25);
    // back straps
    add(body, roundedBox(0.05, 0.26, 0.06, 0.02), yellow, s * 0.115, 1.14, -0.176, { rz: -s * 0.22 });
  }
  // apron bow at the back, gathered at the waist
  blob(body, yellow, -0.1, 0.965, -0.228, 0.09, 0.055, 0.04, { rz: 0.32 });
  blob(body, yellow, 0.1, 0.965, -0.228, 0.09, 0.055, 0.04, { rz: -0.32 });
  blob(body, yellowDeep, 0, 0.95, -0.232, 0.048, 0.05, 0.045);
  blob(body, yellow, -0.06, 0.845, -0.218, 0.036, 0.1, 0.024, { rz: 0.2 });
  blob(body, yellow, 0.06, 0.845, -0.218, 0.036, 0.1, 0.024, { rz: -0.2 });

  // neck + round collar
  add(body, cylGeo(0.11, 0.115, 0.13, 12), skinShade, 0, 1.2, 0);
  add(body, new THREE.TorusGeometry(0.13, 0.038, 8, 20), tealLight, 0, 1.188, 0.015, { rx: Math.PI / 2, sx: 1.0, sz: 0.92 });
  add(body, sphereGeo(0.028, 8, 6), yellow, 0, 1.165, 0.152);

  // ---- arms ----
  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.36, 1.08, 0);
    add(arm, roundedBox(0.17, 0.27, 0.2, 0.075), teal, 0, -0.115, 0);
    add(arm, roundedBox(0.185, 0.06, 0.215, 0.03), tealLight, 0, -0.24, 0);
    add(arm, roundedBox(0.125, 0.24, 0.135, 0.06), skin, 0, -0.345, 0);
    add(arm, roundedBox(0.14, 0.05, 0.15, 0.02), yellow, 0, -0.425, 0);
    add(arm, sphereGeo(0.095, 14, 11), skin, 0, -0.49, 0);
    // little thumb nub on the inner side
    blob(arm, skin, -side * 0.07, -0.475, 0.035, 0.045, 0.055, 0.045);
    arm.rotation.z = side * 0.09;
    body.add(arm);
    return arm;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // ---- head ----
  const head = new THREE.Group();
  head.position.set(0, 1.5, 0);
  body.add(head);

  const faceZ = (x, y) => {
    const nx = x / 0.35;
    const ny = y / (0.35 * 0.96);
    return 0.05 + 0.35 * 0.94 * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  };

  // face
  add(head, sphereGeo(0.35, 32, 24), skin, 0, 0, 0.05, { sy: 0.96, sz: 0.94 });

  // continuous scalp shell with the hairline shaped in
  add(head, makeHairShellGeometry(), hair, 0, 0, 0);

  // crown volume / sweeping top locks
  blob(head, hairLight, -0.1, 0.345, 0.015, 0.17, 0.078, 0.215, { rz: 0.3 });
  blob(head, hair, 0.13, 0.34, -0.005, 0.15, 0.072, 0.19, { rz: -0.28 });
  blob(head, hairLight, 0.0, 0.325, -0.2, 0.25, 0.1, 0.16, { rx: -0.35 });

  // fringe: side-swept bangs layer over the hairline edge
  blob(head, hairLight, -0.105, 0.255, 0.295, 0.165, 0.105, 0.072, { rz: 0.28 });
  blob(head, hair, 0.14, 0.258, 0.288, 0.145, 0.1, 0.068, { rz: -0.32 });
  blob(head, hairDeep, 0.005, 0.212, 0.324, 0.075, 0.084, 0.055, { rz: 0.12 });
  blob(head, hair, -0.19, 0.198, 0.298, 0.055, 0.07, 0.055, { rz: 0.36 });
  blob(head, hairLight, 0.205, 0.2, 0.29, 0.052, 0.066, 0.052, { rz: -0.36 });
  blob(head, hair, -0.262, 0.19, 0.238, 0.082, 0.135, 0.068, { rz: 0.4 });
  blob(head, hairLight, 0.266, 0.194, 0.234, 0.078, 0.13, 0.066, { rz: -0.42 });

  // face-framing side locks
  blob(head, hair, -0.328, -0.055, 0.108, 0.064, 0.178, 0.078, { rz: 0.08 });
  blob(head, hair, 0.328, -0.055, 0.108, 0.064, 0.178, 0.078, { rz: -0.08 });
  blob(head, hairDeep, -0.306, -0.215, 0.122, 0.05, 0.082, 0.058, { rz: 0.24 });
  blob(head, hairDeep, 0.306, -0.215, 0.122, 0.05, 0.082, 0.058, { rz: -0.24 });

  // ponytail (animated gently in update)
  const pony = new THREE.Group();
  pony.position.set(0, -0.02, -0.38);
  head.add(pony);
  blob(pony, hair, 0, 0.0, -0.065, 0.16, 0.155, 0.15);
  blob(pony, hairDeep, 0, -0.075, -0.13, 0.105, 0.11, 0.1);
  const tieGeo = new THREE.TorusGeometry(0.098, 0.03, 8, 18);
  add(pony, tieGeo, yellow, 0, -0.088, -0.15, { rx: 1.82 });
  blob(pony, hair, 0.01, -0.2, -0.185, 0.135, 0.17, 0.125);
  blob(pony, hairLight, -0.01, -0.36, -0.17, 0.1, 0.14, 0.095);
  blob(pony, hair, 0.006, -0.485, -0.125, 0.062, 0.1, 0.058, { rz: 0.12, rx: -0.2 });
  // tiny yellow bow on the tie
  blob(pony, yellowDeep, -0.075, -0.06, -0.205, 0.045, 0.03, 0.024, { rz: 0.4 });
  blob(pony, yellowDeep, 0.075, -0.06, -0.205, 0.045, 0.03, 0.024, { rz: -0.4 });

  // daisy hair clip on the right temple
  const clip = new THREE.Group();
  clip.position.set(0.297, 0.2, 0.298);
  clip.rotation.set(-0.2, 0.55, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    blob(clip, yellow, Math.cos(a) * 0.042, Math.sin(a) * 0.042, 0, 0.032, 0.032, 0.018, { cast: false });
  }
  blob(clip, coral, 0, 0, 0.014, 0.025, 0.025, 0.016, { cast: false });
  head.add(clip);

  // ---- face features ----
  // eyes: sclera, layered iris, pupil, catchlights and upper lashes
  const eyeGeo = {
    lash: new THREE.TorusGeometry(0.064, 0.01, 6, 18, Math.PI),
  };
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(s * 0.132, 0.012, 0.344);
    eye.rotation.y = s * 0.34;
    head.add(eye);
    blob(eye, cream, 0, 0.004, 0.006, 0.064, 0.082, 0.024, { cast: false });
    blob(eye, iris, 0, 0.006, 0.014, 0.057, 0.074, 0.02, { cast: false });
    blob(eye, irisAmber, 0, -0.004, 0.022, 0.043, 0.057, 0.016, { cast: false });
    blob(eye, irisGlow, 0, -0.027, 0.027, 0.036, 0.03, 0.013, { cast: false });
    blob(eye, pupil, 0, 0.002, 0.03, 0.028, 0.038, 0.012, { cast: false });
    blob(eye, sparkleMat, -0.02, 0.031, 0.036, 0.017, 0.02, 0.011, { cast: false });
    blob(eye, sparkleMat, 0.022, -0.024, 0.036, 0.008, 0.009, 0.006, { cast: false });
    const upperLash = new THREE.Mesh(eyeGeo.lash, lash);
    upperLash.position.set(0, 0.012, 0.022);
    upperLash.scale.set(1.0, 1.26, 1.0);
    upperLash.castShadow = false;
    eye.add(upperLash);
    // outer lash flick
    blob(eye, lash, s * 0.06, 0.045, 0.026, 0.019, 0.007, 0.006, { rz: s * 0.75, cast: false });

    // eyebrow
    const brow = new THREE.Group();
    brow.position.set(s * 0.135, 0.108, 0.338);
    brow.rotation.y = s * 0.36;
    brow.rotation.z = s * 0.1;
    add(brow, roundedBox(0.09, 0.022, 0.018, 0.01), hairDeep, 0, 0, 0, { cast: false });
    head.add(brow);

    // rosy cheeks
    const cheek = new THREE.Group();
    cheek.position.set(s * 0.215, -0.098, 0.302);
    cheek.rotation.y = s * 0.52;
    blob(cheek, blush, 0, 0, 0, 0.052, 0.032, 0.013, { cast: false });
    head.add(cheek);

    // freckles across the cheeks
    for (const [fx, fy] of [[0.175, -0.046], [0.198, -0.058], [0.222, -0.066]]) {
      add(head, sphereGeo(0.0068, 6, 5), freckle, s * fx, fy, faceZ(s * fx, fy) + 0.003, { cast: false });
    }
  }
  // nose
  add(head, sphereGeo(0.027, 10, 8), skinShade, 0, -0.04, 0.386, { sy: 0.82, sz: 0.55, cast: false });
  // smile
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.015, 6, 16, Math.PI), mouthMat);
  smile.position.set(0, -0.092, 0.36);
  smile.rotation.z = Math.PI;
  smile.scale.set(1.0, 0.82, 1.0);
  smile.castShadow = false;
  head.add(smile);
  // tiny lower lip highlight
  blob(head, blush, 0, -0.128, 0.362, 0.026, 0.012, 0.008, { cast: false });

  let phase = 0;
  function update(dt, t, info = {}) {
    const speed = Math.abs(info.speed || 0);
    const carrying = info.carrying || null;
    const move = clamp(speed / 4.0, 0, 1.2);
    if (move > 0.02) phase += dt * (7.2 + speed * 1.15);

    const swing = Math.sin(phase) * 0.72 * Math.min(1, move);
    legL.rotation.x = damp(legL.rotation.x, swing, 16, dt);
    legR.rotation.x = damp(legR.rotation.x, -swing, 16, dt);

    let armTargetL;
    let armTargetR;
    if (carrying === 'box') {
      armTargetL = armTargetR = -2.68;
    } else if (carrying === 'food') {
      armTargetL = armTargetR = -1.42;
    } else {
      armTargetL = -swing * 0.85;
      armTargetR = swing * 0.85;
    }
    armL.rotation.x = damp(armL.rotation.x, armTargetL, 13, dt);
    armR.rotation.x = damp(armR.rotation.x, armTargetR, 13, dt);
    armL.rotation.z = damp(armL.rotation.z, carrying ? -0.2 : -0.09, 9, dt);
    armR.rotation.z = damp(armR.rotation.z, carrying ? 0.2 : 0.09, 9, dt);

    const bob = Math.abs(Math.sin(phase)) * 0.045 * Math.min(1, move);
    body.position.y = damp(body.position.y, bob + Math.sin(t * 2.1) * 0.007, 14, dt);
    body.rotation.x = damp(body.rotation.x, move * 0.075, 10, dt);
    head.rotation.z = Math.sin(t * 1.7) * 0.018;
    head.rotation.x = damp(head.rotation.x, carrying === 'box' ? -0.08 : move * -0.03, 8, dt);

    // ponytail bounce
    const ponySwing = Math.sin(phase) * 0.07 * Math.min(1, move);
    const ponyIdle = Math.sin(t * 1.4) * 0.025;
    pony.rotation.x = damp(pony.rotation.x, move * 0.1 + Math.sin(phase * 2) * 0.025 * Math.min(1, move), 9, dt);
    pony.rotation.z = damp(pony.rotation.z, ponySwing + ponyIdle, 10, dt);
  }

  return { group: root, update, body, head, armL, armR, legL, legR };
}

/* ============================================================
   BOX — cardboard box with opening/closing flaps, tape and label
   ============================================================ */
export function createBox() {
  const group = new THREE.Group();
  const visual = new THREE.Group();
  group.add(visual);

  const W = BOX.w;
  const H = BOX.h;
  const D = BOX.d;
  const T = 0.045;
  const card = mat(0xdba462, { roughness: 0.86 });
  const cardLight = mat(0xe7b675, { roughness: 0.86 });
  const cardDark = mat(0xb67d43, { roughness: 0.9 });
  const tapeMat = mat(0xf3e0b2, { roughness: 0.42, metalness: 0.02 });
  tapeMat.userData.disposable = true;

  // bottom & walls
  add(visual, roundedBox(W, 0.055, D, 0.035), cardDark, 0, -H / 2 + 0.0275, 0);
  for (const s of [-1, 1]) {
    add(visual, roundedBox(T, H, D, 0.03), card, s * (W / 2 - T / 2), 0, 0);
    add(visual, roundedBox(W - T * 1.6, H, T, 0.03), card, 0, 0, s * (D / 2 - T / 2));
  }
  // inner floor shadow
  add(visual, boxGeo(W - T * 2, 0.01, D - T * 2), mat(0x7d5429, { roughness: 1 }), 0, -H / 2 + 0.06, 0, { cast: false });

  // label on the front (+Z faces the pack camera)
  const label = signPlane("AMIRA'S MARKET", 0.56, 0.3, {
    width: 384, height: 204, bg: '#fff8e8', fg: '#1f7a72', border: '#ef5d58', borderWidth: 14,
    radius: 24, weight: 900, subtitle: 'HANDLE WITH CARE', fit: 0.86,
  });
  label.position.set(0, -0.015, D / 2 + 0.008);
  visual.add(label);
  // little heart sticker on the back
  const backLabel = signPlane('♥', 0.26, 0.2, { width: 128, height: 96, bg: 'transparent', fg: '#ef5d58', radius: 0, fit: 0.8 });
  backLabel.position.set(0, 0, -D / 2 - 0.008);
  backLabel.rotation.y = Math.PI;
  visual.add(backLabel);

  // ---------- flaps ----------
  const OPEN_ANGLE = -1.98;
  function makeFlap({ x, y, z, yaw, width, length, order }) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = yaw;
    const mesh = add(pivot, roundedBox(width, 0.034, length, 0.03), cardLight, 0, 0, length / 2);
    mesh.castShadow = true;
    visual.add(pivot);
    return { pivot, order };
  }
  const topY = H / 2;
  const flaps = {
    back: makeFlap({ x: 0, y: topY + 0.016, z: -D / 2 + 0.015, yaw: 0, width: W - 0.03, length: D / 2 - 0.03, order: 'first' }),
    front: makeFlap({ x: 0, y: topY + 0.028, z: D / 2 - 0.015, yaw: Math.PI, width: W - 0.03, length: D / 2 - 0.03, order: 'first' }),
    right: makeFlap({ x: W / 2 - 0.015, y: topY + 0.005, z: 0, yaw: -Math.PI / 2, width: D - 0.03, length: W / 2 - 0.03, order: 'second' }),
    left: makeFlap({ x: -W / 2 + 0.015, y: topY + 0.005, z: 0, yaw: Math.PI / 2, width: D - 0.03, length: W / 2 - 0.03, order: 'second' }),
  };

  // packing tape (appears when sealed)
  const tape = new THREE.Group();
  add(tape, roundedBox(0.14, 0.02, D + 0.05, 0.015), tapeMat, 0, topY + 0.075, 0, { cast: false });
  add(tape, roundedBox(0.14, 0.38, 0.02, 0.012), tapeMat, 0, 0.12, D / 2 + 0.026, { cast: false });
  add(tape, roundedBox(0.14, 0.38, 0.02, 0.012), tapeMat, 0, 0.12, -D / 2 - 0.026, { cast: false });
  tape.visible = false;
  visual.add(tape);

  const contents = new THREE.Group();
  visual.add(contents);
  const SLOTS = [
    [-0.21, -0.05, 0.05],
    [0.04, -0.07, -0.1],
    [0.21, -0.04, 0.11],
  ];

  let sealProgress = 0;
  let bounce = 0;
  let bounceVel = 0;

  function applyFlaps(k) {
    sealProgress = k;
    const firstK = clamp(k / 0.55, 0, 1);
    const secondK = clamp((k - 0.42) / 0.58, 0, 1);
    for (const f of Object.values(flaps)) {
      const p = f.order === 'first' ? firstK : secondK;
      const e = p * p * (3 - 2 * p);
      f.pivot.rotation.x = lerp(OPEN_ANGLE, 0, e);
    }
    contents.visible = k < 0.34;
    const tk = clamp((k - 0.6) / 0.4, 0, 1);
    tape.visible = tk > 0.01;
    const ts = 0.45 + 0.55 * easeOutBack(clamp(tk, 0, 1));
    tape.scale.setScalar(ts);
  }

  function setOpen() {
    applyFlaps(0);
    contents.visible = true;
    tape.visible = false;
    bounce = 0;
    bounceVel = 0;
    visual.scale.set(1, 1, 1);
  }

  function setSealProgress(k) {
    applyFlaps(clamp(k, 0, 1));
  }

  function addFood(mesh, slotIndex) {
    const slot = SLOTS[slotIndex % SLOTS.length];
    if (mesh.parent) mesh.parent.remove(mesh);
    mesh.position.set(slot[0], slot[1], slot[2]);
    mesh.rotation.set(0, slotIndex * 0.7 - 0.5, 0);
    mesh.scale.setScalar(0.78);
    contents.add(mesh);
    contents.visible = sealProgress < 0.34;
  }

  function clearContents() {
    while (contents.children.length) contents.remove(contents.children[0]);
  }

  function getSlotWorld(slotIndex, out) {
    const slot = SLOTS[slotIndex % SLOTS.length];
    out.set(slot[0], slot[1], slot[2]);
    visual.updateWorldMatrix(true, false);
    return out.applyMatrix4(visual.matrixWorld);
  }

  function kick(amount = 1) {
    bounceVel += 5.5 * amount;
  }

  function update(dt, t) {
    // little spring so the box squashes when food lands / it gets grabbed
    bounceVel += (-bounce * 150 - bounceVel * 14) * dt;
    bounce += bounceVel * dt;
    const b = clamp(bounce, -0.2, 0.2);
    visual.scale.set(1 - b * 0.07, 1 + b * 0.11, 1 - b * 0.07);
  }

  setOpen();

  return {
    group, visual, contents, flaps, tape,
    setOpen, setSealProgress, addFood, clearContents, getSlotWorld, kick, update,
    get sealProgress() { return sealProgress; },
  };
}

/* ============================================================
   TRUCK — cherry-red cab + cream flatbed carrying the box
   ============================================================ */
export function createTruck() {
  const group = new THREE.Group();
  const suspension = new THREE.Group();
  group.add(suspension);

  const red = mat(0xf0545b, { roughness: 0.45, metalness: 0.08 });
  const redDeep = mat(0xcf3e46, { roughness: 0.5 });
  const cream = mat(0xfff0d4, { roughness: 0.58 });
  const coralRail = mat(0xef6a5e, { roughness: 0.5 });
  const chrome = mat(0xe9e6dd, { roughness: 0.35, metalness: 0.45 });
  const dark = mat(0x2a3045, { roughness: 0.72 });
  const glass = mat(0x17364f, { roughness: 0.12, metalness: 0.4 });
  const tire = mat(0x232733, { roughness: 0.92 });
  const hub = mat(0xffd75e, { roughness: 0.45, metalness: 0.25 });
  const yellow = mat(0xffd75e, { roughness: 0.5 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff4b8, emissive: 0xffe27a, emissiveIntensity: 1.2, roughness: 0.3 });
  lightMat.userData.disposable = true;
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff4b4b, emissive: 0xff2f2f, emissiveIntensity: 0.8, roughness: 0.4 });
  tailMat.userData.disposable = true;

  // chassis
  add(suspension, roundedBox(1.92, 0.22, 5.0, 0.08), dark, 0, 0.72, -0.02);

  // ---------- cab (front = -Z) ----------
  const cabZ = -1.58;
  add(suspension, roundedBox(2.15, 1.5, 1.78, 0.25), red, 0, 1.5, cabZ);
  add(suspension, roundedBox(1.92, 0.16, 1.5, 0.08), redDeep, 0, 2.29, cabZ + 0.03);
  // sun visor
  add(suspension, roundedBox(1.96, 0.09, 0.3, 0.035), redDeep, 0, 2.25, -2.38);
  // windshield + glass reflection
  add(suspension, roundedBox(1.72, 0.72, 0.09, 0.12), glass, 0, 1.82, -2.455, { cast: false });
  add(suspension, roundedBox(0.14, 0.92, 0.03, 0.05), mat(0xffffff, { roughness: 0.2, transparent: true, opacity: 0.16 }), -0.38, 1.82, -2.505, { rz: -0.55, cast: false });
  add(suspension, roundedBox(0.09, 0.92, 0.03, 0.04), mat(0xffffff, { roughness: 0.2, transparent: true, opacity: 0.1 }), -0.08, 1.82, -2.505, { rz: -0.55, cast: false });
  // wipers
  for (const x of [-0.35, 0.3]) {
    add(suspension, boxGeo(0.42, 0.03, 0.03), dark, x, 1.5, -2.51, { rz: 0.18, cast: false });
  }
  // side windows
  for (const s of [-1, 1]) {
    add(suspension, roundedBox(0.08, 0.62, 0.92, 0.11), glass, s * 1.065, 1.85, -1.78, { cast: false });
    // door handle
    add(suspension, roundedBox(0.07, 0.07, 0.24, 0.03), yellow, s * 1.09, 1.32, -1.25);
    // mirror arm + mirror
    add(suspension, boxGeo(0.2, 0.035, 0.035), dark, s * 1.16, 1.9, -2.2, { cast: false });
    add(suspension, roundedBox(0.13, 0.3, 0.22, 0.055), yellow, s * 1.28, 1.82, -2.18);
    // cab step
    add(suspension, roundedBox(0.2, 0.08, 0.66, 0.035), dark, s * 1.04, 0.82, -1.52);
    // little heart badge on doors
    add(suspension, sphereGeo(0.07, 10, 8), cream, s * 1.082, 1.12, -1.45, { sx: 0.35, sy: 1, sz: 1.15, cast: false });
  }
  // grille, bumper, headlights
  add(suspension, roundedBox(0.95, 0.34, 0.08, 0.08), dark, 0, 1.12, -2.47);
  for (const y of [1.04, 1.12, 1.2]) add(suspension, boxGeo(0.72, 0.025, 0.03), chrome, 0, y, -2.515, { cast: false });
  add(suspension, roundedBox(2.24, 0.24, 0.3, 0.1), chrome, 0, 0.8, -2.45);
  for (const s of [-1, 1]) {
    add(suspension, sphereGeo(0.16, 14, 10), lightMat, s * 0.74, 1.18, -2.44, { sx: 1, sy: 1, sz: 0.55, cast: false });
    add(suspension, new THREE.TorusGeometry(0.155, 0.035, 6, 16), chrome, s * 0.74, 1.18, -2.475, { cast: false });
  }
  // front plate
  const plate = signPlane('AMIRA', 0.62, 0.17, { width: 256, height: 72, bg: '#fff8e8', fg: '#1f7a72', border: '#2a3045', borderWidth: 8, radius: 12, fit: 0.84 });
  plate.position.set(0, 0.8, -2.605);
  suspension.add(plate);
  // roof marker lights
  for (const x of [-0.5, 0, 0.5]) {
    add(suspension, roundedBox(0.16, 0.07, 0.12, 0.03), mat(0xffb347, { emissive: 0xff9d2e, emissiveIntensity: 0.5, roughness: 0.4 }), x, 2.4, -2.25, { cast: false });
  }

  // ---------- cargo bed (rear = +Z) ----------
  const bedZ = 1.34;
  add(suspension, roundedBox(2.15, 0.16, 2.78, 0.06), cream, 0, 1.14, bedZ);
  for (const s of [-1, 1]) {
    add(suspension, roundedBox(0.12, 0.46, 2.72, 0.05), cream, s * 1.05, 1.45, bedZ);
    add(suspension, roundedBox(0.15, 0.08, 2.76, 0.035), coralRail, s * 1.05, 1.69, bedZ);
    // cargo side logos
    const sideSign = signPlane("AMIRA'S MARKET", 2.16, 0.32, {
      width: 640, height: 100, bg: 'transparent', fg: '#1f7a72', radius: 0, fit: 0.92,
    });
    sideSign.position.set(s * 1.118, 1.45, bedZ);
    sideSign.rotation.y = s * Math.PI / 2;
    suspension.add(sideSign);
  }
  // bulkhead behind the cab
  add(suspension, roundedBox(2.12, 0.6, 0.12, 0.05), cream, 0, 1.5, -0.04);
  add(suspension, roundedBox(2.15, 0.09, 0.15, 0.035), coralRail, 0, 1.8, -0.04);
  // tailgate
  add(suspension, roundedBox(2.12, 0.46, 0.12, 0.05), cream, 0, 1.45, 2.71);
  add(suspension, roundedBox(2.15, 0.08, 0.15, 0.035), coralRail, 0, 1.69, 2.71);
  for (const s of [-1, 1]) {
    add(suspension, roundedBox(0.2, 0.16, 0.06, 0.03), tailMat, s * 0.84, 1.36, 2.785, { cast: false });
  }
  const rearPlate = signPlane('AMIRA', 0.56, 0.16, { width: 256, height: 72, bg: '#fff8e8', fg: '#1f7a72', border: '#2a3045', borderWidth: 8, radius: 12, fit: 0.84 });
  rearPlate.position.set(0, 1.4, 2.785);
  suspension.add(rearPlate);
  // rear bumper
  add(suspension, roundedBox(2.1, 0.16, 0.2, 0.07), dark, 0, 0.8, 2.62);

  // subtle warm headlight sprites
  for (const s of [-1, 1]) {
    const g = glowSprite('rgba(255,238,170,0.9)', 1.4, 0.55);
    g.position.set(s * 0.74, 1.18, -2.58);
    suspension.add(g);
  }

  // ---------- wheels ----------
  const spinners = [];
  const fronts = [];
  const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.36, 22);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.385, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.395, 12);
  capGeo.rotateZ(Math.PI / 2);
  function makeWheel(x, z, isFront) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.52, z);
    const spinner = new THREE.Group();
    pivot.add(spinner);
    add(spinner, wheelGeo, tire, 0, 0, 0);
    add(spinner, hubGeo, hub, 0, 0, 0);
    add(spinner, capGeo, dark, 0, 0, 0);
    // yellow lug dots
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      add(spinner, sphereGeo(0.04, 8, 6), dark, x > 0 ? 0.2 : -0.2, Math.cos(a) * 0.37, Math.sin(a) * 0.37, { sx: 0.35, cast: false });
    }
    group.add(pivot);
    spinners.push(spinner);
    if (isFront) fronts.push(pivot);
    return pivot;
  }
  makeWheel(-1.08, -1.58, true);
  makeWheel(1.08, -1.58, true);
  makeWheel(-1.08, 1.58, false);
  makeWheel(1.08, 1.58, false);

  const cargoAnchor = new THREE.Object3D();
  cargoAnchor.position.set(0, 1.53, 1.42);
  suspension.add(cargoAnchor);

  group.visible = false;

  let suspensionBob = 0;
  function update(dt, t, info = {}) {
    const speed = info.speed || 0;
    const accel = info.accel || 0;
    const steer = info.steer || 0;
    const moving = clamp(Math.abs(speed) / 6, 0, 1);
    for (const sp of spinners) sp.rotation.x -= (speed * dt) / 0.52;
    for (const f of fronts) {
      f.rotation.y = damp(f.rotation.y, steer * 0.42, 12, dt);
    }
    const targetPitch = clamp(accel * 0.004, -0.045, 0.045);
    suspension.rotation.x = damp(suspension.rotation.x, targetPitch, 7, dt);
    // gentle engine idle / off-road jiggle
    const jiggle = (info.offroad ? 1 : 0) * Math.sin(t * 26) * 0.018 * moving;
    const targetBob = Math.sin(t * 15) * 0.012 * moving + jiggle;
    suspensionBob = damp(suspensionBob, targetBob, 12, dt);
    suspension.position.y = suspensionBob;
  }

  return { group, suspension, cargoAnchor, update, spinners, fronts };
}

/* ============================================================
   TRAFFIC CAR — chunky rounded little car, drives facing -Z
   ============================================================ */
export function createTrafficCar(color = 0x58b7ff) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.08 });
  paint.userData.disposable = true;
  const cream = mat(0xfff5e2, { roughness: 0.55 });
  const dark = mat(0x2a3045, { roughness: 0.72 });
  const glass = mat(0x1a3b55, { roughness: 0.12, metalness: 0.4 });
  const tire = mat(0x232733, { roughness: 0.92 });
  const hubcap = mat(0xfff0d4, { roughness: 0.4, metalness: 0.2 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff4b8, emissive: 0xffe27a, emissiveIntensity: 0.9, roughness: 0.35 });
  lightMat.userData.disposable = true;
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff5353, emissive: 0xff3030, emissiveIntensity: 0.7, roughness: 0.45 });
  tailMat.userData.disposable = true;

  // lower body
  add(group, roundedBox(1.62, 0.62, 3.05, 0.26), paint, 0, 0.66, 0);
  // cabin
  add(group, roundedBox(1.42, 0.56, 1.56, 0.22), paint, 0, 1.16, 0.08);
  add(group, roundedBox(1.25, 0.12, 1.3, 0.09), cream, 0, 1.48, 0.08);
  // windows
  add(group, roundedBox(1.16, 0.34, 0.07, 0.06), glass, 0, 1.2, -0.705, { cast: false });
  add(group, roundedBox(1.16, 0.34, 0.07, 0.06), glass, 0, 1.2, 0.865, { cast: false });
  for (const s of [-1, 1]) {
    add(group, roundedBox(0.07, 0.34, 0.96, 0.06), glass, s * 0.712, 1.2, 0.08, { cast: false });
  }
  // bumpers
  add(group, roundedBox(1.68, 0.18, 0.22, 0.08), cream, 0, 0.54, -1.48);
  add(group, roundedBox(1.68, 0.18, 0.22, 0.08), cream, 0, 0.54, 1.48);
  // lights
  for (const s of [-1, 1]) {
    add(group, sphereGeo(0.13, 10, 8), lightMat, s * 0.54, 0.74, -1.5, { sz: 0.55, cast: false });
    add(group, roundedBox(0.22, 0.13, 0.06, 0.03), tailMat, s * 0.54, 0.74, 1.52, { cast: false });
  }
  // wheels
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.255, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const spinners = [];
  for (const [x, z] of [[-0.79, -0.98], [0.79, -0.98], [-0.79, 1.0], [0.79, 1.0]]) {
    const sp = new THREE.Group();
    sp.position.set(x, 0.34, z);
    add(sp, wheelGeo, tire, 0, 0, 0);
    add(sp, hubGeo, hubcap, 0, 0, 0);
    group.add(sp);
    spinners.push(sp);
  }
  // tiny roof luggage for charm
  add(group, roundedBox(0.6, 0.16, 0.44, 0.06), mat(0xffd75e, { roughness: 0.6 }), 0, 1.61, 0.08);

  function update(dt, speed = 4) {
    for (const sp of spinners) sp.rotation.x -= (speed * dt) / 0.34;
  }

  return {
    group,
    update,
    spinners,
    setColor(hex) { paint.color.setHex(hex); },
  };
}

/* ============================================================
   ROAD BARRIER — orange/white striped roadworks board
   ============================================================ */
export function createBarrier() {
  const group = new THREE.Group();
  const orange = mat(0xff7a2f, { roughness: 0.6 });
  const white = mat(0xfff5e6, { roughness: 0.62 });
  const dark = mat(0x33394d, { roughness: 0.7 });
  const width = 2.0;
  const seg = width / 6;
  for (let i = 0; i < 6; i++) {
    add(group, roundedBox(seg, 0.5, 0.11, 0.035), i % 2 === 0 ? orange : white, -width / 2 + seg * (i + 0.5), 0.92, 0);
  }
  // legs
  for (const s of [-1, 1]) {
    add(group, roundedBox(0.12, 1.0, 0.12, 0.04), dark, s * 0.72, 0.5, -0.16, { rx: 0.2 });
    add(group, roundedBox(0.12, 1.0, 0.12, 0.04), dark, s * 0.72, 0.5, 0.16, { rx: -0.2 });
    add(group, roundedBox(0.14, 0.1, 0.64, 0.04), dark, s * 0.72, 0.05, 0);
  }
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffc247, emissive: 0xff9d2e, emissiveIntensity: 1.0, roughness: 0.35 });
  lampMat.userData.disposable = true;
  add(group, sphereGeo(0.11, 12, 10), lampMat, 0, 1.28, 0, { cast: false });
  add(group, cylGeo(0.08, 0.1, 0.1, 10), dark, 0, 1.2, 0);
  function update(t) {
    lampMat.emissiveIntensity = 0.7 + Math.sin(t * 5.5) * 0.6;
  }
  return { group, update, lampMat };
}
