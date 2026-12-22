// celestial.js — mesh factory: sun, planets, moons, comet nucleus, asteroid belt,
// comet tails, orbit lines (ARCHITECTURE.md §celestial). Recipes from docs/research/threejs.md.
import * as THREE from 'three';
import { surfaceTexture, ringsTexture } from './procedural.js';
import { helioUnits, exagRatio, bodyRadiusAt, SCALE_STATE } from './data/scale.js';
import { BODY_TEXTURES, EARTH_NORMAL_URL, EARTH_CLOUDS_URL,
         loadBodyTexture, loadNormalTexture, loadCloudTexture } from './textures.js';

const DEG = Math.PI / 180;

// Rotation periods (days, negative = retrograde) and obliquities to the
// ecliptic (degrees). Bodies absent from a table don't spin / don't tilt.
const SPIN_PERIOD_DAYS = {
  sun: 25.4, mercury: 58.6, venus: -243, earth: 1, mars: 1.03,
  jupiter: 0.41, saturn: 0.45, uranus: -0.72, neptune: 0.67,
  pluto: 6.4, ceres: 0.38, moon: 27.3, phobos: 0.32, deimos: 1.26,
  io: 1.77, europa: 3.55, ganymede: 7.15, callisto: 16.7, titan: 15.9,
  enceladus: 1.37, triton: -5.88, rhea: 4.5, mimas: 0.94, umbriel: 4.1,
  'comet-halley': 0.22, 'comet-67p': 0.52, 'comet-hale-bopp': 0.38,
};
const AXIAL_TILT_DEG = {
  sun: 7.25, mercury: 0.03, venus: 177.4, earth: 23.44, mars: 25.19,
  jupiter: 3.13, saturn: 26.73, uranus: 97.77, neptune: 28.32,
  pluto: 122.53, ceres: 4, moon: 6.68,
};

// ---------- shared helpers ---------------------------------------------------

// Async real-texture upgrade: the mesh is created with the procedural map and
// swapped in place once the real one arrives. Offline/timeout → null → stays
// procedural (quality bar unchanged). Never throws.
function upgradeSurface(mesh, url, apply) {
  if (!url) return;
  loadBodyTexture(url).then((tex) => {
    if (!tex) return;
    apply(mesh.material, tex);
    mesh.material.needsUpdate = true;
  });
}

function upgradeMap(mesh, url) {
  upgradeSurface(mesh, url, (mat, tex) => {
    if (mat.map && mat.map !== tex) mat.map.dispose();
    mat.map = tex;
  });
}

// Earth extras: normal-map relief + a slowly drifting cloud shell. The cloud
// mesh rides inside the earth's spinGroup (inherits axial spin) and adds its
// own drift on top. main.js should call outer.userData.updateClouds?.(dtSeconds)
// each frame; without it the clouds still spin with the planet.
function attachEarthExtras(outer, spinGroup, surface, r) {
  loadNormalTexture(EARTH_NORMAL_URL).then((tex) => {
    if (!tex) return;
    surface.material.normalMap = tex;
    surface.material.needsUpdate = true;
  });
  loadCloudTexture(EARTH_CLOUDS_URL).then((tex) => {
    if (!tex) return;
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.015, 64, 32),
      new THREE.MeshStandardMaterial({
        map: tex, // white RGB + alpha channel = cloud coverage
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        roughness: 1,
        metalness: 0,
      }),
    );
    clouds.name = 'earth-clouds';
    spinGroup.add(clouds);
    outer.userData.clouds = clouds;
    outer.userData.updateClouds = (dt) => { clouds.rotation.y += 0.006 * dt; };
  });
}

// Atmosphere/corona glow — back-side additive Fresnel shell (threejs.md §6).
function makeGlowShell(radius, color, power = 3.0, strength = 1.05) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uPower: { value: power },
      uStrength: { value: strength },
    },
    vertexShader: /* glsl */`
      varying vec3 vNormal;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uStrength;
      varying vec3 vNormal;
      void main() {
        // max(,0): pow() of a negative base is NaN, which smears black
        // fragments across the framebuffer when the Sun sits at screen edge
        float intensity = pow(max(uStrength - abs(vNormal.z), 0.0), uPower);
        gl_FragColor = vec4(uColor, 1.0) * intensity;
      }`,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius * 1.03, 32, 32), mat);
}

// Additive radial-gradient sprite so the Sun glows at any distance (§7).
function makeGlowSprite(radius) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,220,150,0.6)');
  grad.addColorStop(0.25, 'rgba(255,170,60,0.22)');
  grad.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  }));
  sprite.scale.setScalar(radius * 2.2);
  return sprite;
}

// Saturn's rings — RingGeometry with radial UV remap so ringsTexture bands run
// inner→outer (§8). Lives in the caller's tilted frame, laid flat via rotation.x.
function makeRings(radius, palette) {
  const inner = radius * 1.11, outer = radius * 2.27;
  const geo = new THREE.RingGeometry(inner, outer, 128, 1);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    uv.setXY(i, (v.length() - inner) / (outer - inner), 0.5); // u = radial fraction
  }
  const mat = new THREE.MeshBasicMaterial({
    map: ringsTexture(palette),
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(geo, mat);
  ring.rotation.x = -Math.PI / 2; // RingGeometry is generated in the XY plane
  return ring;
}

// ---------- createBodyMesh ----------------------------------------------------

export function createBodyMesh(body) {
  // Outer group: main.js sets its position (groups sit at scene root, so
  // position == world). Glow shells, markers and comet tails attach here and
  // never spin. tiltGroup carries the fixed obliquity (about Z); spinGroup's
  // rotation.y is animated via group.userData.rotate.
  const group = new THREE.Group();
  group.userData.body = body;
  const r = body.displayRadius;
  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = (AXIAL_TILT_DEG[body.id] ?? 0) * DEG;
  const spinGroup = new THREE.Group();
  tiltGroup.add(spinGroup);
  group.add(tiltGroup);
  group.userData.spinFrame = spinGroup; // landing parents the camera here so the surface stays still beneath it
  group.userData.tiltGroup = tiltGroup;
  group.userData.buildRadius = r; // geometry radius baked at creation (applyBodyScale rescales)
  // Invisible pick proxy (radius 1; main.js floors its scale to a screen-space
  // minimum each frame). three.js Raycaster intersects invisible objects, so
  // true-scale bodies stay clickable.
  const pickProxy = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial());
  pickProxy.visible = false;
  pickProxy.userData.isPickProxy = true;
  group.add(pickProxy);
  group.userData.pickProxy = pickProxy;

  const period = SPIN_PERIOD_DAYS[body.id];
  if (period) {
    const omega = (2 * Math.PI) / period;
    group.userData.rotate = (dDays) => {
      // True ω = 2π/period (sign preserved for retrograde); no comfort cap —
      // the user controls apparent spin speed with the time-scale slider.
      spinGroup.rotation.y += omega * dDays;
    };
  }

  if (body.kind === 'sun') {
    // Unlit Basic material; color > 1 = HDR so the bloom pass picks it up (§7).
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(r, 128, 64),
      new THREE.MeshBasicMaterial({
        map: surfaceTexture(body),
        color: new THREE.Color(1.35, 1.25, 1.05),
      }),
    );
    upgradeMap(core, BODY_TEXTURES[body.id]); // real photosphere granulation when online
    spinGroup.add(core);
    tiltGroup.add(makeGlowShell(r, 0xffaa33, 2.5, 0.75)); // corona rim
    tiltGroup.add(makeGlowSprite(r));                     // distance-independent glow
    return group;
  }

  if (body.kind === 'comet') {
    // Rubble pile: a cluster of small irregular rocks held together, all
    // riding in spinGroup so the aggregate spins as one. Silhouette extent
    // stays ≈ the old nucleus (~r) so tails/collision/markers are unchanged.
    const mat = new THREE.MeshStandardMaterial({
      color: body.palette?.base ?? 0x4a453f,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });
    const rockCount = 10 + Math.floor(Math.random() * 7); // 10–16 rocks per comet
    for (let k = 0; k < rockCount; k++) {
      const rockR = r * (0.22 + Math.random() * 0.23);
      const geo = new THREE.IcosahedronGeometry(rockR, 1);
      // Position-hashed jitter: duplicated (non-indexed) vertices move together
      // so faces never tear apart (same trick as the belt rocks below).
      const p = geo.attributes.position;
      const scales = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
        let s = scales.get(key);
        if (s === undefined) { s = 0.75 + Math.random() * 0.5; scales.set(key, s); }
        p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
      }
      geo.computeVertexNormals();
      const rock = new THREE.Mesh(geo, mat);
      // Uniform random direction, distance ≤ 0.65·r; worst-case extent
      // 0.65r + 0.45r·1.3 ≈ 1.24r ≈ the old nucleus's 1.25r.
      const u = Math.random() * 2 - 1, ph = Math.random() * Math.PI * 2;
      const sq = Math.sqrt(1 - u * u);
      rock.position.set(sq * Math.cos(ph), u, sq * Math.sin(ph))
        .multiplyScalar(Math.random() * 0.65 * r);
      rock.rotation.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      rock.scale.set(1, 0.8 + Math.random() * 0.4, 0.8 + Math.random() * 0.4); // slight non-uniform squash
      spinGroup.add(rock);
    }
    return group;
  }

  // rocky / gas / ice / dwarf / moonBig / moon / moonlet
  const big = ['sun', 'gas', 'ice', 'rocky', 'moonBig'].includes(body.kind);
  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(r, big ? 128 : 48, big ? 64 : 24),
    new THREE.MeshStandardMaterial({
      map: surfaceTexture(body),
      roughness: 0.95,
      metalness: 0,
    }),
  );
  upgradeMap(surface, BODY_TEXTURES[body.id]);
  if (body.id === 'earth') attachEarthExtras(group, spinGroup, surface, r);
  spinGroup.add(surface);
  // Planet rings belong to the equatorial plane → tiltGroup, not spinGroup.
  if (body.id === 'saturn') tiltGroup.add(makeRings(r, body.palette));

  if (body.palette?.atmo) {
    tiltGroup.add(makeGlowShell(r, body.palette.atmo));
  }
  return group;
}

// Rescale a body's visual mesh (tiltGroup and everything inside it) to radius r.
// Render-only: physics displayRadius is untouched.
export function applyBodyVisualScale(body, r) {
  const g = body.group;
  if (!g) return;
  g.userData.tiltGroup.scale.setScalar(r / g.userData.buildRadius);
}

// Rescale a body's visual mesh to its current displayRadius. Called by main.js applyExaggeration.
export function applyBodyScale(body) { applyBodyVisualScale(body, body.displayRadius); }

// ---------- createAsteroidBelt -------------------------------------------------

export function createAsteroidBelt(count = 2500) {
  const inner = helioUnits(2.2), outer = helioUnits(3.2);
  const rockR = 0.3;

  // Lumpy dodecahedron silhouette. Jitter is position-hashed so duplicated
  // (non-indexed) vertices move together — no cracks between faces.
  const geo = new THREE.DodecahedronGeometry(rockR, 1);
  const p = geo.attributes.position;
  const keys = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let s = keys.get(key);
    if (s === undefined) { s = 0.7 + Math.random() * 0.6; keys.set(key, s); }
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ color: 0x9a8f84, roughness: 1, metalness: 0 });
  const belt = new THREE.InstancedMesh(geo, mat, count);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sv = new THREE.Vector3(), color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = inner + Math.random() * (outer - inner);
    const y = (Math.random() + Math.random() - 1) * 2.4; // triangular, thin mid-plane
    v.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    e.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    q.setFromEuler(e);
    const s = 0.25 + Math.random() * 1.1;
    sv.set(s, s * (0.6 + Math.random() * 0.8), s);
    m.compose(v, q, sv);
    belt.setMatrixAt(i, m);
    color.setHSL(0.08, 0.12 + Math.random() * 0.1, 0.3 + Math.random() * 0.3);
    belt.setColorAt(i, color);
  }
  belt.instanceMatrix.needsUpdate = true;
  if (belt.instanceColor) belt.instanceColor.needsUpdate = true;

  // Instances span `outer`; grow the bounding sphere so frustum culling is correct.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), outer + rockR * 1.5);

  const group = new THREE.Group();
  group.name = 'asteroid-belt';
  group.add(belt);
  group.userData.spin = (2 * Math.PI) / 1600; // radians per sim-day (matches main.js drift)
  group.userData.belt = belt;
  belt.userData.setRockScale = (k) => belt.geometry.scale(k, k, k); // main.js rescales rocks by k(s)
  return group;
}

// ---------- createCometTail ----------------------------------------------------

const _tmpB = new THREE.Vector3();
const _tmpO = new THREE.Vector3();
const _tmpD = new THREE.Vector3();
const _tmpTip = new THREE.Vector3();
const _tmpSun = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();

// Soft round dot so tail points read as gas puffs, not hard squares up close.
function makeSoftDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export function createCometTail(body, count = 450) {
  let maxLen = 20; // game units at full activity; setExaggeration rescales with the nucleus size

  const pos = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0x9fd8ff,
    size: 0.7,
    sizeAttenuation: true,
    map: makeSoftDotTexture(),
    transparent: true,
    opacity: 0.15,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.name = `tail-${body.id}`;
  points.frustumCulled = false; // points stream far from the object origin

  // Precomputed per-point profile so the tail doesn't shimmer between frames.
  const tArr = new Float32Array(count);
  const spread = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    tArr[i] = Math.pow(i / count, 1.0); // linear density; additive stacking was blowing out
    spread[i * 3] = Math.random() - 0.5;
    spread[i * 3 + 1] = Math.random() - 0.5;
    spread[i * 3 + 2] = Math.random() - 0.5;
  }

  // Fill the buffer in the tail's LOCAL frame; works whatever the parent is
  // (as a child of the spinning comet group, the local-frame math corrects spin).
  function fill(cometWorldPos, sunPos) {
    const dir = _tmpD.copy(cometWorldPos).sub(sunPos);
    if (dir.lengthSq() < 1e-9) dir.set(1, 0, 0);
    dir.normalize();
    const dist = cometWorldPos.distanceTo(sunPos);
    const activity = THREE.MathUtils.clamp(100 / Math.max(dist, 20), 0.25, 1);

    points.updateWorldMatrix(true, false);
    const o = _tmpO.copy(cometWorldPos);
    points.worldToLocal(o);                                // local origin
    // world → local direction: rotation-only inverse (no scale anywhere here)
    _tmpQ.setFromRotationMatrix(points.matrixWorld).invert();
    const tip = _tmpTip.copy(dir).applyQuaternion(_tmpQ);  // unit anti-sun, local

    for (let i = 0; i < count; i++) {
      const t = tArr[i];
      const len = t * maxLen * activity;
      const sp = t * maxLen * 0.15;
      pos[i * 3] = o.x + tip.x * len + spread[i * 3] * sp;
      pos[i * 3 + 1] = o.y + tip.y * len + spread[i * 3 + 1] * sp;
      pos[i * 3 + 2] = o.z + tip.z * len + spread[i * 3 + 2] * sp;
    }
    geo.attributes.position.needsUpdate = true;
    mat.opacity = 0.15 * activity;
  }

  points.userData.body = body;
  points.userData.source = null; // createAllBodies sets () => comet world position
  // main.js calls this when the exaggeration slider moves: tail length scales
  // with sqrt of the nucleus's radius factor vs its baked build size.
  points.userData.setExaggeration = () => {
    maxLen = 20 * Math.sqrt(Math.pow(exagRatio(body), SCALE_STATE.s - 1));
  };
  // main.js calls this each frame with the Sun's world position.
  points.userData.aimAtSun = (sunPos) => {
    const c = points.userData.source
      ? points.userData.source(_tmpB)
      : points.getWorldPosition(_tmpB);
    fill(c, sunPos);
  };
  // Fallback signature (Sun at origin) per the consumer contract.
  points.update = (cometWorldPos) => fill(cometWorldPos, _tmpSun.set(0, 0, 0));
  return points;
}

// ---------- createOrbitLine ----------------------------------------------------

function linePositions(el, N) {
  const { a, e } = el;
  const inc = el.iDeg * DEG, node = el.nodeDeg * DEG, peri = el.periDeg * DEG;
  const ci = Math.cos(inc), si = Math.sin(inc);
  const cO = Math.cos(node), sO = Math.sin(node);
  // Local copy of the conic formula (orbits.md §1) with the same
  // Ω/i/ω rotation and the ecliptic→three.js (x, z, -y) swap, so the line
  // matches what orbits.js propagate() draws the body along.
  const pts = new Float32Array((N + 1) * 3);
  for (let k = 0; k <= N; k++) {
    const nu = (k / N) * Math.PI * 2;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(nu));
    const u = peri + nu;
    const cu = Math.cos(u), su = Math.sin(u);
    pts[k * 3] = r * (cO * cu - sO * su * ci);
    pts[k * 3 + 1] = r * (su * si);
    pts[k * 3 + 2] = -r * (sO * cu + cO * su * ci);
  }
  return pts;
}

export function createOrbitLine(body) {
  const el = body.orbit;
  if (!el) return null;
  const isMoon = body.type === 'moon';
  // chord sagitta of the polyline scales with r·(2π/N)²: at Pluto's 3764u radius
  // 2048 segments cut 0.005u ≈ 8 Pluto radii inside the true ellipse — visible gap
  // up close. N from a 2%-of-true-radius sagitta budget, capped for sanity.
  const N = isMoon ? 512
    : Math.min(65536, Math.max(2048, Math.ceil(5 * Math.PI * Math.sqrt(el.a / Math.max(bodyRadiusAt(body, 0), 1e-6)))));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(linePositions(el, N), 3));
  const mat = new THREE.LineBasicMaterial({
    color: isMoon ? 0x4a5680 : 0x5a6db0, // brightened for system-scale visibility
    transparent: true,
    opacity: isMoon ? 0.45 : 0.6,        // still under any bloom threshold (≤1.0)
    depthWrite: false,
  });
  const line = new THREE.LineLoop(geo, mat);
  line.name = `orbit-${body.id}`;
  line.userData.body = body;
  line.userData.isMoon = isMoon;
  line.userData.parentId = body.parent ?? null;
  line.userData.N = N;
  return line;
}

// Rebuild one orbit line's geometry from the body's current orbit fields
// (moon orbit.a moves with the exaggeration slider; planet lines are static).
export function applyOrbitLine(body) {
  const line = body.orbitLine;
  if (!line || !body.orbit) return;
  line.geometry.dispose();
  line.geometry.setAttribute('position', new THREE.BufferAttribute(linePositions(body.orbit, line.userData.N), 3));
  line.geometry.boundingSphere = null; // recompute for frustum culling
}

// ---------- createAllBodies ----------------------------------------------------

/**
 * Build every body's mesh, comet tails, orbit lines, and the asteroid belt.
 * @returns {{ groups: Map<string, THREE.Group>,
 *             extras: { belt: THREE.Group, tails: Map<string, THREE.Points>,
 *                       orbitLines: THREE.Group, markers: Map<string, THREE.Sprite> } }}
 *
 * Integration notes for main.js:
 *  - tails are children of their comet groups and self-orient via
 *    tail.userData.aimAtSun(sunPos) — no scene.add needed.
 *  - belt is pre-parented to the Sun's group so it renders without extra wiring.
 *  - scene.add(extras.orbitLines) once; moon orbit lines are parent-relative and
 *    need extras.orbitLines.userData.sync(getPositionFn) each frame after body
 *    positions update (planet/dwarf/comet lines stay at the origin).
 */
export function createAllBodies(bodies, BODY_MAP) {
  const groups = new Map();
  const tails = new Map();
  const markers = new Map();
  const orbitLines = new THREE.Group();
  orbitLines.name = 'orbit-lines';
  const moonLines = [];
  const sunWorld = new THREE.Vector3();

  for (const body of bodies) {
    const group = createBodyMesh(body);
    groups.set(body.id, group);
    body.group = group; // applyBodyScale handle

    if (body.kind === 'comet') {
      const tail = createCometTail(body);
      tail.userData.source = (out) => group.getWorldPosition(out ?? sunWorld);
      group.add(tail);
      tails.set(body.id, tail);
    }

    // distant "blip" so outer planets are findable across the system (main.js toggles visibility)
    const markerColor = body.type === 'star' ? 0xffcc55
      : body.type === 'comet' ? 0x77ddee
      : body.type === 'moon' ? 0x99aabb : 0x88aaff;
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({
      color: markerColor, sizeAttenuation: false, transparent: true,
      opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    marker.scale.setScalar(0.006);
    marker.visible = false;
    group.add(marker);
    markers.set(body.id, marker);

    const line = createOrbitLine(body);
    if (line) {
      if (line.userData.isMoon) moonLines.push(line);
      orbitLines.add(line);
      body.orbitLine = line; // applyOrbitLine rebuild target
    }
  }

  const belt = createAsteroidBelt();
  const sun = BODY_MAP?.sun ?? bodies.find((b) => b.type === 'star');
  if (sun && groups.has(sun.id)) groups.get(sun.id).add(belt);

  // Moon orbit lines are drawn relative to their parent planet; sync moves them
  // to the parent's current position (groups sit at scene root, so position==world).
  orbitLines.userData.sync = (getPositionFn) => {
    for (const line of moonLines) {
      const parent = groups.get(line.userData.parentId);
      if (!parent) continue;
      if (getPositionFn) line.position.copy(getPositionFn(parent.userData.body.id));
      else line.position.copy(parent.position);
    }
  };

  return { groups, extras: { belt, tails, orbitLines, markers } };
}