// The packing depot: sunlit concrete yard, packing table, three food stands,
// the holographic truck bay, fences, string lights and a market warehouse
// backdrop.

import * as THREE from 'three';
import { DEPOT } from '../config.js';
import {
  mat, add, roundedBox, boxGeo, cylGeo, sphereGeo, coneGeo, signPlane, signTexture,
  canvasTexture, glowSprite, seeded, clamp, lerp, markDynamic, bakeStatic,
} from './kit.js';
import { createFoodMesh } from './foods.js';
import { createBox } from './actors.js';

// ---------- tiny local helpers ----------
function invisibleHit(radius, interact, y = 0) {
  const m = new THREE.Mesh(
    sphereGeo(radius, 10, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
  );
  m.position.y = y;
  m.userData.interact = interact;
  m.userData.enabled = true;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

function makeCrate(w = 0.7, h = 0.6, d = 0.7, color = 0xd59a55) {
  const g = new THREE.Group();
  const wood = mat(color, { roughness: 0.86 });
  const trim = mat(0xb5793e, { roughness: 0.86 });
  add(g, roundedBox(w, h, d, 0.06), wood, 0, h / 2, 0);
  for (const s of [-1, 1]) {
    add(g, roundedBox(w + 0.04, 0.1, 0.08, 0.03), trim, 0, h - 0.09, s * (d / 2 - 0.02));
    add(g, roundedBox(w + 0.04, 0.1, 0.08, 0.03), trim, 0, 0.09, s * (d / 2 - 0.02));
  }
  add(g, roundedBox(0.09, h - 0.06, 0.06, 0.025), trim, -w / 2 + 0.07, h / 2, d / 2 + 0.01, { rz: 0.62 });
  return g;
}

function makeBarrel(color = 0x3b8ea5) {
  const g = new THREE.Group();
  const body = mat(color, { roughness: 0.6, metalness: 0.15 });
  const band = mat(0x2b3a4d, { roughness: 0.5, metalness: 0.3 });
  add(g, cylGeo(0.32, 0.35, 0.82, 16), body, 0, 0.42, 0);
  add(g, new THREE.TorusGeometry(0.345, 0.035, 8, 18), band, 0, 0.25, 0, { rx: Math.PI / 2 });
  add(g, new THREE.TorusGeometry(0.325, 0.035, 8, 18), band, 0, 0.63, 0, { rx: Math.PI / 2 });
  add(g, cylGeo(0.29, 0.29, 0.06, 16), band, 0, 0.85, 0);
  return g;
}

function makePlanter(flowerColors = [0xff6b7a, 0xffd75e, 0xff9f43], scale = 1) {
  const g = new THREE.Group();
  const pot = mat(0xd9825a, { roughness: 0.85 });
  add(g, cylGeo(0.24, 0.17, 0.36, 14), pot, 0, 0.18, 0);
  add(g, new THREE.TorusGeometry(0.235, 0.035, 8, 16), pot, 0, 0.35, 0, { rx: Math.PI / 2 });
  const leaf = mat(0x4fa65b, { roughness: 0.8 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(g, sphereGeo(0.16, 10, 8), leaf, Math.cos(a) * 0.1, 0.47 + (i % 2) * 0.06, Math.sin(a) * 0.1, { sy: 0.8 });
  }
  flowerColors.forEach((c, i) => {
    const a = (i / flowerColors.length) * Math.PI * 2 + 0.4;
    const fm = mat(c, { roughness: 0.55 });
    add(g, sphereGeo(0.075, 10, 8), fm, Math.cos(a) * 0.19, 0.62 + (i % 2) * 0.05, Math.sin(a) * 0.19, { sy: 0.7 });
    add(g, sphereGeo(0.032, 8, 6), mat(0xfff3b0, { roughness: 0.5 }), Math.cos(a) * 0.19, 0.655 + (i % 2) * 0.05, Math.sin(a) * 0.19);
  });
  g.scale.setScalar(scale);
  return g;
}

const FLAG_GEO_CACHE = new Map();
function flagGeometry() {
  if (FLAG_GEO_CACHE.has('f')) return FLAG_GEO_CACHE.get('f');
  const shape = new THREE.Shape();
  shape.moveTo(-0.16, 0);
  shape.lineTo(0.16, 0);
  shape.lineTo(0, -0.34);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false });
  geo.translate(0, 0, -0.0125);
  FLAG_GEO_CACHE.set('f', geo);
  return geo;
}

function makeBunting(a, b, count, colors) {
  const g = new THREE.Group();
  const pos = new THREE.Vector3();
  const flag = flagGeometry();
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    pos.lerpVectors(a, b, t);
    pos.y -= Math.sin(t * Math.PI) * 0.15;
    add(g, flag, mat(colors[i % colors.length], { roughness: 0.75, side: THREE.DoubleSide }), pos.x, pos.y, pos.z, { cast: false });
  }
  return g;
}

// ---------- concrete canvas texture ----------
function makeConcreteTexture() {
  const rng = seeded(77);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#e9dfcc';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const r = 0.5 + rng() * 1.7;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(135,112,84,0.12)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(170,148,116,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();
    // a couple of charming cracks
    ctx.strokeStyle = 'rgba(150,128,98,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(30, 210); ctx.lineTo(58, 190); ctx.lineTo(72, 200); ctx.lineTo(95, 176);
    ctx.moveTo(190, 40); ctx.lineTo(208, 58); ctx.lineTo(200, 82);
    ctx.stroke();
  }, { repeat: [5, 4] });
}

function makeBayDecalTexture() {
  return canvasTexture(512, 1024, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ffd75e';
    ctx.lineWidth = 20;
    ctx.setLineDash([70, 38]);
    ctx.strokeRect(30, 30, w - 60, h - 60);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 215, 94, 0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 118px "Trebuchet MS", "DejaVu Sans", sans-serif';
    ctx.fillText('TRUCK', w / 2, 160);
    ctx.fillText('BAY', w / 2, 282);
    // forward arrow chevrons at the exit end of the bay
    ctx.lineWidth = 34;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const y of [700, 800]) {
      ctx.beginPath();
      ctx.moveTo(w / 2 - 95, y + 52);
      ctx.lineTo(w / 2, y - 20);
      ctx.lineTo(w / 2 + 95, y + 52);
      ctx.stroke();
    }
    ctx.font = '800 54px "Trebuchet MS", "DejaVu Sans", sans-serif';
    ctx.fillText('LOAD HERE', w / 2, 925);
  });
}

export function createDepot() {
  const group = new THREE.Group();

  /* ============================================================
     GROUND
     ============================================================ */
  const concreteMat = new THREE.MeshStandardMaterial({ map: makeConcreteTexture(), roughness: 0.94 });
  concreteMat.userData.disposable = true;
  add(group, roundedBox(24.8, 0.08, 20.2, 0.18), concreteMat, 0.6, -0.012, 1.05, { cast: false });
  // warm painted border around the yard pad
  const edgeMat = mat(0xd7c3a2, { roughness: 0.9 });
  add(group, roundedBox(2.2, 0.022, 20.0, 0.01), edgeMat, -11.45, 0.032, 1.05, { cast: false });
  add(group, roundedBox(2.0, 0.022, 20.0, 0.01), edgeMat, 12.35, 0.032, 1.05, { cast: false });

  /* ============================================================
     FENCES
     ============================================================ */
  const picketMat = mat(0xfff4e0, { roughness: 0.82 });
  const fenceRailMat = mat(0xf1e3cb, { roughness: 0.85 });
  const fencePostMat = mat(0xfff8ec, { roughness: 0.8 });

  function makeFence(length) {
    const f = new THREE.Group();
    const picket = roundedBox(0.13, 0.78, 0.065, 0.035);
    const count = Math.max(2, Math.round(length / 0.42));
    const step = length / count;
    for (let i = 0; i < count; i++) {
      add(f, picket, picketMat, step * (i + 0.5), 0.47, 0, { cast: false });
    }
    add(f, roundedBox(length, 0.09, 0.075, 0.035), fenceRailMat, length / 2, 0.34, -0.035, { cast: false });
    add(f, roundedBox(length, 0.09, 0.075, 0.035), fenceRailMat, length / 2, 0.64, -0.035, { cast: false });
    const posts = Math.max(2, Math.round(length / 2.6));
    for (let i = 0; i <= posts; i++) {
      const x = (length * i) / posts;
      add(f, roundedBox(0.2, 1.04, 0.2, 0.055), fencePostMat, x, 0.53, -0.045);
      add(f, sphereGeo(0.125, 10, 8), fencePostMat, x, 1.1, -0.045, { sy: 0.7 });
    }
    return f;
  }

  function placeFence(x0, z0, x1, z1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const f = makeFence(len);
    f.position.set(x0, 0.03, z0);
    f.rotation.y = Math.atan2(-dz, dx);
    group.add(f);
  }

  placeFence(-11.9, -8.6, 2.65, -8.6);       // back-left (up to the gate)
  placeFence(12.15, -8.6, 12.9, -8.6);       // tiny back-right stub
  placeFence(-11.9, 10.55, -11.9, -8.6);     // left
  placeFence(12.9, 10.55, 12.9, -8.6);       // right
  placeFence(-11.9, 10.55, -2.25, 10.55);    // front-left
  placeFence(3.45, 10.55, 12.9, 10.55);      // front-right

  /* ============================================================
     GATE ARCH — "TO TOWN"
     ============================================================ */
  const archWood = mat(0xb87343, { roughness: 0.8 });
  const archWoodDark = mat(0x96592f, { roughness: 0.82 });
  for (const x of [2.62, 12.18]) {
    add(group, roundedBox(0.42, 0.5, 0.42, 0.08), mat(0xcdbb9f, { roughness: 0.9 }), x, 0.28, -8.6);
    add(group, roundedBox(0.32, 4.35, 0.32, 0.09), archWood, x, 2.6, -8.6);
    add(group, sphereGeo(0.24, 12, 10), archWoodDark, x, 4.86, -8.6, { sy: 0.8 });
  }
  add(group, roundedBox(10.15, 0.5, 0.42, 0.12), archWood, 7.4, 4.55, -8.6);
  add(group, roundedBox(3.9, 1.0, 0.14, 0.15), mat(0x1f7a72, { roughness: 0.75 }), 7.4, 4.55, -8.36);
  const gateSign = signPlane('TO TOWN  →', 3.5, 0.7, {
    width: 640, height: 140, bg: 'transparent', fg: '#fff6e4', radius: 0, fit: 0.9,
  });
  gateSign.position.set(7.4, 4.54, -8.275);
  group.add(gateSign);
  const flagColors = [0xef5a5a, 0xffd75e, 0x2fb7a6, 0xfff1d6, 0x58a6ff];
  const gateBunting = makeBunting(new THREE.Vector3(3.2, 4.28, -8.28), new THREE.Vector3(5.3, 4.28, -8.28), 6, flagColors);
  group.add(gateBunting);
  const gateBunting2 = makeBunting(new THREE.Vector3(9.5, 4.28, -8.28), new THREE.Vector3(11.6, 4.28, -8.28), 6, flagColors);
  group.add(gateBunting2);

  /* ============================================================
     MARKET DEPOT WAREHOUSE (backdrop, left)
     ============================================================ */
  {
    const wh = new THREE.Group();
    wh.position.set(-17.0, 0.02, -1.3);
    group.add(wh);
    const wall = mat(0xde6f52, { roughness: 0.86 });
    const cream = mat(0xfff0d6, { roughness: 0.82 });
    const roof = mat(0x2f6774, { roughness: 0.8 });
    add(wh, roundedBox(8.6, 0.7, 11.3, 0.16), mat(0xd8c7ac, { roughness: 0.9 }), 0, 0.35, 0);
    add(wh, roundedBox(8.4, 5.1, 11.1, 0.25), wall, 0, 2.8, 0);
    // gabled roof
    add(wh, roundedBox(5.5, 0.34, 11.9, 0.16), roof, -2.15, 6.3, 0, { rz: 0.52 });
    add(wh, roundedBox(5.5, 0.34, 11.9, 0.16), roof, 2.15, 6.3, 0, { rz: -0.52 });
    add(wh, roundedBox(0.5, 0.34, 11.95, 0.12), roof, 0, 7.55, 0);
    // stone corner trims on the yard-facing side (+X)
    for (const z of [-5.35, 5.35]) {
      add(wh, roundedBox(0.35, 5.3, 0.4, 0.1), cream, 4.17, 2.8, z);
    }
    // sign
    add(wh, roundedBox(0.16, 1.35, 7.6, 0.1), mat(0x1f7a72, { roughness: 0.8 }), 4.26, 4.6, 0.2);
    const whSign = signPlane('MARKET DEPOT', 7.2, 1.15, {
      width: 768, height: 140, bg: 'transparent', fg: '#fff6e4', radius: 0, fit: 0.9,
    });
    whSign.position.set(4.35, 4.6, 0.2);
    whSign.rotation.y = Math.PI / 2;
    wh.add(whSign);
    // big sliding door
    add(wh, roundedBox(0.14, 3.8, 3.3, 0.12), cream, 4.2, 2.3, 1.5);
    for (const s of [-1, 1]) {
      add(wh, roundedBox(0.08, 4.3, 0.18, 0.06), archWood, 4.3, 2.3, 1.5, { rx: s * 0.72 });
    }
    add(wh, roundedBox(0.12, 0.2, 3.5, 0.06), archWood, 4.3, 4.18, 1.5);
    // windows
    for (const z of [-3.7, -1.7]) {
      add(wh, roundedBox(0.12, 1.45, 1.45, 0.14), cream, 4.2, 2.7, z);
      add(wh, roundedBox(0.1, 1.12, 1.12, 0.1), mat(0x1c3d54, { roughness: 0.2, metalness: 0.3 }), 4.24, 2.7, z);
      add(wh, roundedBox(0.14, 0.06, 1.14, 0.02), cream, 4.26, 2.7, z, { cast: false });
      add(wh, roundedBox(0.14, 1.14, 0.06, 0.02), cream, 4.26, 2.7, z, { cast: false });
    }
    // window flower box
    add(wh, roundedBox(0.36, 0.28, 1.35, 0.07), mat(0xd9825a), 4.36, 1.85, -2.7);
    for (let i = 0; i < 5; i++) {
      add(wh, sphereGeo(0.12, 8, 6), mat(0x56a85a), 4.38, 2.06, -3.2 + i * 0.25);
      add(wh, sphereGeo(0.065, 8, 6), mat(flagColors[(i + 1) % flagColors.length]), 4.42, 2.17, -3.16 + i * 0.25);
    }
  }

  /* ============================================================
     ENTRY PLANTERS & CORNER DECOR
     ============================================================ */
  {
    const p1 = makePlanter([0xff6b7a, 0xffd75e, 0xff9f43], 1.0);
    p1.position.set(-2.3, 0.03, 10.25);
    group.add(p1);
    const p2 = makePlanter([0x58a6ff, 0xffd75e, 0xff8fb1], 1.0);
    p2.position.set(3.45, 0.03, 10.25);
    group.add(p2);

    const c1 = makeCrate(0.8, 0.65, 0.75, 0xd59a55);
    c1.position.set(-11.52, 0.03, 9.72); c1.rotation.y = 0.2; group.add(c1);
    const c2 = makeCrate(0.62, 0.5, 0.6, 0xc58b49);
    c2.position.set(-11.6, 0.66, 9.75); c2.rotation.y = -0.15; group.add(c2);
    const b1 = makeBarrel(0x3b8ea5);
    b1.position.set(12.5, 0.03, 9.7); group.add(b1);
    const b2 = makeBarrel(0xf2a03d);
    b2.position.set(12.46, 0.03, 8.8); b2.scale.setScalar(0.9); group.add(b2);
    const c3 = makeCrate(0.75, 0.58, 0.7, 0xcf9555);
    c3.position.set(-12.55, 0.03, 4.9); c3.rotation.y = 0.3; group.add(c3);
    // hay bales outside the right fence
    for (const [x, z, ry] of [[13.55, -2.0, 0.1], [13.6, -3.1, -0.2], [13.55, -2.5, 0.15]]) {
      const hay = new THREE.Group();
      add(hay, roundedBox(0.9, 0.55, 1.15, 0.12), mat(0xe7c16a, { roughness: 0.95 }), 0, 0.3, 0);
      add(hay, roundedBox(0.94, 0.08, 1.18, 0.03), mat(0xc99f48), 0, 0.3, -0.25, { cast: false });
      add(hay, roundedBox(0.94, 0.08, 1.18, 0.03), mat(0xc99f48), 0, 0.3, 0.25, { cast: false });
      hay.position.set(x, 0.02, z);
      hay.rotation.y = ry;
      if (x === 13.55 && z === -2.5) hay.position.y = 0.58;
      group.add(hay);
    }
  }

  /* ============================================================
     STRING LIGHTS
     ============================================================ */
  {
    const postMat = mat(0x8f5a35, { roughness: 0.85 });
    const posts = [
      [-11.35, -8.25, 4.25],
      [-4.1, -8.25, 4.25],
      [2.3, -8.25, 4.25],
      [12.45, 9.9, 4.25],
    ];
    for (const [x, z, h] of posts) {
      add(group, cylGeo(0.07, 0.085, h, 10), postMat, x, h / 2 + 0.03, z);
      add(group, sphereGeo(0.13, 10, 8), postMat, x, h + 0.07, z);
    }
    const bulbMats = [mat(0xffd75e, { emissive: 0xffc93c, emissiveIntensity: 0.9, roughness: 0.35 }),
      mat(0xff7b7b, { emissive: 0xff5959, emissiveIntensity: 0.85, roughness: 0.35 }),
      mat(0x62d6c9, { emissive: 0x3ec4b6, emissiveIntensity: 0.85, roughness: 0.35 }),
      mat(0xfff1d0, { emissive: 0xffe0a0, emissiveIntensity: 0.8, roughness: 0.35 })];
    const wireMat = new THREE.LineBasicMaterial({ color: 0x5b4636 });
    function stringLights(a, b, count, sag) {
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        pts.push(new THREE.Vector3(
          lerp(a[0], b[0], t),
          lerp(a[1], b[1], t) - Math.sin(t * Math.PI) * sag,
          lerp(a[2], b[2], t),
        ));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat);
      group.add(line);
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const x = lerp(a[0], b[0], t);
        const y = lerp(a[1], b[1], t) - Math.sin(t * Math.PI) * sag - 0.11;
        const z = lerp(a[2], b[2], t);
        add(group, sphereGeo(0.085, 10, 8), bulbMats[i % bulbMats.length], x, y, z, { cast: false, sy: 1.15 });
        add(group, cylGeo(0.04, 0.05, 0.08, 8), wireMat, x, y + 0.11, z, { cast: false });
      }
    }
    stringLights([-11.35, 4.22, -8.25], [-4.1, 4.22, -8.25], 8, 0.32);
    stringLights([-4.1, 4.22, -8.25], [2.3, 4.22, -8.25], 7, 0.3);
    stringLights([-11.35, 4.22, -8.25], [12.45, 4.22, 9.9], 20, 1.0);
  }

  /* ============================================================
     PACKING TABLE
     ============================================================ */
  const table = DEPOT.table;
  {
    const wood = mat(0xc48a52, { roughness: 0.86 });
    const woodLight = mat(0xdda868, { roughness: 0.84 });
    const woodDark = mat(0xa56d3d, { roughness: 0.88 });
    add(group, roundedBox(table.w, 0.16, table.d, 0.08), woodLight, table.x, table.h - 0.08, table.z);
    add(group, roundedBox(table.w - 0.25, 0.58, table.d - 0.3, 0.1), wood, table.x, 0.4, table.z);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(group, roundedBox(0.26, table.h - 0.1, 0.26, 0.06), woodDark, table.x + sx * (table.w / 2 - 0.3), (table.h - 0.1) / 2, table.z + sz * (table.d / 2 - 0.28));
      }
    }
    // front panel slats
    for (let i = 0; i < 7; i++) {
      add(group, roundedBox(0.36, 0.46, 0.06, 0.035), woodLight, table.x - 1.65 + i * 0.55, 0.4, table.z + table.d / 2 - 0.12, { cast: false });
    }
    // side braces
    for (const s of [-1, 1]) {
      add(group, roundedBox(0.12, 0.16, table.d - 0.55, 0.05), woodDark, table.x + s * (table.w / 2 - 0.22), 0.2, table.z);
    }
    // decorative tape roll + tiny note on the far-left corner of the table
    const tapeRoll = new THREE.Group();
    add(tapeRoll, new THREE.TorusGeometry(0.15, 0.07, 10, 18), mat(0xe7cf9c, { roughness: 0.5 }), 0, 0, 0, { rx: Math.PI / 2 });
    tapeRoll.position.set(table.x - 1.95, table.h + 0.08, table.z - 0.72);
    group.add(tapeRoll);
    const note = add(group, roundedBox(0.42, 0.04, 0.3, 0.025), mat(0xfff6e0, { roughness: 0.8 }), table.x + 1.9, table.h + 0.025, table.z - 0.72, { ry: 0.26 });
    note.castShadow = false;
  }

  /* ============================================================
     THREE FOOD STANDS
     ============================================================ */
  const stations = DEPOT.stations;
  const foodAnchors = stations.map((s) => new THREE.Vector3(s.x, DEPOT.stationFoodY, s.z + s.eyeZ));

  // ----- stand 0: FRESH produce stand (green awning) -----
  {
    const s = stations[0];
    const g = new THREE.Group();
    g.position.set(s.x, 0.03, s.z);
    group.add(g);

    const wood = mat(0xc98b52, { roughness: 0.86 });
    const woodLight = mat(0xe0ad6a, { roughness: 0.84 });
    const woodDark = mat(0xa56d3d, { roughness: 0.88 });
    const cream = mat(0xfff1d6, { roughness: 0.8 });
    const green = mat(0x3fae8b, { roughness: 0.72 });
    const greenDeep = mat(0x2a8c70, { roughness: 0.75 });

    add(g, roundedBox(2.38, 0.82, 1.36, 0.13), wood, 0, 0.43, 0);
    add(g, roundedBox(2.6, 0.12, 1.6, 0.08), cream, 0, 0.86, 0);
    for (let i = 0; i < 6; i++) {
      add(g, roundedBox(0.33, 0.58, 0.06, 0.035), woodLight, -1.0 + i * 0.4, 0.43, 0.69, { cast: false });
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(g, cylGeo(0.045, 0.055, 1.95, 10), woodLight, sx * 1.12, 1.89, sz * 0.6);
      }
    }
    const canopy = new THREE.Group();
    canopy.position.set(0, 2.72, 0.04);
    canopy.rotation.x = 0.17;
    g.add(canopy);
    for (let i = 0; i < 6; i++) {
      add(canopy, roundedBox(0.47, 0.075, 2.05, 0.04), i % 2 ? cream : green, -1.175 + i * 0.47, 0, 0);
    }
    for (let i = 0; i < 6; i++) {
      add(canopy, roundedBox(0.47, 0.25, 0.055, 0.055), i % 2 ? green : cream, -1.175 + i * 0.47, -0.11, 1.06, { cast: false });
    }
    // sign
    add(g, roundedBox(2.05, 0.56, 0.14, 0.12), greenDeep, 0, 3.2, 0.52);
    const sign = signPlane('FRESH', 1.7, 0.5, {
      width: 384, height: 120, bg: 'transparent', fg: '#fff8e8', radius: 0, fit: 0.9,
    });
    sign.position.set(0, 3.2, 0.6);
    g.add(sign);
    // crates of produce on the ground beside the stand (decor)
    const c = makeCrate(0.58, 0.42, 0.52, 0xd59a55);
    c.position.set(-1.62, 0, 0.55);
    c.rotation.y = 0.25;
    g.add(c);
    for (const [x, z, col] of [[-1.73, 0.55, 0x6dbb5a], [-1.58, 0.46, 0xff9f1c], [-1.45, 0.62, 0xef4354]]) {
      add(g, sphereGeo(0.13, 12, 10), mat(col, { roughness: 0.5 }), x, 0.51, z);
    }
  }

  // ----- stand 1: YUMMY pantry shelf (warm wood + coral) -----
  {
    const s = stations[1];
    const g = new THREE.Group();
    g.position.set(s.x, 0.03, s.z);
    group.add(g);

    const wood = mat(0xc98b52, { roughness: 0.86 });
    const woodLight = mat(0xe0ad6a, { roughness: 0.84 });
    const woodDark = mat(0xa56d3d, { roughness: 0.88 });
    const cream = mat(0xfff3dc, { roughness: 0.8 });
    const coral = mat(0xe96459, { roughness: 0.72 });
    const coralDeep = mat(0xc94c43, { roughness: 0.75 });

    add(g, roundedBox(2.58, 0.82, 1.28, 0.13), wood, 0, 0.43, 0);
    add(g, roundedBox(2.78, 0.12, 1.44, 0.08), cream, 0, 0.86, 0);
    for (let i = 0; i < 6; i++) {
      add(g, roundedBox(0.35, 0.58, 0.06, 0.035), woodLight, -1.07 + i * 0.43, 0.43, 0.65, { cast: false });
    }
    // hutch
    add(g, roundedBox(2.54, 1.9, 0.16, 0.1), cream, 0, 1.93, -0.48);
    for (const sx of [-1, 1]) {
      add(g, roundedBox(0.13, 2.0, 0.22, 0.055), woodDark, sx * 1.28, 1.95, -0.44);
    }
    add(g, roundedBox(2.8, 0.18, 0.3, 0.08), wood, 0, 2.92, -0.44);
    // shelves with jars
    const jarColors = [0xef5a5a, 0xffa63d, 0xb07be8, 0x3fb7a6, 0xffd75e, 0xe96459];
    for (const [sy, row] of [[1.56, 0], [2.2, 1]]) {
      add(g, roundedBox(2.3, 0.085, 0.34, 0.04), woodLight, 0, sy, -0.24);
      for (let i = 0; i < 4; i++) {
        const jx = -0.84 + i * 0.56 + (row ? 0.1 : 0);
        const h = 0.23 + ((i + row) % 2) * 0.06;
        add(g, cylGeo(0.115, 0.115, h, 12), mat(jarColors[(i + row * 2) % jarColors.length], { roughness: 0.45 }), jx, sy + 0.045 + h / 2, -0.2);
        add(g, cylGeo(0.12, 0.12, 0.045, 12), cream, jx, sy + 0.045 + h + 0.02, -0.2, { cast: false });
        if ((i + row) % 2 === 0) {
          add(g, roundedBox(0.2, 0.22, 0.2, 0.04), mat(0xf2c14e, { roughness: 0.7 }), jx + 0.27, sy + 0.155, -0.21);
        }
      }
    }
    // small bunting under the top board
    const bunt = makeBunting(new THREE.Vector3(-1.05, 2.8, -0.3), new THREE.Vector3(1.05, 2.8, -0.3), 9, flagColors);
    g.add(bunt);
    // sign
    add(g, roundedBox(2.25, 0.58, 0.14, 0.12), coralDeep, 0, 3.27, -0.38);
    const sign = signPlane('YUMMY', 1.9, 0.5, {
      width: 384, height: 120, bg: 'transparent', fg: '#fff8e8', radius: 0, fit: 0.9,
    });
    sign.position.set(0, 3.27, -0.3);
    g.add(sign);
  }

  // ----- stand 2: TREATS cart (teal + yellow, on wheels) -----
  {
    const s = stations[2];
    const g = new THREE.Group();
    g.position.set(s.x, 0.03, s.z);
    group.add(g);

    const teal = mat(0x2fa8a0, { roughness: 0.72 });
    const tealDeep = mat(0x1f7f7a, { roughness: 0.75 });
    const cream = mat(0xfff1d6, { roughness: 0.8 });
    const yellow = mat(0xffd75e, { roughness: 0.65 });
    const pink = mat(0xf58ca5, { roughness: 0.7 });
    const dark = mat(0x2c3248, { roughness: 0.75 });

    add(g, roundedBox(2.16, 0.8, 1.3, 0.15), teal, 0, 0.46, 0);
    add(g, roundedBox(2.36, 0.12, 1.5, 0.08), cream, 0, 0.86, 0);
    // cart wheels
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wheel = add(g, cylGeo(0.21, 0.21, 0.14, 16), dark, sx * 0.76, 0.23, sz * 0.62, { rz: Math.PI / 2 });
        add(g, cylGeo(0.1, 0.1, 0.16, 12), yellow, sx * 0.76, 0.23, sz * 0.62, { rz: Math.PI / 2, cast: false });
        wheel.castShadow = true;
      }
    }
    // decorative front panel with scalloped dots
    add(g, roundedBox(1.56, 0.5, 0.06, 0.06), cream, 0, 0.48, 0.66, { cast: false });
    for (let i = 0; i < 5; i++) {
      add(g, sphereGeo(0.085, 10, 8), i % 2 ? yellow : pink, -0.56 + i * 0.28, 0.48, 0.7, { sz: 0.3, cast: false });
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(g, cylGeo(0.045, 0.055, 1.95, 10), cream, sx * 1.0, 1.89, sz * 0.58);
      }
    }
    const canopy = new THREE.Group();
    canopy.position.set(0, 2.72, 0.04);
    canopy.rotation.x = 0.17;
    g.add(canopy);
    for (let i = 0; i < 6; i++) {
      add(canopy, roundedBox(0.44, 0.075, 1.95, 0.04), i % 2 ? cream : teal, -1.1 + i * 0.44, 0, 0);
    }
    for (let i = 0; i < 6; i++) {
      add(canopy, roundedBox(0.44, 0.25, 0.055, 0.055), i % 2 ? yellow : cream, -1.1 + i * 0.44, -0.11, 1.0, { cast: false });
    }
    add(g, roundedBox(2.0, 0.58, 0.14, 0.12), yellow, 0, 3.2, 0.5);
    const sign = signPlane('TREATS', 1.75, 0.5, {
      width: 384, height: 120, bg: 'transparent', fg: '#1f6f6a', radius: 0, fit: 0.9,
    });
    sign.position.set(0, 3.2, 0.58);
    g.add(sign);
    // little potted herb on the left edge of the cart
    const herb = makePlanter([0xffd75e, 0xf58ca5], 0.55);
    herb.position.set(0, 0.92, 0.34);
    // scale tiny pot already; place beside the food anchor, not on top of it
    herb.position.set(-0.86, 0.92, 0.28);
    g.add(herb);
  }

  /* ============================================================
     TRUCK BAY (painted floor + holographic cargo target)
     ============================================================ */
  const bay = DEPOT.bay;
  let bayMarker;
  const bayRings = [];
  {
    // painted bay decal on the asphalt (road passes under it)
    const decalTex = makeBayDecalTexture();
    const decalMat = new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
    decalMat.userData.disposable = true;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(3.25, 6.4), decalMat);
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(bay.x, 0.062, bay.z + 0.1);
    decal.renderOrder = 2;
    group.add(decal);

    // corner pylons (outside the truck's path)
    const pylonMat = mat(0xffd75e, { roughness: 0.6 });
    const pylonDark = mat(0x2a3045, { roughness: 0.7 });
    for (const [x, z] of [[bay.x - 1.75, bay.z - 2.9], [bay.x + 1.75, bay.z - 2.9]]) {
      add(group, cylGeo(0.11, 0.14, 0.9, 12), pylonMat, x, 0.48, z);
      add(group, cylGeo(0.145, 0.145, 0.12, 12), pylonDark, x, 0.12, z);
      add(group, sphereGeo(0.13, 10, 8), mat(0xf0545b, { roughness: 0.45 }), x, 0.98, z);
    }

    // floating target marker where the box lands on the spawning truck
    bayMarker = new THREE.Group();
    bayMarker.position.set(DEPOT.cargoWorld.x, 0, DEPOT.cargoWorld.z);
    group.add(bayMarker);
    const ringMat1 = new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    ringMat1.userData.disposable = true;
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 8, 40), ringMat1);
    ringA.rotation.x = Math.PI / 2;
    ringA.position.y = DEPOT.cargoWorld.y;
    bayMarker.add(ringA);
    bayRings.push(ringA);
    // disc glow on the ground below
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.075;
    bayMarker.add(disc);
    // bouncing arrow
    const arrow = new THREE.Group();
    const arrowMat = new THREE.MeshStandardMaterial({ color: 0xffd75e, emissive: 0xffb52e, emissiveIntensity: 0.85, roughness: 0.4 });
    arrowMat.userData.disposable = true;
    add(arrow, coneGeo(0.2, 0.38, 16), arrowMat, 0, 3.05, 0, { rx: Math.PI });
    add(arrow, cylGeo(0.11, 0.11, 0.24, 12), arrowMat, 0, 3.34, 0);
    arrow.name = 'bayArrow';
    bayMarker.add(arrow);
    const glow = glowSprite('rgba(255,215,94,0.85)', 2.6, 0.5);
    glow.position.set(0, 3.1, 0);
    bayMarker.add(glow);
  }

  /* ============================================================
     THE BOX & ITS HIGHLIGHT RINGS
     ============================================================ */
  const box = createBox();
  box.group.position.set(DEPOT.boxHome.x, DEPOT.boxHome.y, DEPOT.boxHome.z);
  group.add(box.group);

  const boxHit = invisibleHit(0.95, { type: 'box' }, 0.02);
  box.group.add(boxHit);

  const bayHit = invisibleHit(1.45, { type: 'bay' }, DEPOT.cargoWorld.y);
  bayHit.position.set(DEPOT.cargoWorld.x, DEPOT.cargoWorld.y, DEPOT.cargoWorld.z);
  bayHit.userData.enabled = false;
  group.add(bayHit);

  function makeRing(radius, y, color = 0xffd75e) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.86, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    m.userData.disposable = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.075, radius, 44), m);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y;
    ring.renderOrder = 3;
    return ring;
  }

  const boxRing = makeRing(0.7, table.h + 0.025);
  boxRing.position.x = DEPOT.boxHome.x;
  boxRing.position.z = DEPOT.boxHome.z;
  group.add(boxRing);

  /* ============================================================
     PLACEHOLDER FOODS + STATION HITS
     ============================================================ */
  const stationRings = [];
  const stationHits = [];
  const stationFoods = [null, null, null];

  for (let i = 0; i < stations.length; i++) {
    const a = foodAnchors[i];
    const ring = makeRing(0.34, a.y + 0.03);
    ring.position.x = a.x;
    ring.position.z = a.z;
    group.add(ring);
    stationRings.push(ring);

    const hit = invisibleHit(0.82, { type: 'food', index: i }, a.y + 0.3);
    hit.position.x = a.x;
    hit.position.z = a.z;
    group.add(hit);
    stationHits.push(hit);
  }

  function placeFood(index, foodId) {
    const a = foodAnchors[index];
    if (stationFoods[index]) {
      const old = stationFoods[index].mesh;
      if (old.parent) old.parent.remove(old);
    }
    const mesh = createFoodMesh(foodId);
    mesh.position.set(a.x, a.y, a.z);
    group.add(mesh);
    stationFoods[index] = { id: foodId, mesh, phase: index * 1.7 };
    return mesh;
  }

  function takeFood(index) {
    const entry = stationFoods[index];
    if (!entry) return null;
    stationFoods[index] = null;
    const mesh = entry.mesh;
    if (mesh.parent) mesh.parent.remove(mesh);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(1);
    if (stationHits[index]) stationHits[index].userData.enabled = false;
    if (stationRings[index]) stationRings[index].visible = false;
    return mesh;
  }

  function resetFoods(foodIds) {
    for (let i = 0; i < 3; i++) {
      if (stationFoods[i]) {
        if (stationFoods[i].mesh.parent) stationFoods[i].mesh.parent.remove(stationFoods[i].mesh);
        stationFoods[i] = null;
      }
      if (foodIds && foodIds[i]) placeFood(i, foodIds[i]);
      stationHits[i].userData.enabled = !!(foodIds && foodIds[i]);
      stationRings[i].visible = !!(foodIds && foodIds[i]);
    }
  }

  function resetBox() {
    box.clearContents();
    box.setOpen();
    box.group.position.set(DEPOT.boxHome.x, DEPOT.boxHome.y, DEPOT.boxHome.z);
    box.group.rotation.set(0, 0, 0);
    box.group.scale.setScalar(1);
    box.group.visible = true;
  }

  /* ---------- update / animation ---------- */
  function update(dt, t) {
    box.update(dt, t);

    // food bobbing + glowing rings
    for (let i = 0; i < 3; i++) {
      const f = stationFoods[i];
      if (f) {
        const a = foodAnchors[i];
        f.mesh.position.y = a.y + 0.09 + Math.sin(t * 2.4 + f.phase) * 0.035;
        f.mesh.rotation.y = Math.sin(t * 1.1 + f.phase) * 0.14;
      }
      if (stationRings[i].visible) {
        const p = 0.86 + Math.sin(t * 3.2 + i * 1.3) * 0.12;
        stationRings[i].scale.setScalar(p);
        stationRings[i].rotation.z += dt * 0.5;
      }
    }
    // target rings
    if (boxRing.visible) {
      const p = 1 + Math.sin(t * 3.4) * 0.05;
      boxRing.scale.set(p, p, 1);
      boxRing.rotation.z += dt * 0.35;
    }
    // bay marker
    if (bayMarker.visible) {
      const arrow = bayMarker.getObjectByName('bayArrow');
      if (arrow) arrow.position.y = Math.sin(t * 3.2) * 0.16;
      for (const r of bayRings) {
        const p = 1 + Math.sin(t * 3.6) * 0.06;
        r.scale.set(p, p, 1);
      }
    }
  }

  // ---------- bake static scenery, keep animated props separate ----------
  markDynamic(box.group);
  markDynamic(bayMarker);
  for (const r of bayRings) markDynamic(r);
  markDynamic(boxRing);
  for (const r of stationRings) markDynamic(r);
  for (const h of stationHits) markDynamic(h);
  markDynamic(boxHit);
  markDynamic(bayHit);
  bakeStatic(group);

  return {
    group,
    box,
    boxHit,
    bayHit,
    anchors: {
      playerStart: DEPOT.playerStart,
      stations: foodAnchors,
      boxHome: new THREE.Vector3(DEPOT.boxHome.x, DEPOT.boxHome.y, DEPOT.boxHome.z),
      cargo: new THREE.Vector3(DEPOT.cargoWorld.x, DEPOT.cargoWorld.y, DEPOT.cargoWorld.z),
    },
    stationFoods,
    stationHits,
    boxRing,
    bayMarker,
    placeFood,
    takeFood,
    resetFoods,
    resetBox,
    setBayVisible(v) { bayMarker.visible = v; bayHit.userData.enabled = !!v; },
    update,
  };
}
