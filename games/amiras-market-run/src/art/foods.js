// Procedural 3D groceries. Every food group's origin is at its base centre
// so it can sit cleanly on a counter, in a box, or above Amira's hands.

import * as THREE from 'three';
import { mat, add, roundedBox, sphereGeo, cylGeo, coneGeo, boxGeo } from './kit.js';

function makeApple() {
  const g = new THREE.Group();
  add(g, sphereGeo(0.21, 20, 16), mat(0xef4354, { roughness: 0.32 }), 0, 0.2, 0, { sy: 0.92 });
  add(g, cylGeo(0.018, 0.024, 0.11, 8), mat(0x6b4326), 0.015, 0.42, 0, { rz: 0.18 });
  add(g, sphereGeo(0.1, 12, 8), mat(0x5eb85a, { roughness: 0.6 }), 0.115, 0.465, 0, { sx: 1.5, sy: 0.28, sz: 0.8, rz: 0.5 });
  add(g, sphereGeo(0.22, 16, 10), mat(0xffffff, { roughness: 0.2, transparent: true, opacity: 0.12 }), -0.035, 0.25, 0.02, { sx: 0.8, sy: 0.7, sz: 0.8 });
  g.scale.setScalar(1.06);
  return g;
}

function makeBanana() {
  const g = new THREE.Group();
  const curves = [
    { off: [0, 0, 0], color: 0xffd23f },
    { off: [-0.03, 0.02, 0.11], color: 0xffe066 },
    { off: [0.035, -0.01, -0.1], color: 0xf5c22c },
  ];
  for (const { off, color } of curves) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.24 + off[0], 0.15 + off[1], off[2]),
      new THREE.Vector3(0.02 + off[0], 0.46 + off[1], 0.06 + off[2]),
      new THREE.Vector3(0.26 + off[0], 0.22 + off[1], off[2]),
    );
    const geo = new THREE.TubeGeometry(curve, 16, 0.068, 8, false);
    add(g, geo, mat(color, { roughness: 0.55 }), 0, 0, 0);
    add(g, sphereGeo(0.04, 8, 6), mat(0x7a5a2a), -0.24 + off[0], 0.13 + off[1], off[2], { sx: 0.8, sy: 0.8, sz: 0.8 });
    add(g, sphereGeo(0.04, 8, 6), mat(0x7a5a2a), 0.26 + off[0], 0.2 + off[1], off[2], { sx: 0.8, sy: 0.8, sz: 0.8 });
  }
  g.position.y = -0.035;
  g.rotation.y = -0.22;
  g.scale.setScalar(1.04);
  return g;
}

function makeOrange() {
  const g = new THREE.Group();
  add(g, sphereGeo(0.225, 20, 16), mat(0xff9f1c, { roughness: 0.58 }), 0, 0.21, 0, { sy: 0.94 });
  add(g, cylGeo(0.016, 0.022, 0.07, 8), mat(0x6b4326), 0.01, 0.43, 0, { rz: -0.1 });
  add(g, sphereGeo(0.095, 12, 8), mat(0x4ea84b, { roughness: 0.6 }), -0.1, 0.455, 0, { sx: 1.5, sy: 0.26, sz: 0.8, rz: -0.45 });
  // tiny belly button
  add(g, sphereGeo(0.028, 8, 6), mat(0xd97f0c), 0, 0.405, 0.02, { sy: 0.5 });
  g.scale.setScalar(1.02);
  return g;
}

function makeTomato() {
  const g = new THREE.Group();
  add(g, sphereGeo(0.22, 20, 16), mat(0xf04a3a, { roughness: 0.32 }), 0, 0.175, 0, { sy: 0.82 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(g, coneGeo(0.055, 0.2, 5), mat(0x4da64a, { roughness: 0.6 }), Math.sin(a) * 0.085, 0.365, Math.cos(a) * 0.085, {
      rx: Math.cos(a) * 1.15,
      rz: -Math.sin(a) * 1.15,
      sx: 0.65,
      sy: 1,
      sz: 0.65,
    });
  }
  add(g, cylGeo(0.02, 0.028, 0.11, 8), mat(0x3f8c3e), 0, 0.42, 0);
  g.scale.setScalar(1.06);
  return g;
}

function makeCarrot() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  add(body, coneGeo(0.135, 0.52, 14), mat(0xff8a2a, { roughness: 0.55 }), 0, 0.27, 0, { rz: Math.PI });
  // little ridge rings
  for (const [y, r] of [[0.16, 0.085], [0.28, 0.12], [0.39, 0.108]]) {
    const ring = add(body, new THREE.TorusGeometry(r, 0.012, 6, 14), mat(0xe4731d), 0, y, 0, { rx: Math.PI / 2 });
    ring.castShadow = false;
  }
  // leafy top
  const leafMat = mat(0x53a84b, { roughness: 0.65 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(body, coneGeo(0.045, 0.25, 6), leafMat, Math.sin(a) * 0.07, 0.61, Math.cos(a) * 0.07, {
      rx: Math.cos(a) * 0.5,
      rz: -Math.sin(a) * 0.5,
      sx: 0.7,
    });
  }
  add(body, coneGeo(0.05, 0.27, 6), mat(0x66bd5a), 0, 0.65, 0, { sx: 0.7 });
  body.rotation.z = -0.14;
  g.add(body);
  g.scale.setScalar(1.02);
  return g;
}

function makeBread() {
  const g = new THREE.Group();
  add(g, roundedBox(0.6, 0.31, 0.36, 0.15), mat(0xd68a3f, { roughness: 0.82 }), 0, 0.155, 0);
  add(g, roundedBox(0.52, 0.12, 0.3, 0.08), mat(0xe0a052, { roughness: 0.8 }), 0, 0.28, 0);
  const scoreMat = mat(0xf6d58a, { roughness: 0.8 });
  for (const x of [-0.15, 0, 0.15]) {
    add(g, roundedBox(0.028, 0.03, 0.22, 0.012), scoreMat, x, 0.335, 0, { ry: 0.55 });
  }
  g.scale.setScalar(1.02);
  return g;
}

function makeMilk() {
  const g = new THREE.Group();
  const white = mat(0xf8fbff, { roughness: 0.65 });
  const blue = mat(0x3d8bfd, { roughness: 0.6 });
  add(g, roundedBox(0.3, 0.43, 0.3, 0.065), white, 0, 0.235, 0);
  // gable roof (triangular prism)
  const shape = new THREE.Shape();
  shape.moveTo(-0.15, 0);
  shape.lineTo(0.15, 0);
  shape.lineTo(0.02, 0.14);
  shape.lineTo(-0.02, 0.14);
  shape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
  roofGeo.translate(0, 0, -0.13);
  add(g, roofGeo, white, 0, 0.45, 0);
  add(g, roundedBox(0.315, 0.14, 0.315, 0.04), blue, 0, 0.245, 0);
  // white milk-drop badge on the blue band
  add(g, sphereGeo(0.055, 12, 8), mat(0xffffff, { roughness: 0.4 }), 0, 0.245, 0.16, { sy: 1.15, sz: 0.25 });
  add(g, roundedBox(0.05, 0.1, 0.02, 0.01), white, 0, 0.555, 0);
  g.scale.setScalar(0.95);
  return g;
}

function makeCheese() {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.56, 0);
  shape.lineTo(0, 0.4);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 2 });
  geo.translate(-0.28, 0.01, -0.18);
  add(g, geo, mat(0xffcc4d, { roughness: 0.5 }), 0, 0, 0);
  const holeMat = mat(0xe3a12b, { roughness: 0.6 });
  const holes = [
    [-0.13, 0.13, 0.19, 0.06],
    [0.04, 0.1, 0.19, 0.04],
    [-0.07, 0.25, 0.19, 0.032],
    [0.06, 0.305, -0.19, 0.045],
    [-0.16, 0.08, -0.19, 0.038],
  ];
  for (const [x, y, z, r] of holes) {
    add(g, sphereGeo(r, 12, 8), holeMat, x, y, z, { sz: 0.28 });
  }
  g.rotation.y = -0.12;
  g.scale.setScalar(1.0);
  return g;
}

const BUILDERS = {
  apple: makeApple,
  banana: makeBanana,
  orange: makeOrange,
  tomato: makeTomato,
  carrot: makeCarrot,
  bread: makeBread,
  milk: makeMilk,
  cheese: makeCheese,
};

export function createFoodMesh(id) {
  const build = BUILDERS[id] || BUILDERS.apple;
  const g = build();
  g.userData.foodId = id;
  return g;
}
