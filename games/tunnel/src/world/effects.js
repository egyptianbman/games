import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Speed-line streaks, ring pass bursts and crash particles. Everything here is
// pooled at construction; the update path only rewrites buffer contents and
// scalar uniforms, so the steady state allocates nothing.

const BURST_POOL = 6;
const CRASH_POOL = 3;

// module-scope scratch — update() must not allocate
const _q = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _negZ = new THREE.Vector3(0, 0, -1);

// PointsMaterial with no map renders hard squares; a soft radial sprite turns
// the same particles into round embers.
function makeSparkTexture() {
  const size = 64;
  const c = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createEffects(scene) {
  const slCfg = CONFIG.effects.speedLines;
  const pbCfg = CONFIG.effects.passBurst;
  const crCfg = CONFIG.effects.crash;

  // ---------------------------------------------------------- speed lines

  const slPos = new Float32Array(slCfg.count * 6);
  const slX = new Float32Array(slCfg.count);
  const slY = new Float32Array(slCfg.count);
  const slZ = new Float32Array(slCfg.count);
  const slLenF = new Float32Array(slCfg.count);

  for (let i = 0; i < slCfg.count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = slCfg.radiusMin + (slCfg.radiusMax - slCfg.radiusMin) * Math.random();
    slX[i] = Math.cos(a) * r;
    slY[i] = Math.sin(a) * r;
    // Spread along the travel axis: ahead of the ship, around it, and a little
    // behind, so the streaks wash past the chase camera.
    slZ[i] = -260 + Math.random() * 320;
    slLenF[i] = 0.35 + 0.65 * Math.random();
  }

  const slGeometry = new THREE.BufferGeometry();
  const slAttribute = new THREE.BufferAttribute(slPos, 3);
  slAttribute.setUsage(THREE.DynamicDrawUsage);
  slGeometry.setAttribute('position', slAttribute);

  const slMaterial = new THREE.LineBasicMaterial({
    color: slCfg.color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const speedLines = new THREE.LineSegments(slGeometry, slMaterial);
  speedLines.frustumCulled = false;
  speedLines.visible = false;
  scene.add(speedLines);

  let linesOverride = true;
  let linesOn = false;

  // Speed maps 0 -> minSpeed, 1 -> boosted cruise, so menu speed (150) reads
  // as a faint wash and boost screams.
  const boostSpeed = CONFIG.ship.baseSpeed * CONFIG.ship.boostMultiplier;

  // ------------------------------------------------------------ pass bursts

  const burstGeometry = new THREE.RingGeometry(0.86, 1, 64);
  const bursts = [];
  for (let i = 0; i < BURST_POOL; i++) {
    const material = new THREE.MeshBasicMaterial({
      color: pbCfg.color,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(burstGeometry, material);
    mesh.visible = false;
    scene.add(mesh);
    bursts.push({ mesh, material, age: 0, radius: 1, active: false });
  }
  let burstCursor = 0;
  let burstCount = 0;

  // -------------------------------------------------------- crash particles

  const crashGeometries = [];
  const crashes = [];
  const sparkTexture = makeSparkTexture();

  for (let i = 0; i < CRASH_POOL; i++) {
    const dirs = new Float32Array(crCfg.particleCount * 3);
    const vels = new Float32Array(crCfg.particleCount * 3);
    for (let p = 0; p < crCfg.particleCount; p++) {
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      dirs[p * 3] = s * Math.cos(phi);
      dirs[p * 3 + 1] = u;
      dirs[p * 3 + 2] = s * Math.sin(phi);
    }

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(new Float32Array(crCfg.particleCount * 3), 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', posAttr);
    geometry.setDrawRange(0, 0);
    crashGeometries.push(geometry);

    const material = new THREE.PointsMaterial({
      color: crCfg.color,
      map: sparkTexture,
      size: 1.1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.visible = false;
    points.frustumCulled = false;
    scene.add(points);
    crashes.push({ points, geometry, material, dirs, vels, age: 0, count: 0, active: false });
  }
  let crashCursor = 0;
  let crashCount = 0;

  // ------------------------------------------------------------- public API

  function passBurst(ring, tier) {
    let b = null;
    for (let i = 0; i < BURST_POOL; i++) {
      const candidate = bursts[burstCursor];
      burstCursor = (burstCursor + 1) % BURST_POOL;
      if (!candidate.active) { b = candidate; break; }
    }
    if (!b) { b = bursts[burstCursor]; burstCursor = (burstCursor + 1) % BURST_POOL; }
    if (!b.active) burstCount += 1;

    b.active = true;
    b.age = 0;
    b.radius = ring.radius;
    b.mesh.visible = true;
    b.mesh.position.copy(ring.position);
    b.mesh.quaternion.copy(_q.setFromUnitVectors(_zAxis, ring.normal));
    b.mesh.scale.setScalar(ring.radius);
    b.material.color.set(tier === 'perfect' ? pbCfg.perfectColor : pbCfg.color);
    b.material.opacity = 0.45;
  }

  function crash(position, scale = 1) {
    let c = null;
    for (let i = 0; i < CRASH_POOL; i++) {
      const candidate = crashes[crashCursor];
      crashCursor = (crashCursor + 1) % CRASH_POOL;
      if (!candidate.active) { c = candidate; break; }
    }
    if (!c) { c = crashes[crashCursor]; crashCursor = (crashCursor + 1) % CRASH_POOL; }
    if (!c.active) crashCount += 1;

    c.active = true;
    c.age = 0;
    // A hull clip (scale 0.5) fires fewer, slower particles so it reads as a
    // scrape rather than an explosion.
    c.count = Math.max(6, Math.round(crCfg.particleCount * scale));
    const spread = 0.5 + 0.5 * scale;
    const pos = c.geometry.attributes.position.array;
    const vels = c.vels;
    for (let p = 0; p < c.count; p++) {
      const p3 = p * 3;
      pos[p3] = 0;
      pos[p3 + 1] = 0;
      pos[p3 + 2] = 0;
      const speed = (20 + Math.random() * 60) * spread;
      vels[p3] = c.dirs[p3] * speed;
      vels[p3 + 1] = c.dirs[p3 + 1] * speed;
      vels[p3 + 2] = c.dirs[p3 + 2] * speed;
    }
    c.geometry.setDrawRange(0, c.count);
    c.geometry.attributes.position.needsUpdate = true;
    c.points.position.copy(position);
    c.material.opacity = 1;
    c.points.visible = true;
  }

  function speedLinesActive(enabled) {
    linesOverride = enabled;
    if (!enabled) {
      linesOn = false;
      speedLines.visible = false;
    }
  }

  function update(dt, state) {
    // ---- speed lines ----
    if (linesOverride) {
      const t = THREE.MathUtils.clamp(
        (state.ship.speed - slCfg.minSpeed) / (boostSpeed - slCfg.minSpeed), 0, 1);
      if (t > 0) {
        if (!linesOn) { linesOn = true; speedLines.visible = true; }
        speedLines.position.copy(state.ship.position);
        speedLines.quaternion.copy(_q.setFromUnitVectors(_negZ, state.ship.forward));

        const lenScale = 0.3 + 0.7 * t;
        const pos = slPos;
        for (let i = 0; i < slCfg.count; i++) {
          const i6 = i * 6;
          const len = (slCfg.lengthMin + (slCfg.lengthMax - slCfg.lengthMin) * slLenF[i]) * lenScale;
          pos[i6] = slX[i];
          pos[i6 + 1] = slY[i];
          pos[i6 + 2] = slZ[i];
          pos[i6 + 3] = slX[i];
          pos[i6 + 4] = slY[i];
          pos[i6 + 5] = slZ[i] + len;
        }
        slAttribute.needsUpdate = true;
        slMaterial.opacity = 0.55 * t;
      } else if (linesOn) {
        linesOn = false;
        speedLines.visible = false;
      }
    }

    // ---- fast path: nothing animating ----
    if (burstCount === 0 && crashCount === 0) return;

    // ---- pass bursts ----
    for (let i = 0; i < BURST_POOL; i++) {
      const b = bursts[i];
      if (!b.active) continue;
      b.age += dt;
      const t = b.age / pbCfg.lifetime;
      if (t >= 1) {
        b.active = false;
        b.mesh.visible = false;
        burstCount -= 1;
        continue;
      }
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      b.mesh.scale.setScalar(b.radius * (1 + (pbCfg.expand - 1) * eased));
      b.material.opacity = 0.45 * (1 - t) * (1 - t);
    }

    // ---- crash particles ----
    for (let i = 0; i < CRASH_POOL; i++) {
      const c = crashes[i];
      if (!c.active) continue;
      c.age += dt;
      const t = c.age / crCfg.lifetime;
      if (t >= 1) {
        c.active = false;
        c.points.visible = false;
        crashCount -= 1;
        continue;
      }
      const damp = Math.exp(-1.6 * dt);
      const pos = c.geometry.attributes.position.array;
      const vels = c.vels;
      for (let p = 0; p < c.count; p++) {
        const p3 = p * 3;
        vels[p3] *= damp;
        vels[p3 + 1] *= damp;
        vels[p3 + 2] *= damp;
        pos[p3] += vels[p3] * dt;
        pos[p3 + 1] += vels[p3 + 1] * dt;
        pos[p3 + 2] += vels[p3 + 2] * dt;
      }
      c.geometry.attributes.position.needsUpdate = true;
      c.material.opacity = 1 - t;
    }
  }

  function dispose() {
    scene.remove(speedLines);
    slGeometry.dispose();
    slMaterial.dispose();

    for (const b of bursts) {
      scene.remove(b.mesh);
      b.material.dispose();
    }
    burstGeometry.dispose();

    for (const c of crashes) {
      scene.remove(c.points);
      c.material.dispose();
    }
    for (const g of crashGeometries) g.dispose();
    sparkTexture.dispose();
  }

  return { update, passBurst, crash, speedLinesActive, dispose };
}
