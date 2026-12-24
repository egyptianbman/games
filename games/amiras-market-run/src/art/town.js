// The sunny town between the depot and Amira's Market: sky, rolling hills,
// clouds, grass, the curved road ribbon, pastel houses & shops, trees,
// street lamps, delivery zone and the big market storefront.

import * as THREE from 'three';
import { ROAD } from '../config.js';
import { ROUTE, RUNS, SHARED_ROUTE, FORK_S, sampleRoute } from '../route.js';
import {
  mat, add, roundedBox, boxGeo, cylGeo, sphereGeo, coneGeo, signPlane, canvasTexture,
  glowSprite, seeded, clamp, lerp, markDynamic, bakeStatic,
} from './kit.js';

/* ============================================================
   CANVAS TEXTURES
   ============================================================ */
function grassTexture() {
  const rng = seeded(914);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#88cb6e';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const l = 42 + rng() * 28;
      ctx.strokeStyle = `hsla(${96 + rng() * 24}, ${42 + rng() * 20}%, ${l}%, 0.42)`;
      ctx.lineWidth = 1 + rng();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 2.5, y - 2 - rng() * 4);
      ctx.stroke();
    }
    for (let i = 0; i < 26; i++) {
      const x = rng() * w;
      const y = rng() * h;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,240,150,0.75)' : 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.arc(x, y, 1 + rng() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { repeat: [52, 52] });
}

function asphaltTexture() {
  const rng = seeded(311);
  const tex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#4b5368';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) {
      const x = rng() * w;
      const y = rng() * h;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(15,20,35,0.12)';
      ctx.fillRect(x, y, 1 + rng() * 0.8, 1 + rng() * 0.8);
    }
    // faint tire polish bands
    ctx.fillStyle = 'rgba(30,36,55,0.12)';
    ctx.fillRect(w * 0.18, 0, w * 0.1, h);
    ctx.fillRect(w * 0.72, 0, w * 0.1, h);
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function pavingTexture() {
  const rng = seeded(512);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f2dfc0';
    ctx.fillRect(0, 0, w, h);
    const tile = 64;
    for (let y = 0; y < h; y += tile) {
      for (let x = 0; x < w; x += tile) {
        const off = (y / tile) % 2 ? tile / 2 : 0;
        const shade = 226 + Math.floor(rng() * 18);
        ctx.fillStyle = `rgb(${shade}, ${shade - 18}, ${shade - 48})`;
        ctx.fillRect(x + off + 2, y + 2, tile - 4, tile - 4);
        if (off) ctx.fillRect(x - tile / 2 + 2, y + 2, tile - 4, tile - 4);
      }
    }
    ctx.strokeStyle = 'rgba(163, 137, 104, 0.36)';
    ctx.lineWidth = 3;
    for (let y = 0; y <= h; y += tile) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    for (let x = 0; x <= w; x += tile) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
  }, { repeat: [7, 4.5] });
}

function storeSignTexture(meta) {
  return canvasTexture(1024, 168, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const text = meta.sign;
    let size = 126;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    do {
      ctx.font = `900 ${size}px "Trebuchet MS", "Arial Rounded MT Bold", "DejaVu Sans", sans-serif`;
      if (ctx.measureText(text).width <= w * 0.91) break;
      size -= 2;
    } while (size > 40);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 16;
    ctx.strokeStyle = meta.palette.signStroke;
    ctx.strokeText(text, w / 2, h / 2 + 8);
    ctx.fillStyle = meta.palette.signFg;
    ctx.fillText(text, w / 2, h / 2 + 8);
    // tiny golden sparkle dots at each end
    for (const x of [34, w - 34]) {
      ctx.fillStyle = '#ffd75e';
      ctx.beginPath();
      ctx.arc(x, h / 2, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/* ============================================================
   ROUTE HELPERS
   ============================================================ */
function makeRibbon(route, lateralCenter, halfWidth, y, material, vScale = 6, s0 = 0, s1 = route.length) {
  const startS = Math.max(0, Math.min(route.length, s0));
  const endS = Math.max(startS + 0.05, Math.min(route.length, s1));
  const pts = [sampleRoute(route, startS)];
  for (const sm of route.samples) {
    if (sm.s > startS + 0.02 && sm.s < endS - 0.02) pts.push(sm);
  }
  const last = sampleRoute(route, endS);
  if (endS - pts[pts.length - 1].s > 0.02) pts.push(last);
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const sm = pts[i];
    for (const side of [-1, 1]) {
      const lat = lateralCenter + side * halfWidth;
      pos.push(sm.x + sm.rx * lat, y, sm.z + sm.rz * lat);
      uv.push(side < 0 ? 0 : 1, sm.s / vScale);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

// Orient a flat ground plane so its local "up" points along the route.
function layOnRoute(mesh, s, lateral, y, route = ROUTE) {
  const p = sampleRoute(route, s);
  const x = p.x + p.rx * lateral;
  const z = p.z + p.rz * lateral;
  const yaw = Math.atan2(-p.tx, -p.tz);
  mesh.position.set(x, y, z);
  mesh.rotation.order = 'YXZ';
  mesh.rotation.y = yaw;
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function buntingFlags(a, b, count, colors) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.15, 0);
  shape.lineTo(0.15, 0);
  shape.lineTo(0, -0.32);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false });
  geo.translate(0, 0, -0.0125);
  const pos = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    pos.lerpVectors(a, b, t);
    pos.y -= Math.sin(t * Math.PI) * 0.25;
    add(g, geo, mat(colors[i % colors.length], { roughness: 0.75, side: THREE.DoubleSide }), pos.x, pos.y, pos.z, { cast: false });
  }
  return g;
}

/* ============================================================
   HILLS, SKY & CLOUDS
   ============================================================ */
function buildBackdrop(group) {
  // sky dome with a soft vertical gradient, follows the camera
  const skyGroup = new THREE.Group();
  group.add(skyGroup);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(0x4b9fe8) },
      midColor: { value: new THREE.Color(0x8fd0f5) },
      horizonColor: { value: new THREE.Color(0xfff0d2) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        vec3 c = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        c = mix(c, topColor, smoothstep(0.18, 0.75, h));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(290, 28, 16), skyMat);
  skyMesh.renderOrder = -10;
  skyMesh.frustumCulled = false;
  skyGroup.add(skyMesh);

  // warm sun + glow
  const sunHalo = glowSprite('rgba(255,244,196,0.9)', 90, 0.8);
  sunHalo.position.set(-95, 118, -175);
  skyGroup.add(sunHalo);
  const sunCore = glowSprite('rgba(255,255,238,1)', 28, 1);
  sunCore.position.copy(sunHalo.position);
  skyGroup.add(sunCore);

  // clouds
  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xfff4e6, emissiveIntensity: 0.22, fog: false });
  cloudMat.userData.disposable = true;
  const cloudDefs = [
    [-95, 40, -175, 4.2, 1.1], [28, 48, -200, 5.0, 0.9], [130, 36, -125, 4.0, 1.3],
    [-155, 45, -90, 4.6, 1.0], [64, 37, -76, 3.6, 1.2], [-54, 34, -38, 3.4, 0.8],
    [142, 47, -30, 4.4, 1.0], [-125, 52, 25, 4.8, 0.85], [25, 55, 65, 4.2, 0.8],
  ];
  const rng = seeded(2026);
  for (const [x, y, z, s, speed] of cloudDefs) {
    const c = new THREE.Group();
    const puffs = [[0, 0, 0, 1.7], [1.5, 0.1, 0.1, 1.25], [-1.6, 0.05, -0.1, 1.15], [0.6, 0.65, 0, 1.1], [-0.6, 0.5, 0.15, 1.0], [2.6, -0.15, 0, 0.85]];
    for (const [px, py, pz, pr] of puffs) {
      add(c, sphereGeo(1, 14, 10), cloudMat, px, py, pz, { sx: pr, sy: pr * 0.72, sz: pr, cast: false, receive: false });
    }
    c.position.set(x, y, z);
    c.scale.setScalar(s);
    c.userData.speed = speed;
    group.add(c);
    clouds.push(c);
  }

  // rolling hills on the horizon
  const hills = [
    [-95, -9, -195, 68, 27, 46, 0x7cbb7a], [25, -11, -225, 84, 31, 52, 0x6ea878],
    [130, -9, -185, 66, 25, 44, 0x89c67f], [-168, -10, -118, 72, 26, 50, 0x80bf81],
    [175, -10, -70, 72, 25, 50, 0x70ae78], [-135, -9, 30, 62, 21, 44, 0x8ac67e],
    [110, -10, 56, 68, 23, 46, 0x7cbb7a], [5, -13, 105, 110, 28, 55, 0x77b679],
  ];
  for (const [x, y, z, sx, sy, sz, col] of hills) {
    add(group, sphereGeo(1, 24, 14), mat(col, { roughness: 1 }), x, y, z, { sx, sy, sz, cast: false, receive: false });
  }

  // grass ground plane
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 });
  grassMat.userData.disposable = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(560, 560), grassMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.035, -60);
  ground.receiveShadow = true;
  group.add(ground);

  return {
    skyGroup,
    clouds,
    update(dt, cameraPos) {
      skyGroup.position.set(cameraPos.x, 0, cameraPos.z);
      for (const c of clouds) {
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 205) c.position.x = -205;
      }
    },
  };
}

/* ============================================================
   ROAD + PLAZA
   ============================================================ */
function buildRoad(group) {
  // Short trunk road near the depot, then one slightly raised branch ribbon per
  // destination so overlapping road fans at the fork never z-fight.
  const roads = [{ route: SHARED_ROUTE, s0: 0, s1: FORK_S, yOff: 0, trunk: true }];
  RUNS.forEach((run, index) => {
    roads.push({ route: run.route, s0: FORK_S, s1: run.route.length, yOff: 0.004 + index * 0.004, trunk: false });
  });

  const asphaltMat = new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.95, side: THREE.DoubleSide });
  asphaltMat.userData.disposable = true;
  const shoulderMat = mat(0xead3a3, { roughness: 1, side: THREE.DoubleSide });
  const edgeMat = mat(0xffefcf, { roughness: 0.8, side: THREE.DoubleSide });
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xffe8b0, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
  dashMat.userData.disposable = true;
  const dashGeo = boxGeo(0.22, 0.018, 1.85);
  const stripeMat = mat(0xfff1d6, { roughness: 0.85 });

  // True when a point beside `run`'s road at arc distance s is clear of every
  // other branch's asphalt (so lane paint never lands inside a neighbour road).
  function lanePointClear(run, s, lateral, margin) {
    const p = sampleRoute(run.route, s);
    const x = p.x + p.rx * lateral;
    const z = p.z + p.rz * lateral;
    const limit = ROAD.halfWidth + margin;
    for (const other of RUNS) {
      if (other.id === run.id) continue;
      for (const sm of other.route.samples) {
        if (sm.s < FORK_S - 0.5) continue;
        const dx = x - sm.x;
        const dz = z - sm.z;
        if (dx * dx + dz * dz < limit * limit) return false;
      }
    }
    return true;
  }

  for (const road of roads) {
    const { route, s0, s1, yOff } = road;
    group.add(makeRibbon(route, 0, ROAD.halfWidth, 0.045 + yOff, asphaltMat, 7, s0, s1));

    // warm sandy shoulders
    for (const side of [-1, 1]) {
      group.add(makeRibbon(route, side * (ROAD.halfWidth + ROAD.shoulder / 2), ROAD.shoulder / 2, 0.036 + yOff, shoulderMat, 6, s0, s1));
    }

    if (road.trunk) {
      for (const side of [-1, 1]) {
        group.add(makeRibbon(route, side * (ROAD.halfWidth - 0.17), 0.085, 0.054 + yOff, edgeMat, 6, s0, s1));
      }
      const dashFrom = 10.0;
      const dashTo = s1 - 1.0;
      for (let s = dashFrom; s < dashTo; s += 4.5) {
        const p = sampleRoute(route, s);
        const yaw = Math.atan2(-p.tx, -p.tz);
        add(group, dashGeo, dashMat, p.x, 0.062 + yOff, p.z, { ry: yaw, cast: false, receive: false });
      }
      continue;
    }

    // Branch edge lines: draw only the stretches that sit clear of the other
    // branches, so the fork fan reads as one clean junction instead of a
    // tangle of crossing lane paint.
    const run = RUNS.find((r) => r.route === route);
    for (const side of [-1, 1]) {
      const lat = side * (ROAD.halfWidth - 0.17);
      let runStart = null;
      for (let s = s0; s <= s1 + 0.001; s += 0.5) {
        const ss = Math.min(s, s1);
        const clear = lanePointClear(run, ss, lat, 0.18);
        if (clear && runStart === null) runStart = ss;
        if (!clear && runStart !== null) {
          if (ss - runStart > 1.2) {
            group.add(makeRibbon(route, lat, 0.085, 0.054 + yOff, edgeMat, 6, runStart, ss));
          }
          runStart = null;
        }
      }
      if (runStart !== null && s1 - runStart > 1.2) {
        group.add(makeRibbon(route, lat, 0.085, 0.054 + yOff, edgeMat, 6, runStart, s1));
      }
    }

    // Centre dashes begin once the branch's own centreline has peeled clear
    // of the other branches' asphalt.
    let dashFrom = s1;
    for (let s = s0 + 4; s <= s1; s += 0.5) {
      if (lanePointClear(run, s, 0, 0.45)) { dashFrom = s; break; }
    }
    const dashTo = s1 - 10.5;
    for (let s = dashFrom; s < dashTo; s += 4.5) {
      const p = sampleRoute(route, s);
      const yaw = Math.atan2(-p.tx, -p.tz);
      add(group, dashGeo, dashMat, p.x, 0.062 + yOff, p.z, { ry: yaw, cast: false, receive: false });
    }
  }

  // crosswalk right before each destination plaza drop-off
  for (const run of RUNS) {
    const route = run.route;
    const yOff = 0.004 + run.index * 0.004;
    const cwS = route.length - 11.5;
    for (let lat = -3.3; lat <= 3.3; lat += 0.95) {
      const p = sampleRoute(route, cwS);
      const x = p.x + p.rx * lat;
      const z = p.z + p.rz * lat;
      const yaw = Math.atan2(-p.tx, -p.tz);
      add(group, boxGeo(0.5, 0.018, 2.1), stripeMat, x, 0.06 + yOff, z, { ry: yaw, cast: false, receive: false });
    }
  }

  // road arrows in both lanes near the depot (on the shared trunk)
  const arrowTex = canvasTexture(128, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,240,205,0.9)';
    ctx.beginPath();
    ctx.moveTo(w / 2, 12);
    ctx.lineTo(w - 14, 104);
    ctx.lineTo(w * 0.69, 104);
    ctx.lineTo(w * 0.69, h - 16);
    ctx.lineTo(w * 0.31, h - 16);
    ctx.lineTo(w * 0.31, 104);
    ctx.lineTo(14, 104);
    ctx.closePath();
    ctx.fill();
  });
  const arrowMat = new THREE.MeshBasicMaterial({ map: arrowTex, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  arrowMat.userData.disposable = true;
  const arrowGeo = new THREE.PlaneGeometry(1.3, 2.6);
  for (const [s, lat, flip] of [[10.5, ROAD.lane, false], [17.5, ROAD.lane, false], [13.5, -ROAD.lane, true]]) {
    const a = new THREE.Mesh(arrowGeo, arrowMat);
    layOnRoute(a, s, lat, 0.063, SHARED_ROUTE);
    if (flip) a.rotation.z = Math.PI;
    a.renderOrder = 1;
    group.add(a);
  }
}

function buildPlazaBase(group) {
  // Wide paved square in front of all three storefronts.
  const pavingMat = new THREE.MeshStandardMaterial({ map: pavingTexture(), roughness: 0.92 });
  pavingMat.userData.disposable = true;
  const slab = add(group, roundedBox(47, 0.06, 20.2, 0.18), pavingMat, 0, 0.0, -96.3, { cast: false });
  slab.receiveShadow = true;
}

/* ============================================================
   HOUSE / SHOP BUILDER
   ============================================================ */
function buildHouse(spec) {
  const {
    w, d, h, roofH = 2.0, wall, roof, trim = 0xfff3dc, door = 0x2f8f9d,
    style = 'cottage', sign = null, signBg = 0x1f7a72, awningColors = [0xef5a5a, 0xfff3dc],
    flowerColors = [0xff6b7a, 0xffd75e, 0x58a6ff],
  } = spec;
  const g = new THREE.Group();
  const wallM = mat(wall, { roughness: 0.86 });
  const roofM = mat(roof, { roughness: 0.8 });
  const roofDark = mat(new THREE.Color(roof).multiplyScalar(0.78).getHex(), { roughness: 0.82 });
  const trimM = mat(trim, { roughness: 0.82 });
  const stoneM = mat(0xd8c7ae, { roughness: 0.92 });
  const doorM = mat(door, { roughness: 0.62 });
  const woodM = mat(0xb5743f, { roughness: 0.85 });
  const gold = mat(0xffd75e, { roughness: 0.4, metalness: 0.3 });
  const glassM = mat(0x93d4e6, { roughness: 0.16, metalness: 0.25, emissive: 0xffdd9a, emissiveIntensity: 0.16 });

  // body + stone foundation
  add(g, roundedBox(w, h, d, 0.22), wallM, 0, h / 2 + 0.04, 0);
  add(g, roundedBox(w + 0.16, 0.48, d + 0.16, 0.13), stoneM, 0, 0.24, 0);

  // front windows
  const front = d / 2;
  const winXs = [-w * 0.28, w * 0.28];
  for (let i = 0; i < winXs.length; i++) {
    const x = winXs[i];
    add(g, roundedBox(1.38, 1.46, 0.16, 0.12), trimM, x, 1.95, front + 0.02);
    add(g, roundedBox(1.06, 1.14, 0.1, 0.09), glassM, x, 1.95, front + 0.105, { cast: false });
    add(g, boxGeo(0.07, 1.15, 0.05), trimM, x, 1.95, front + 0.14, { cast: false });
    add(g, boxGeo(1.07, 0.07, 0.05), trimM, x, 1.95, front + 0.14, { cast: false });
    // flower box
    add(g, roundedBox(1.36, 0.26, 0.34, 0.07), woodM, x, 1.13, front + 0.19);
    for (let k = -1; k <= 1; k++) {
      add(g, sphereGeo(0.12, 9, 7), mat(0x55a858, { roughness: 0.8 }), x + k * 0.4, 1.3, front + 0.21, { sy: 0.8 });
      add(g, sphereGeo(0.085, 9, 7), mat(flowerColors[(k + i + 2) % flowerColors.length], { roughness: 0.6 }), x + k * 0.4, 1.42, front + 0.23);
    }
  }

  // door + step + little garden path
  add(g, roundedBox(1.38, 2.16, 0.16, 0.12), trimM, 0, 1.12, front + 0.02);
  add(g, roundedBox(1.08, 1.9, 0.14, 0.11), doorM, 0, 1.05, front + 0.085);
  add(g, sphereGeo(0.075, 10, 8), gold, 0.36, 1.06, front + 0.17);
  add(g, roundedBox(1.85, 0.22, 0.72, 0.09), stoneM, 0, 0.12, front + 0.42);
  for (let i = 0; i < 3; i++) {
    add(g, roundedBox(1.02 + i * 0.1, 0.07, 0.5, 0.12), mat(0xe9d7b8, { roughness: 0.95 }), (i % 2 ? 0.12 : -0.1), 0.055, front + 1.15 + i * 0.78, { cast: false });
  }

  if (style === 'cottage') {
    // front-gabled triangle
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0);
    shape.lineTo(w / 2, 0);
    shape.lineTo(0, roofH);
    shape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(shape, { depth: d - 0.02, bevelEnabled: false });
    gableGeo.translate(0, 0, -(d - 0.02) / 2);
    add(g, gableGeo, wallM, 0, h + 0.05, 0);
    // two roof slabs
    const ang = Math.atan2(roofH, w / 2);
    const len = Math.hypot(w / 2, roofH) + 0.5;
    const cy = h + roofH / 2 + 0.16;
    add(g, roundedBox(len, 0.22, d + 0.85, 0.09), roofM, -w / 4, cy, 0, { rz: ang });
    add(g, roundedBox(len, 0.22, d + 0.85, 0.09), roofM, w / 4, cy, 0, { rz: -ang });
    add(g, roundedBox(0.32, 0.24, d + 0.9, 0.08), roofDark, 0, h + roofH + 0.16, 0);
    // chimney
    add(g, roundedBox(0.62, 1.7, 0.62, 0.09), mat(0xc98a6a, { roughness: 0.9 }), -w * 0.24, h + roofH * 0.62, -d * 0.14);
    add(g, roundedBox(0.78, 0.16, 0.78, 0.06), stoneM, -w * 0.24, h + roofH * 0.62 + 0.9, -d * 0.14);
    // round attic window
    add(g, sphereGeo(0.3, 14, 10), trimM, 0, h + roofH * 0.4, front + 0.06, { sz: 0.25 });
    add(g, sphereGeo(0.21, 12, 8), glassM, 0, h + roofH * 0.4, front + 0.12, { sz: 0.25, cast: false });
  } else {
    // shop: flat parapet roof, sign, striped awning
    add(g, roundedBox(w + 0.5, 0.34, d + 0.5, 0.14), roofM, 0, h + 0.24, 0);
    add(g, roundedBox(w + 0.22, 0.22, d + 0.22, 0.1), roofDark, 0, h + 0.05, 0);
    // sign board
    add(g, roundedBox(w * 0.64, 0.92, 0.2, 0.13), mat(signBg, { roughness: 0.7 }), 0, h - 0.42, front + 0.12);
    if (sign) {
      const sp = signPlane(sign, w * 0.56, 0.66, { width: 512, height: 120, bg: 'transparent', fg: '#fff6e4', radius: 0, fit: 0.9 });
      sp.position.set(0, h - 0.42, front + 0.235);
      g.add(sp);
    }
    // awning: striped sloped planes + scalloped edge
    const nStripes = 9;
    const spanW = w * 0.82;
    const stripW = spanW / nStripes;
    const awning = new THREE.Group();
    awning.position.set(0, h - 1.02, front + 0.02);
    awning.rotation.x = 0.3;
    g.add(awning);
    for (let i = 0; i < nStripes; i++) {
      const x = -spanW / 2 + stripW * (i + 0.5);
      const col = i % 2 === 0 ? awningColors[0] : awningColors[1];
      add(awning, roundedBox(stripW, 0.1, 1.25, 0.05), mat(col, { roughness: 0.78 }), x, 0, 0.66);
      add(awning, roundedBox(stripW - 0.04, 0.25, 0.06, 0.055), mat(col, { roughness: 0.78 }), x, -0.12, 1.3, { cast: false });
    }
    // roof ridge cap / little roof sign finial
    add(g, roundedBox(w * 0.3, 0.24, 0.3, 0.1), roofDark, 0, h + 0.48, 0.2);
  }

  // bushes flanking the front
  for (const sx of [-1, 1]) {
    add(g, sphereGeo(0.55, 12, 9), mat(0x5aaa5a, { roughness: 0.85 }), sx * (w / 2 - 0.35), 0.48, front + 0.4, { sx: 1.15, sy: 0.85, sz: 1.0 });
    add(g, sphereGeo(0.4, 10, 8), mat(0x6dbb62, { roughness: 0.85 }), sx * (w / 2 - 0.82), 0.36, front + 0.65, { sy: 0.85 });
  }

  return g;
}

/* ============================================================
   TREE / LAMP / FLOWER BUILDERS
   ============================================================ */
function makeRoundTree(scale, hueShift = 0) {
  const g = new THREE.Group();
  const bark = mat(0x99643e, { roughness: 0.92 });
  add(g, cylGeo(0.24, 0.38, 2.5, 10), bark, 0, 1.25, 0);
  const greens = [0x529f58, 0x66b55d, 0x4a9253, 0x74bd66];
  const puffs = [
    [0, 3.7, 0, 1.75], [1.1, 3.2, 0.25, 1.2], [-1.1, 3.25, -0.15, 1.25],
    [0.2, 4.8, -0.1, 1.25], [-0.5, 3.1, 0.9, 1.0],
  ];
  puffs.forEach(([x, y, z, r], i) => {
    add(g, sphereGeo(1, 14, 10), mat(greens[(i + hueShift) % greens.length], { roughness: 0.88 }), x, y, z, { sx: r, sy: r * 0.9, sz: r });
  });
  g.scale.setScalar(scale);
  return g;
}

function makePineTree(scale) {
  const g = new THREE.Group();
  add(g, cylGeo(0.22, 0.34, 1.7, 10), mat(0x8d5d3d, { roughness: 0.92 }), 0, 0.85, 0);
  const greens = [0x3f8b63, 0x4b9c6e, 0x58ab78];
  for (let i = 0; i < 3; i++) {
    add(g, coneGeo(1.65 - i * 0.36, 1.85, 14), mat(greens[i], { roughness: 0.86 }), 0, 2.25 + i * 1.08, 0);
  }
  g.scale.setScalar(scale);
  return g;
}

function makeLampPost() {
  // local +Z points toward the road
  const g = new THREE.Group();
  const dark = mat(0x2d5260, { roughness: 0.58, metalness: 0.25 });
  const cream = mat(0xfff1cf, { roughness: 0.55 });
  add(g, cylGeo(0.17, 0.22, 0.35, 12), dark, 0, 0.17, 0);
  add(g, cylGeo(0.07, 0.1, 4.2, 12), dark, 0, 2.25, 0);
  add(g, roundedBox(0.1, 0.1, 0.95, 0.045), dark, 0, 4.3, 0.4);
  add(g, cylGeo(0.035, 0.035, 0.32, 8), dark, 0, 4.16, 0.82);
  add(g, roundedBox(0.42, 0.16, 0.42, 0.08), dark, 0, 4.02, 0.82);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0b8, emissive: 0xffd46b, emissiveIntensity: 0.9, roughness: 0.35 });
  lampMat.userData.disposable = true;
  add(g, sphereGeo(0.18, 12, 10), lampMat, 0, 3.84, 0.82, { cast: false });
  add(g, coneGeo(0.28, 0.2, 8), dark, 0, 4.2, 0.82);
  const halo = glowSprite('rgba(255,220,130,0.85)', 2.0, 0.45);
  halo.position.set(0, 3.84, 0.82);
  g.add(halo);
  return g;
}

function makeFlowerPatch(rng, colors) {
  const g = new THREE.Group();
  const leaf = mat(0x4fa65b, { roughness: 0.85 });
  for (let i = 0; i < 3; i++) {
    const x = (rng() - 0.5) * 0.8;
    const z = (rng() - 0.5) * 0.8;
    const h = 0.24 + rng() * 0.16;
    add(g, cylGeo(0.025, 0.03, h, 6), leaf, x, h / 2, z, { cast: false });
    add(g, sphereGeo(0.095, 8, 6), mat(colors[Math.floor(rng() * colors.length)], { roughness: 0.6 }), x, h + 0.05, z, { sy: 0.65, cast: false });
    add(g, sphereGeo(0.045, 6, 5), mat(0xffe88a, { roughness: 0.5 }), x, h + 0.085, z, { cast: false });
  }
  return g;
}

/* ============================================================
   AMIRA'S MARKET
   ============================================================ */
function buildStore(group, meta) {
  const g = new THREE.Group();
  const S = meta.store;
  const pal = meta.palette;
  g.position.set(S.x, 0.035, S.z);
  group.add(g);
  const W = S.width;
  const D = S.depth;
  const H = S.height;
  const front = D / 2;

  const wall = mat(pal.wall, { roughness: 0.84 });
  const creamLight = mat(0xfff8ea, { roughness: 0.82 });
  const primary = mat(pal.primary, { roughness: 0.72 });
  const deep = mat(pal.deep, { roughness: 0.76 });
  const top = mat(pal.top, { roughness: 0.78 });
  const awningA = mat(pal.awning[0], { roughness: 0.7 });
  const awningB = mat(pal.awning[1], { roughness: 0.74 });
  const gold = mat(0xffd75e, { roughness: 0.42, metalness: 0.2 });
  const base = mat(pal.base, { roughness: 0.88 });
  const glassMat = mat(0x9edbea, { roughness: 0.14, metalness: 0.3, emissive: 0xffd88a, emissiveIntensity: 0.2 });
  const warmGlass = new THREE.MeshStandardMaterial({ color: 0xffe5ac, emissive: 0xffcf7a, emissiveIntensity: 0.42, roughness: 0.25, metalness: 0.05 });
  warmGlass.userData.disposable = true;

  // main body + stone plinth + roof slab
  add(g, roundedBox(W, H, D, 0.28), wall, 0, H / 2, 0);
  add(g, roundedBox(W + 0.2, 0.95, D + 0.2, 0.16), base, 0, 0.48, 0);
  add(g, roundedBox(W + 0.3, 0.34, D + 0.3, 0.12), deep, 0, H + 0.08, 0);
  add(g, roundedBox(W + 0.5, 0.36, D + 0.6, 0.16), top, 0, H + 0.3, 0.05);

  // ---------- big sign ----------
  const signW = W - 2.0;
  add(g, roundedBox(signW, 1.78, 0.26, 0.22), primary, 0, 4.86, front + 0.12);
  add(g, roundedBox(signW - 0.35, 1.44, 0.08, 0.18), deep, 0, 4.86, front + 0.255);
  const signMat = new THREE.MeshStandardMaterial({ map: storeSignTexture(meta), transparent: true, roughness: 0.78, metalness: 0 });
  signMat.userData.disposable = true;
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(signW - 1.1, 1.5), signMat);
  signMesh.position.set(0, 4.86, front + 0.305);
  g.add(signMesh);

  // ---------- striped awning ----------
  const awning = new THREE.Group();
  awning.position.set(0, 4.03, front + 0.02);
  awning.rotation.x = 0.27;
  g.add(awning);
  const nStrips = W > 12.5 ? 13 : 11;
  const span = W - 0.8;
  const stripW = span / nStrips;
  for (let i = 0; i < nStrips; i++) {
    const x = -span / 2 + stripW * (i + 0.5);
    const c = i % 2 === 0 ? awningA : awningB;
    add(awning, roundedBox(stripW, 0.12, 1.5, 0.06), c, x, 0, 0.74);
    add(awning, roundedBox(stripW - 0.04, 0.29, 0.07, 0.06), c, x, -0.13, 1.5, { cast: false });
  }

  // ---------- display windows ----------
  const ws = W / 15;
  const winW = W * 0.303;
  for (const side of [-1, 1]) {
    const x = side * W * 0.31;
    add(g, roundedBox(winW, 2.8, 0.2, 0.18), creamLight, x, 2.12, front + 0.03);
    add(g, roundedBox(winW - 0.4, 2.4, 0.1, 0.12), warmGlass, x, 2.12, front + 0.13, { cast: false });
    add(g, roundedBox(0.11, 2.42, 0.1, 0.03), creamLight, x, 2.12, front + 0.175, { cast: false });
    add(g, roundedBox(winW - 0.38, 0.11, 0.1, 0.03), creamLight, x, 2.12, front + 0.175, { cast: false });
    // window display goodies (sitting in front of the glowing glass)
    const baked = meta.id === 'bakery';
    const display = baked
      ? [[-1.1, 0.62, 0xe7b06a, 0.26], [-0.62, 0.5, 0xf08b4f, 0.2], [0.85, 0.7, 0xf6cf8d, 0.27], [1.3, 0.5, 0xd98e4f, 0.2], [0.45, 0.46, 0xf58ca5, 0.16]]
      : [[-1.25, 0.62, 0xf0545b, 0.2], [-0.78, 0.48, 0xff9f1c, 0.2], [0.95, 0.7, 0x62b85c, 0.22],
        [1.42, 0.5, 0xffd75e, 0.18], [0.55, 0.46, 0xf58ca5, 0.16]];
    for (const [dx, dy, col, r] of display) {
      add(g, sphereGeo(r, 12, 9), mat(col, { roughness: 0.5 }), x + side * dx * ws * 1.25, 1.27 + dy * 0.55, front + 0.21, { cast: false });
    }
    add(g, roundedBox(winW + 0.25, 0.16, 0.5, 0.07), creamLight, x, 0.78, front + 0.16);
    add(g, roundedBox(winW + 0.3, 0.2, 0.28, 0.07), gold, x, 3.53, front + 0.14);
  }

  // ---------- double doors ----------
  add(g, roundedBox(2.85, 3.3, 0.2, 0.17), deep, 0, 1.72, front + 0.05);
  add(g, roundedBox(2.35, 2.98, 0.1, 0.12), glassMat, 0, 1.7, front + 0.155, { cast: false });
  add(g, roundedBox(0.09, 3.0, 0.12, 0.03), deep, 0, 1.7, front + 0.185, { cast: false });
  for (const s of [-1, 1]) {
    add(g, cylGeo(0.04, 0.04, 0.52, 8), gold, s * 0.2, 1.55, front + 0.25);
    add(g, sphereGeo(0.065, 10, 8), gold, s * 0.2, 1.82, front + 0.25);
  }
  const openSign = signPlane('OPEN', 0.9, 0.42, {
    width: 256, height: 120, bg: '#fff8e8', fg: '#e2564f', border: '#e2564f', borderWidth: 10, radius: 22, fit: 0.8,
  });
  openSign.position.set(0, 2.56, front + 0.235);
  g.add(openSign);
  add(g, roundedBox(3.4, 0.22, 0.45, 0.09), primary, 0, 3.42, front + 0.22);

  // ---------- bins outside, either side of the door ----------
  const binW = W > 12.5 ? 2.75 : 2.35;
  for (const side of [-1, 1]) {
    const bin = new THREE.Group();
    bin.position.set(side * W * 0.305, 0.02, front + 1.05);
    g.add(bin);
    const woodM = mat(0xc98b52, { roughness: 0.86 });
    const woodLight = mat(0xe0ad6a, { roughness: 0.84 });
    add(bin, roundedBox(binW, 0.72, 1.18, 0.1), woodM, 0, 0.38, 0);
    add(bin, roundedBox(binW + 0.2, 0.12, 1.32, 0.06), woodLight, 0, 0.76, 0);
    for (let i = 0; i < 5; i++) {
      add(bin, roundedBox(0.06, 0.62, 0.06, 0.02), woodLight, -binW * 0.46 + i * binW * 0.23, 0.38, 0.6, { cast: false });
    }
    const fruitCols = meta.id === 'bakery'
      ? [0xe0a65b, 0xf1c27d, 0xf08b4f, 0xd98e4f, 0xf6d58a]
      : side < 0 ? [0xf0545b, 0xef4354, 0xffd75e, 0x62b85c] : [0xff9f1c, 0xffd75e, 0x62b85c, 0xf0545b, 0xff8a2a];
    const inner = binW - 0.5;
    let k = 0;
    for (let ix = 0; ix < 4; ix++) {
      for (let iz = 0; iz < 2; iz++) {
        const col = fruitCols[k % fruitCols.length];
        const rr = meta.id === 'bakery' ? 0.2 : 0.22;
        add(bin, sphereGeo(rr, 12, 9), mat(col, { roughness: 0.52 }), -inner / 2 + ix * (inner / 3), 0.96 + (iz ? 0.04 : 0), -0.23 + iz * 0.46, { sy: meta.id === 'bakery' ? 0.72 : 0.92, sz: meta.id === 'bakery' ? 1.35 : 1 });
        k++;
      }
    }
    for (let ix = 0; ix < 3; ix++) {
      add(bin, sphereGeo(0.2, 12, 9), mat(fruitCols[(ix + 2) % fruitCols.length], { roughness: 0.52 }), -inner / 2 + 0.3 + ix * (inner / 3), 0.95, 0.02, { sy: 0.92 });
    }
    const price = signPlane(S.labels[side < 0 ? 0 : 1], 1.3, 0.38, {
      width: 256, height: 80, bg: '#fff7e6', fg: '#1f7a72', border: '#ffd75e', borderWidth: 8, radius: 14, fit: 0.86,
    });
    price.position.set(0, 1.26, 0.32);
    price.rotation.x = -0.3;
    bin.add(price);
  }

  // planters by the door
  for (const side of [-1, 1]) {
    const pot = new THREE.Group();
    add(pot, cylGeo(0.3, 0.22, 0.42, 14), mat(0xd9825a, { roughness: 0.85 }), 0, 0.21, 0);
    const leaf = mat(0x4fa65b, { roughness: 0.82 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(pot, sphereGeo(0.2, 10, 8), leaf, Math.cos(a) * 0.12, 0.56 + (i % 2) * 0.06, Math.sin(a) * 0.12, { sy: 0.8 });
    }
    [0xff6b7a, 0xffd75e, 0x58a6ff].forEach((c, i) => {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      add(pot, sphereGeo(0.11, 10, 8), mat(c, { roughness: 0.55 }), Math.cos(a) * 0.2, 0.76 + (i % 2) * 0.04, Math.sin(a) * 0.2, { sy: 0.65 });
    });
    pot.position.set(side * 1.85, 0.02, front + 0.75);
    pot.scale.setScalar(1.15);
    g.add(pot);
  }

  // ---------- rooftop topper: each shop gets its own landmark ----------
  const topper = new THREE.Group();
  topper.position.set(0, H + 0.42, 1.25);
  g.add(topper);
  if (S.topper === 'apple') {
    topper.position.y = H + 1.18;
    add(topper, sphereGeo(0.95, 22, 16), mat(0xef4354, { roughness: 0.35 }), 0, 0, 0, { sy: 0.92 });
    add(topper, cylGeo(0.07, 0.09, 0.5, 8), mat(0x6b4326, { roughness: 0.8 }), 0.03, 1.02, 0, { rz: 0.2 });
    add(topper, sphereGeo(0.36, 14, 10), mat(0x5eb85a, { roughness: 0.6 }), 0.42, 1.0, 0, { sx: 1.5, sy: 0.28, sz: 0.75, rz: 0.45 });
    add(topper, sphereGeo(0.86, 16, 10), mat(0xffffff, { roughness: 0.2, transparent: true, opacity: 0.12 }), -0.18, 0.2, 0.35, { sx: 0.65, sy: 0.55, sz: 0.5 });
  } else if (S.topper === 'cupcake') {
    const wrap = mat(0xf2a03d, { roughness: 0.55 });
    const wrapDark = mat(0xd9852c, { roughness: 0.6 });
    add(topper, cylGeo(0.78, 0.54, 1.02, 18), wrap, 0, 0.51, 0);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      add(topper, roundedBox(0.11, 0.92, 0.06, 0.025), wrapDark, Math.cos(a) * 0.67, 0.5, Math.sin(a) * 0.67, { ry: -a + Math.PI / 2, cast: false });
    }
    add(topper, cylGeo(0.86, 0.86, 0.2, 20), mat(0xf6cf8d, { roughness: 0.7 }), 0, 1.1, 0);
    const frostingA = mat(0xfff1dc, { roughness: 0.5 });
    const frostingB = mat(0xf58ca5, { roughness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      add(topper, sphereGeo(0.34, 14, 10), i % 2 ? frostingB : frostingA, Math.cos(a) * 0.42, 1.42, Math.sin(a) * 0.42, { sy: 0.82 });
    }
    add(topper, sphereGeo(0.46, 16, 12), frostingA, 0, 1.72, 0, { sy: 0.82 });
    add(topper, sphereGeo(0.2, 14, 10), mat(0xe23b4b, { roughness: 0.35 }), 0.04, 2.16, 0.05);
    add(topper, cylGeo(0.035, 0.045, 0.36, 8), mat(0x5b8a3c, { roughness: 0.7 }), 0.1, 2.44, 0.05, { rz: -0.35 });
    add(topper, sphereGeo(0.18, 12, 8), mat(0x62b85c, { roughness: 0.6 }), 0.34, 2.36, 0.05, { sx: 1.3, sy: 0.3, sz: 0.65, rz: 0.4 });
    [[-0.45, 1.88, 0.32, 0x58a6ff], [0.35, 1.93, 0.42, 0xffd75e], [0.55, 1.75, 0.15, 0x2fb7a6], [-0.2, 1.92, 0.5, 0xf0545b]].forEach(([x, y, z, col]) => {
      add(topper, sphereGeo(0.055, 8, 6), mat(col, { roughness: 0.5 }), x, y, z, { cast: false });
    });
  } else {
    // giant coffee cup with a curl of steam
    const cup = mat(0xfff7ea, { roughness: 0.38 });
    add(topper, cylGeo(1.02, 0.94, 0.16, 22), mat(pal.primary, { roughness: 0.55 }), 0, 0.08, 0);
    add(topper, cylGeo(0.7, 0.52, 0.95, 20), cup, 0, 0.63, 0);
    add(topper, cylGeo(0.74, 0.74, 0.13, 20), mat(pal.primary, { roughness: 0.55 }), 0, 0.64, 0);
    add(topper, cylGeo(0.65, 0.65, 0.06, 20), mat(0x6b3e24, { roughness: 0.55 }), 0, 1.12, 0);
    add(topper, new THREE.TorusGeometry(0.3, 0.085, 10, 18), cup, 0.7, 0.64, 0);
    // tiny heart on the cup
    add(topper, sphereGeo(0.13, 10, 8), mat(0xf0545b, { roughness: 0.5 }), -0.12, 0.68, 0.62, { sx: 1.1, sy: 0.9, sz: 0.35, cast: false });
    const steam = mat(0xffffff, { roughness: 0.9 });
    add(topper, sphereGeo(0.17, 10, 8), steam, -0.2, 1.48, 0, { sx: 0.7, sy: 1.3, sz: 0.7 });
    add(topper, sphereGeo(0.14, 10, 8), steam, 0.04, 1.82, 0.04, { sx: 0.7, sy: 1.3, sz: 0.7 });
    add(topper, sphereGeo(0.11, 10, 8), steam, -0.1, 2.1, 0, { sx: 0.7, sy: 1.2, sz: 0.7 });
  }

  return g;
}

/* ============================================================
   DELIVERY ZONE
   ============================================================ */
function buildZone(group, meta) {
  const Z = meta.zone;
  const zoneGroup = new THREE.Group();
  zoneGroup.position.set(Z.x, 0.08, Z.z);
  zoneGroup.visible = false;
  group.add(zoneGroup);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x42e08e, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  ringMat.userData.disposable = true;
  const ring = new THREE.Mesh(new THREE.RingGeometry(Z.radius - 0.34, Z.radius, 72), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  zoneGroup.add(ring);

  const innerMat = new THREE.MeshBasicMaterial({ color: 0x4de89b, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  innerMat.userData.disposable = true;
  const inner = new THREE.Mesh(new THREE.CircleGeometry(Z.radius - 0.36, 56), innerMat);
  inner.rotation.x = -Math.PI / 2;
  inner.renderOrder = 1;
  zoneGroup.add(inner);

  const dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  dashMat.userData.disposable = true;
  const dash = new THREE.Mesh(new THREE.RingGeometry(Z.radius - 0.92, Z.radius - 0.82, 56, 1, 0, Math.PI * 2), dashMat);
  dash.rotation.x = -Math.PI / 2;
  dash.position.y = 0.012;
  dash.renderOrder = 2;
  zoneGroup.add(dash);

  const beamMat = new THREE.MeshBasicMaterial({ color: 0x5ff0a0, transparent: true, opacity: 0.075, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  beamMat.userData.disposable = true;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(Z.radius - 0.4, Z.radius - 0.4, 6.5, 40, 1, true), beamMat);
  beam.position.y = 3.3;
  zoneGroup.add(beam);

  // floating arrow marker
  const marker = new THREE.Group();
  marker.position.y = 4.6;
  const markerMat = new THREE.MeshStandardMaterial({ color: 0x42e08e, emissive: 0x2bc97a, emissiveIntensity: 0.9, roughness: 0.36 });
  markerMat.userData.disposable = true;
  add(marker, coneGeo(0.46, 0.86, 18), markerMat, 0, 0, 0, { rx: Math.PI });
  add(marker, cylGeo(0.23, 0.23, 0.55, 14), markerMat, 0, 0.68, 0);
  const halo = glowSprite('rgba(100,255,175,0.8)', 4.4, 0.5);
  halo.position.y = 0.2;
  marker.add(halo);
  zoneGroup.add(marker);

  // DROP-OFF sign post beside each destination's drop-off ring
  const post = new THREE.Group();
  add(post, cylGeo(0.07, 0.09, 2.6, 10), mat(0x2d5260, { roughness: 0.6 }), 0, 1.3, 0);
  add(post, roundedBox(2.25, 0.8, 0.16, 0.12), mat(meta.palette.primary, { roughness: 0.72 }), 0, 2.28, 0);
  const sp = signPlane(meta.dropLabel, 1.9, 0.6, { width: 384, height: 120, bg: 'transparent', fg: '#fff6e4', radius: 0, fit: 0.9 });
  sp.position.set(0, 2.28, 0.095);
  post.add(sp);
  post.position.set(meta.post.x - Z.x, -0.04, meta.post.z - Z.z);
  post.rotation.y = meta.post.ry;
  zoneGroup.add(post);

  return {
    id: meta.id,
    zoneGroup, ring, inner, dash, beam, marker, ringMat, innerMat,
    update(dt, t) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
      ringMat.opacity = 0.72 + pulse * 0.25;
      innerMat.opacity = 0.09 + pulse * 0.09;
      const s = 1 + Math.sin(t * 3.2) * 0.025;
      ring.scale.set(s, s, 1);
      dash.rotation.z -= dt * 0.25;
      marker.position.y = 4.55 + Math.sin(t * 2.4) * 0.24;
      marker.rotation.y = Math.sin(t * 0.9) * 0.25;
      beamMat.opacity = 0.05 + pulse * 0.045;
    },
  };
}

/* ============================================================
   ASSEMBLE TOWN
   ============================================================ */
export function createTown() {
  const group = new THREE.Group();
  const backdrop = buildBackdrop(group);
  buildRoad(group);
  buildPlazaBase(group);

  // plaza corner lamps
  for (const s of [-1, 1]) {
    const lamp = makeLampPost();
    lamp.position.set(s * 20.6, 0.045, -89.9);
    lamp.rotation.y = Math.PI * (s > 0 ? -0.5 : 0.5) * 0.9;
    group.add(lamp);
  }

  // ---------- scattered town scenery along all three branch routes ----------
  // Every placed object is checked against every route centreline, so scenery
  // can never land on a road no matter how the branches curve past each other.
  function inPlazaOrDepot(x, z) {
    if (z < -84.5) return true; // store plaza and drop-off zones
    if (z > 13.0 && Math.abs(x) < 19) return true; // behind the depot camera zone
    if (Math.abs(x) < 16 && z > -13 && z < 15) return true; // depot yard + gate
    return false;
  }

  function minRoadDist(x, z) {
    let best = Infinity;
    for (const run of RUNS) {
      const samples = run.route.samples;
      for (let i = 0; i < samples.length; i++) {
        const sm = samples[i];
        const dx = x - sm.x;
        const dz = z - sm.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < best) best = d2;
      }
    }
    return Math.sqrt(best);
  }

  const ROAD_EDGE = ROAD.halfWidth + ROAD.shoulder;

  function footprintClear(x, z, ry, halfW, halfD, margin) {
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    const pts = [
      [0, 0], [halfW, halfD], [-halfW, halfD], [halfW, -halfD], [-halfW, -halfD],
      [halfW, 0], [-halfW, 0], [0, halfD], [0, -halfD],
    ];
    for (const [lx, lz] of pts) {
      const wx = x + lx * cos + lz * sin;
      const wz = z - lx * sin + lz * cos;
      if (inPlazaOrDepot(wx, wz)) return false;
      if (minRoadDist(wx, wz) < ROAD_EDGE + margin) return false;
    }
    return true;
  }

  // ---------- houses & shops along each branch ----------
  const houseSpecs = [
    { style: 'cottage', wall: 0xffe08a, roof: 0xe96459, w: 6.2, d: 5.2, h: 3.4, roofH: 2.0, door: 0x2f8f9d, flowerColors: [0xff6b7a, 0xffd75e, 0x58a6ff] },
    { style: 'shop', wall: 0xc9efe1, roof: 0xd94f47, w: 6.6, d: 5.2, h: 3.8, sign: 'BAKERY', signBg: 0xd8576b, awningColors: [0xf58ca5, 0xfff3dc], door: 0xd94f47, flowerColors: [0xf58ca5, 0xffffff, 0xffd75e] },
    { style: 'shop', wall: 0xffe1cc, roof: 0x2f7f8a, w: 6.6, d: 5.2, h: 3.8, sign: 'BLOOMS', signBg: 0x2f8f7c, awningColors: [0x3fae8b, 0xfff3dc], door: 0x2f8f7c, flowerColors: [0xff8fb1, 0xffd75e, 0xb07be8] },
    { style: 'cottage', wall: 0xd6e9ff, roof: 0x35557a, w: 6.0, d: 4.9, h: 3.5, roofH: 2.1, door: 0xef5a5a, flowerColors: [0xff6b7a, 0xffd75e, 0xffffff] },
    { style: 'shop', wall: 0xe9d6ff, roof: 0xf2a03d, w: 6.6, d: 5.2, h: 3.8, sign: 'BOOKS', signBg: 0x6f63cc, awningColors: [0x7b6cd9, 0xfff3dc], door: 0x6f63cc, flowerColors: [0x58a6ff, 0xffd75e, 0xf58ca5] },
    { style: 'cottage', wall: 0xfff1d6, roof: 0xc26a3a, w: 6.0, d: 5.0, h: 3.6, roofH: 2.2, door: 0x2f8f9d, flowerColors: [0xff9f43, 0xffd75e, 0xff6b7a] },
    { style: 'cottage', wall: 0xd8f0b8, roof: 0x4c9a6a, w: 5.8, d: 4.8, h: 3.4, roofH: 1.9, door: 0xf29b3d, flowerColors: [0xff8fb1, 0xffffff, 0xffd75e] },
    { style: 'shop', wall: 0xffdbe6, roof: 0xb84b6c, w: 6.4, d: 5.0, h: 3.7, sign: 'GELATO', signBg: 0xe26a8a, awningColors: [0xf58ca5, 0xfff3dc], door: 0xc9506f, flowerColors: [0xffffff, 0xffd75e, 0x58a6ff] },
    { style: 'cottage', wall: 0xfff0c2, roof: 0x7f5aa8, w: 6.0, d: 4.9, h: 3.5, roofH: 2.0, door: 0x6f63cc, flowerColors: [0xb07be8, 0xffd75e, 0xffffff] },
    { style: 'shop', wall: 0xd4f1f7, roof: 0x3f7fa8, w: 6.6, d: 5.2, h: 3.8, sign: 'TOYS', signBg: 0x3f8fb0, awningColors: [0x5cc0d6, 0xfff3dc], door: 0x3f7fa8, flowerColors: [0xff6b7a, 0xffd75e, 0x58a6ff] },
    { style: 'cottage', wall: 0xffdfc2, roof: 0xa44f3f, w: 5.8, d: 4.8, h: 3.4, roofH: 2.0, door: 0x2f8f9d, flowerColors: [0xff9f43, 0xffffff, 0xff6b7a] },
    { style: 'shop', wall: 0xe8dcff, roof: 0x6f63cc, w: 6.4, d: 5.0, h: 3.7, sign: 'TEA ROOM', signBg: 0x6f7fcc, awningColors: [0x8b9bea, 0xfff3dc], door: 0x5d6ec4, flowerColors: [0xff8fb1, 0xffd75e, 0xffffff] },
  ];
  const occupied = [];
  let houseIndex = 0;
  for (const run of RUNS) {
    let placed = 0;
    const endS = run.route.length - 27;
    for (let s = FORK_S + 15; s <= endS && placed < 4; s += 11.5) {
      const spec = houseSpecs[houseIndex % houseSpecs.length];
      const sides = placed % 2 === 0 ? [1, -1] : [-1, 1];
      for (const side of sides) {
        const sm = sampleRoute(run.route, s);
        const lateral = ROAD_EDGE + 2.7 + spec.d / 2;
        const px = sm.x + sm.rx * (side * lateral);
        const pz = sm.z + sm.rz * (side * lateral);
        const ry = Math.atan2(-side * sm.rx, -side * sm.rz);
        if (!footprintClear(px, pz, ry, spec.w / 2 + 0.7, spec.d / 2 + 1.6, 0.6)) continue;
        const radius = Math.hypot(spec.w / 2 + 0.7, spec.d / 2 + 1.4);
        let clash = false;
        for (const o of occupied) {
          if (Math.hypot(px - o.x, pz - o.z) < radius + o.r + 0.3) { clash = true; break; }
        }
        if (clash) continue;
        const house = buildHouse(spec);
        house.position.set(px, 0.035, pz);
        house.rotation.y = ry;
        group.add(house);
        occupied.push({ x: px, z: pz, r: radius });
        houseIndex++;
        placed++;
        break;
      }
    }
  }

  // ---------- street lamps along the trunk and each branch ----------
  function placeLamp(route, s, side) {
    const sm = sampleRoute(route, s);
    const lat = side * (ROAD_EDGE + 0.75);
    const x = sm.x + sm.rx * lat;
    const z = sm.z + sm.rz * lat;
    if (inPlazaOrDepot(x, z)) return false;
    if (minRoadDist(x, z) < ROAD_EDGE + 0.45) return false;
    if (occupied.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 0.6)) return false;
    const lamp = makeLampPost();
    lamp.position.set(x, 0.04, z);
    lamp.rotation.y = Math.atan2(-side * sm.rx, -side * sm.rz);
    group.add(lamp);
    return true;
  }
  placeLamp(SHARED_ROUTE, 10.5, -1);
  placeLamp(SHARED_ROUTE, 20.5, 1);
  for (const run of RUNS) {
    let side = run.index % 2 === 0 ? -1 : 1;
    for (let s = FORK_S + 17; s < run.route.length - 24; s += 18.5) {
      if (placeLamp(run.route, s, side)) side = -side;
      else if (placeLamp(run.route, s, -side)) side = side;
    }
  }

  // ---------- trees ----------
  const rng = seeded(4242);
  const treeSpots = [];
  let treeIdx = 0;
  for (const run of RUNS) {
    for (let s = FORK_S + 11; s < run.route.length - 21; s += 4.6) {
      for (const side of [-1, 1]) {
        if (rng() < 0.24) continue;
        const jitterS = s + (rng() - 0.5) * 2.2;
        const latAbs = 9.0 + rng() * 6.0;
        const sm = sampleRoute(run.route, jitterS);
        const x = sm.x + sm.rx * (side * latAbs);
        const z = sm.z + sm.rz * (side * latAbs);
        if (inPlazaOrDepot(x, z)) continue;
        if (minRoadDist(x, z) < ROAD_EDGE + 1.8) continue;
        if (occupied.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 1.6)) continue;
        if (treeSpots.some((t) => Math.hypot(x - t.x, z - t.z) < 3.4)) continue;
        treeSpots.push({ x, z });
        const tree = treeIdx % 3 === 0
          ? makePineTree(0.85 + rng() * 0.4)
          : makeRoundTree(0.85 + rng() * 0.4, treeIdx);
        tree.position.set(x, 0, z);
        tree.rotation.y = rng() * Math.PI * 2;
        group.add(tree);
        treeIdx++;
      }
    }
  }
  // a few hand-placed hero trees near the depot and the plaza corners
  const heroTrees = [
    [-9.5, 15.8, 1.1, 'round'], [9.5, 16.2, 1.0, 'pine'], [15.8, 12.5, 1.15, 'round'],
    [15.5, -11.5, 1.0, 'round'], [-15.0, -11.8, 1.1, 'pine'], [-15.5, 3.5, 1.0, 'round'],
    [-22.5, -90.7, 1.05, 'round'], [22.5, -90.7, 1.1, 'pine'], [-22.4, -104.4, 1.0, 'pine'], [22.4, -104.4, 1.05, 'round'],
  ];
  for (const [x, z, sc, type] of heroTrees) {
    const t = type === 'pine' ? makePineTree(sc) : makeRoundTree(sc, treeIdx++);
    t.position.set(x, 0, z);
    group.add(t);
  }

  // ---------- bushes + flower patches along all branch roads ----------
  const bushGreens = [0x5aaa5a, 0x6dbb62, 0x4f9f5a];
  for (const run of RUNS) {
    let side = run.index % 2 === 0 ? 1 : -1;
    for (let s = FORK_S + 12; s < run.route.length - 22; s += 13.5) {
      const sm = sampleRoute(run.route, s);
      const lat = side * (ROAD_EDGE + 0.65 + rng() * 0.5);
      const x = sm.x + sm.rx * lat;
      const z = sm.z + sm.rz * lat;
      side = -side;
      if (inPlazaOrDepot(x, z)) continue;
      if (minRoadDist(x, z) < ROAD_EDGE + 0.35) continue;
      if (occupied.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 0.8)) continue;
      for (let i = 0; i < 3; i++) {
        const bx = x + sm.tx * (i - 1) * 0.7 + (rng() - 0.5) * 0.4;
        const bz = z + sm.tz * (i - 1) * 0.7 + (rng() - 0.5) * 0.4;
        if (minRoadDist(bx, bz) < ROAD_EDGE + 0.2) continue;
        add(group, sphereGeo(0.55 + rng() * 0.25, 12, 9), mat(bushGreens[i % 3], { roughness: 0.86 }), bx, 0.38, bz, { sy: 0.78 });
      }
    }
  }
  const flowerCols = [0xff6b7a, 0xffd75e, 0xffffff, 0xff9f43, 0xb07be8, 0x58a6ff];
  for (const run of RUNS) {
    for (let i = 0; i < 10; i++) {
      const s = FORK_S + 10 + rng() * (run.route.length - FORK_S - 34);
      const side = rng() > 0.5 ? 1 : -1;
      const lat = side * (ROAD_EDGE + 0.45 + rng() * 2.2);
      const sm = sampleRoute(run.route, s);
      const x = sm.x + sm.rx * lat;
      const z = sm.z + sm.rz * lat;
      if (inPlazaOrDepot(x, z)) continue;
      if (minRoadDist(x, z) < ROAD_EDGE + 0.35) continue;
      if (occupied.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 0.5)) continue;
      const patch = makeFlowerPatch(rng, flowerCols);
      patch.position.set(x, 0.0, z);
      group.add(patch);
    }
  }
  // flowers around the outer plaza corners
  for (const [x, z] of [[-20.6, -92.4], [20.6, -92.4], [-20.6, -102.9], [20.6, -102.9]]) {
    const patch = makeFlowerPatch(rng, flowerCols);
    patch.position.set(x, 0.02, z);
    patch.scale.setScalar(1.25);
    group.add(patch);
  }

  // ---------- the three destination storefronts ----------
  for (const run of RUNS) buildStore(group, run);

  // ---------- pulsing drop-off zones (one visible per active run) ----------
  const zones = {};
  for (const run of RUNS) {
    const z = buildZone(group, run);
    markDynamic(z.zoneGroup);
    zones[run.id] = z;
  }
  let activeZoneId = RUNS[0].id;
  zones[activeZoneId].zoneGroup.visible = true;

  // ---------- bake all the static scenery; keep sky, clouds & zones live ----------
  markDynamic(backdrop.skyGroup);
  for (const c of backdrop.clouds) markDynamic(c);
  bakeStatic(group);

  return {
    group,
    zones,
    get zone() { return zones[activeZoneId]; },
    setDestination(run) {
      activeZoneId = run.id;
      for (const id of Object.keys(zones)) zones[id].zoneGroup.visible = id === activeZoneId;
    },
    backdrop,
    update(dt, t, cameraPos) {
      backdrop.update(dt, cameraPos);
      zones[activeZoneId].update(dt, t);
    },
  };
}
