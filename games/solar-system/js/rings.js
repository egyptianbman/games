// js/rings.js — "Ring Run" flight assist: a skill-based alternative to autopilot.
//
// When a destination is selected while the HUD assist pill reads RING RUN,
// a straight tunnel of glowing rings spawns from the camera's current world
// position to the destination's CURRENT position (rings are static once
// spawned; celestial drift during the run is fine). The pilot flies through:
//   - crossing a ring's plane inside its radius scores points,
//     acc = 1 − |offset|/radius, points = round(100·acc²) + 10·streak,
//     acc > 0.97 → PERFECT flash,
//   - crossing the plane outside the radius is a MISS (streak resets),
//   - only the NEXT unpassed ring counts; wandering ignores the others.
// After the last ring: onFinish(result) fires with the score card data.
// abort() (Esc, landing, new destination, mode toggle) tears down cleanly
// with no card.
//
// Sizing: courses are paced to the ship's terminal speed at the current slider
// position (a ring every ~RING_GAP_SECONDS), so the rhythm reads the same at true
// scale and at max exaggeration; radius, tube, bursts, and obstacle deflection
// all scale with the gap.
// Visuals: dim additive teal rings, the NEXT ring bright + pulsing with an
// additive halo sprite, passed rings fade to a desaturated whisper, subtle
// cyan→violet hue drift along the tunnel, gold finish ring, per-pass burst
// (expanding halo flash + ~30 additive particles). Per-run torus geometry;
// per-ring neon-tube shader (fresnel rim + flowing energy; one shared uTime write/frame). No post FX.

import * as THREE from 'three';
import { terminalSpeed } from './controls.js';

const RING_GAP_SECONDS = 1.1;    // target seconds between rings at terminal speed
const RING_RATIO = 0.155;        // ring radius / gap
const RING_TUBE_RATIO = 0.046;   // torus minor radius / ring radius
const MAX_RINGS = 96;            // ring cap — halos render only on the next ring, so ~1 draw call per ring
const SPAWN_STAGGER = 0.045;     // s between ring spawn pops
const SPAWN_DUR = 0.3;           // s per ring scale-in
const FADE_DUR = 0.5;            // s state fade (dim/passed/next)
const FLASH_DUR = 1.1;           // s HUD flash (PERFECT / MISS)
const BURST_COUNT = 30;          // particles per pass-through burst
const BURST_DUR = 0.6;           // s particle life
const PERFECT_ACC = 0.97;

// ---------------------------------------------------------------------------
// Shared glow texture (radial gradient sprite), built once.

let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

// Neon-tube shader: fresnel rim + energy flowing around the ring. Per-ring
// uColor/uIntensity carry the state fades; RING_UTIME is shared (one write/frame).
const RING_UTIME = { value: 0 };
const RING_VERT = `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = (modelMatrix * vec4(normal, 0.0)).xyz;
  vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const RING_FRAG = `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
  float flow = 0.72 + 0.28 * sin(vUv.x * 64.0 - uTime * 7.0);
  float a = uIntensity * (0.35 + 0.95 * fres) * flow;
  gl_FragColor = vec4(uColor, a);
}`;

const rankFor = (acc) =>
  acc < 0.4 ? 'Space Tourist' : acc < 0.7 ? 'Pilot' : acc < 0.9 ? 'Ace' : 'Cosmic Legend';

export function createRingRunner(camera, scene, opts = {}) {
  const onFinish = opts.onFinish || (() => {});

  const group = new THREE.Group(); // rings + halos live here, torn down on end
  scene.add(group);

  let active = false;
  let R = 14, gap = 90, torusGeo = null; // per-run course sizing (set in start)
  let clockT = 0;                  // seconds since spawn (drives pops/pulse)
  let rings = [];                  // { pos, normal(dir), mesh, halo, mat, hue, state, fade, t }
  let index = 0;                   // next ring to judge
  let score = 0, streak = 0, bestStreak = 0, perfects = 0, hits = 0, accSum = 0;
  let total = 0;
  let flash = null, flashT = 0;    // HUD flash text ('PERFECT' / 'MISS') + timer
  const bursts = [];               // live particle bursts { points, vels, t }
  const flashes = [];              // expanding halo flashes { sprite, t }
  const camPrev = new THREE.Vector3();
  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _cross = new THREE.Vector3();
  const _u = new THREE.Vector3(), _w = new THREE.Vector3();
  const gray = new THREE.Color(0.55, 0.58, 0.62);

  // ---------------------------------------------------------------- spawning

  function spawnRing(pos, dir, t, isLast) {
    // hue drift cyan(0.5) → violet(0.8) along the tunnel; gold finish ring
    const hue = isLast ? 0.12 : 0.5 + 0.3 * t;
    const color = new THREE.Color().setHSL(hue, 1.0, isLast ? 0.6 : 0.55);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color.clone() }, uIntensity: { value: 0 }, uTime: RING_UTIME },
      vertexShader: RING_VERT, fragmentShader: RING_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(torusGeo, mat);
    mesh.position.copy(pos);
    mesh.lookAt(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z); // torus axis (+Z) along the path
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(R * 3.2);
    halo.position.copy(pos);
    halo.visible = false;
    group.add(mesh, halo);
    rings.push({
      pos: pos.clone(), dir: dir.clone(), mesh, halo, mat, hue, color,
      state: 'dim', fade: 0, spawnAt: rings.length * SPAWN_STAGGER,
    });
  }

  function clearCourse() {
    for (const r of rings) {
      r.mesh.material.dispose();
      r.halo.material.dispose();
    }
    group.clear();
    for (const b of bursts) { scene.remove(b.points); b.points.geometry.dispose(); b.points.material.dispose(); }
    bursts.length = 0;
    for (const f of flashes) { scene.remove(f.sprite); f.sprite.material.dispose(); }
    flashes.length = 0;
    rings = [];
    if (torusGeo) { torusGeo.dispose(); torusGeo = null; }
  }

  // Course path: a straight baseline with (a) a gentle deterministic wander
  // so courses are never pin-straight, and (b) gravity-well deflections from
  // nearby bodies (inverse-falloff push away from the body), then smoothing
  // and a hard clearance pass so no sample — and no ring — ever sits inside
  // a body. Endpoints stay pinned at from/to.
  function buildPath(from, to, obstacles, M) {
    const pts = [];
    for (let i = 0; i <= M; i++) pts.push(from.clone().lerp(to, i / M));
    const dist = from.distanceTo(to);
    // gentle wander: two perpendicular sine offsets, phase keyed to endpoints
    const axis = _v.subVectors(to, from).normalize();
    const u = _u.set(0, 1, 0);
    if (Math.abs(axis.dot(u)) > 0.9) u.set(1, 0, 0);
    u.cross(axis).normalize();               // side
    const w = _w.copy(axis).cross(u);        // up-ish
    const ph = (from.x * 0.013 + from.y * 0.021 + from.z * 0.017) % (Math.PI * 2);
    const amp = Math.min(dist * 0.02, 2 * gap);
    for (let i = 1; i < M; i++) {
      const s = i / M;
      // INTENTIONAL: taper wander to zero at the pinned endpoints — a raw sine
      // offset lands on sample 1/M and kinks the path up to `amp` off the start.
      const env = Math.sin(s * Math.PI);
      pts[i].addScaledVector(u, amp * env * Math.sin(s * Math.PI * 2.3 + ph));
      pts[i].addScaledVector(w, amp * 0.6 * env * Math.sin(s * Math.PI * 3.7 + ph * 1.7));
    }
    // gravity-like deflection away from nearby bodies (smooth quadratic falloff)
    const v = new THREE.Vector3();
    for (const ob of obstacles) {
      const infl = Math.max(ob.radius * 8, 2 * gap);
      for (let i = 1; i < M; i++) {
        v.subVectors(pts[i], ob.position);
        const d = v.length();
        if (d < infl && d > 1e-6) {
          const f = 1 - d / infl;
          pts[i].addScaledVector(v.divideScalar(d), Math.min(ob.radius * 4, gap) * f * f);
        }
      }
    }
    // smooth (Laplacian, endpoints pinned) — keeps the curve gentle
    const next = pts.map(p => p.clone());
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < M; i++) {
        next[i].lerpVectors(pts[i - 1], pts[i + 1], 0.5)
          .lerp(pts[i], 0.55); // 45% toward the smoothed line
      }
      for (let i = 1; i < M; i++) pts[i].copy(next[i]);
    }
    // hard clearance: push any sample out of a body's skin
    for (const ob of obstacles) {
      const minD = ob.radius + R;
      for (let i = 0; i <= M; i++) {
        v.subVectors(pts[i], ob.position);
        const d = v.length();
        if (d < minD && d > 1e-6) pts[i].copy(ob.position).addScaledVector(v.divideScalar(d), minD);
      }
    }
    return pts;
  }

  function start(fromPos, toPos, obstacles = []) {
    clearCourse();
    active = true;
    clockT = 0;
    index = 0;
    score = 0; streak = 0; bestStreak = 0; perfects = 0; hits = 0; accSum = 0;
    flash = null; flashT = 0;

    const from = fromPos.clone ? fromPos.clone() : new THREE.Vector3().copy(fromPos);
    const to = toPos.clone ? toPos.clone() : new THREE.Vector3().copy(toPos);
    const dist = from.distanceTo(to);
    // Pace the course to terminal flight speed at the current slider position so
    // time-between-rings (~RING_GAP_SECONDS) is the same at any scale. Radius and
    // torus keep the gap proportion; total fits the journey into [4, MAX_RINGS].
    total = THREE.MathUtils.clamp(Math.round(dist / (terminalSpeed() * RING_GAP_SECONDS)), 4, MAX_RINGS);
    gap = dist / total;
    R = gap * RING_RATIO;
    torusGeo = new THREE.TorusGeometry(R, R * RING_TUBE_RATIO, 16, 80);

    // sample the curved path, then place rings evenly along its arc length,
    // each facing along the local tangent
    const M = total * 4;
    const pts = buildPath(from, to, obstacles, M);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const L = cum[cum.length - 1];
    const pos = new THREE.Vector3(), tan = new THREE.Vector3();
    let seg = 0;
    for (let i = 0; i < total; i++) {
      const s = L * (i + 0.5) / total;
      while (seg < M - 1 && cum[seg + 1] < s) seg++;
      const f = (s - cum[seg]) / Math.max(cum[seg + 1] - cum[seg], 1e-6);
      pos.lerpVectors(pts[seg], pts[seg + 1], f);
      tan.subVectors(pts[seg + 1], pts[seg]);
      if (tan.lengthSq() < 1e-12) tan.subVectors(to, from);
      tan.normalize();
      spawnRing(pos, tan, i / total, i === total - 1);
    }
    camera.getWorldPosition(camPrev);
  }

  function abort() {
    if (!active) return;
    active = false;
    clearCourse();
  }

  // ---------------------------------------------------------------- effects

  function burstAt(ring, color) {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(BURST_COUNT * 3);
    const vels = new Float32Array(BURST_COUNT * 3);
    const d = ring.dir;
    // orthonormal basis in the ring plane
    const u = _u.set(0, Math.abs(d.y) < 0.9 ? 1 : 0, Math.abs(d.y) < 0.9 ? 0 : 1).cross(d).normalize();
    const w = _w.copy(d).cross(u);
    for (let i = 0; i < BURST_COUNT; i++) {
      positions[i * 3] = ring.pos.x; positions[i * 3 + 1] = ring.pos.y; positions[i * 3 + 2] = ring.pos.z;
      // radiate within the ring plane, slight forward bias
      const a = Math.random() * Math.PI * 2;
      const s = R * (0.43 + Math.random());
      _v.copy(u).multiplyScalar(Math.cos(a) * s)
        .addScaledVector(w, Math.sin(a) * s)
        .addScaledVector(d, R * (0.14 + Math.random() * 0.43));
      vels[i * 3] = _v.x; vels[i * 3 + 1] = _v.y; vels[i * 3 + 2] = _v.z;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      size: R * 0.115, map: glowTexture(), color, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    const points = new THREE.Points(geo, mat);
    scene.add(points);
    bursts.push({ points, vels, t: 0 });
  }

  function flashAt(pos, color) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    sprite.position.copy(pos);
    sprite.scale.setScalar(R);
    scene.add(sprite);
    flashes.push({ sprite, t: 0 });
  }

  function judge(ring, camNow) {
    // crossing point on the ring plane: interpolate prev→now at u = 0
    const uPrev = _v.subVectors(camPrev, ring.pos).dot(ring.dir);
    const uNow = _v2.subVectors(camNow, ring.pos).dot(ring.dir);
    if (uPrev < 0 && uNow >= 0) {
      const k = uPrev / (uPrev - uNow); // fraction along prev→now where u = 0
      _cross.lerpVectors(camPrev, camNow, k);
      const offset = _v2.subVectors(_cross, ring.pos).length();
      if (offset <= R) {
        const acc = 1 - offset / R;
        score += Math.round(100 * acc * acc) + 10 * streak;
        streak += 1;
        hits += 1; accSum += acc;
        bestStreak = Math.max(bestStreak, streak);
        const perfect = acc > PERFECT_ACC;
        if (perfect) perfects += 1;
        flash = perfect ? 'PERFECT' : `+${Math.round(100 * acc * acc) + 10 * (streak - 1)}`;
        flashT = FLASH_DUR;
        ring.state = 'hit';
        burstAt(ring, perfect ? new THREE.Color(0xffe9a8) : ring.color);
        flashAt(ring.pos, ring.color);
      } else {
        streak = 0;
        flash = 'MISS';
        flashT = FLASH_DUR;
        ring.state = 'missed';
      }
      index += 1;
      if (index >= total) finish();
      return true; // a plane was judged this frame
    }
    return false;
  }

  function finish() {
    const accuracy = total > 0 ? accSum / total : 0;
    const perfectRun = perfects === total && total > 0;
    if (perfectRun) score += 500;
    const result = {
      score, hits, total, perfects, bestStreak, accuracy,
      rank: rankFor(accuracy), perfectRun,
    };
    active = false; // card shows; course visuals fade out below? tear down now
    clearCourse();
    onFinish(result);
  }

  // ---------------------------------------------------------------- per-frame

  function update(dt, camWorldPos) {
    if (!active) return;
    clockT += dt;
    RING_UTIME.value = clockT;
    if (flashT > 0) { flashT -= dt; if (flashT <= 0) flash = null; }

    const camNow = camWorldPos;

    // judge the next ring only
    while (active && index < total) {
      if (!judge(rings[index], camNow)) break; // no crossing this frame
    }

    // ring visuals: spawn pop → dim / next (bright+pulse+halo) / passed (faint)
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      const age = clockT - r.spawnAt;
      if (age < 0) { r.mesh.visible = false; r.halo.visible = false; continue; }
      r.mesh.visible = true;
      const pop = Math.min(age / SPAWN_DUR, 1);
      const isNext = i === index;
      const passed = i < index;
      let targetOpacity, targetScale = 0.4 + 0.6 * pop;
      if (isNext) {
        const pulse = 0.75 + 0.25 * Math.sin(clockT * 5);
        targetOpacity = 0.95 * pulse;
        r.halo.visible = true;
        r.halo.material.opacity = 0.55 * pulse * pop;
        r.halo.scale.setScalar(R * 3.2 * (1 + 0.08 * Math.sin(clockT * 5)));
        targetScale *= 1 + 0.04 * Math.sin(clockT * 5);
      } else {
        r.halo.visible = false;
        targetOpacity = passed ? 0.08 : 0.25;
        if (passed) r.mat.uniforms.uColor.value.lerp(gray, Math.min(dt / FADE_DUR, 1)); // desaturate
      }
      if (r.state === 'hit' || r.state === 'missed') targetOpacity = 0.05;
      r.mat.uniforms.uIntensity.value += (targetOpacity - r.mat.uniforms.uIntensity.value) * Math.min(dt / (FADE_DUR * 0.4), 1);
      r.mat.uniforms.uIntensity.value *= pop > 0 ? 1 : 0;
      r.mesh.scale.setScalar(targetScale * (0.6 + 0.4 * pop));
    }

    // bursts
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.t += dt;
      const pos = b.points.geometry.attributes.position;
      for (let p = 0; p < BURST_COUNT; p++) {
        pos.array[p * 3] += b.vels[p * 3] * dt;
        pos.array[p * 3 + 1] += b.vels[p * 3 + 1] * dt;
        pos.array[p * 3 + 2] += b.vels[p * 3 + 2] * dt;
      }
      pos.needsUpdate = true;
      b.points.material.opacity = Math.max(1 - b.t / BURST_DUR, 0);
      if (b.t >= BURST_DUR) {
        scene.remove(b.points);
        b.points.geometry.dispose(); b.points.material.dispose();
        bursts.splice(i, 1);
      }
    }

    // expanding pass-through flashes
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.t += dt;
      f.sprite.scale.setScalar(R * (1 + 3 * f.t / 0.4));
      f.sprite.material.opacity = Math.max(0.9 * (1 - f.t / 0.4), 0);
      if (f.t >= 0.4) {
        scene.remove(f.sprite);
        f.sprite.material.dispose();
        flashes.splice(i, 1);
      }
    }

    camPrev.copy(camNow);
  }

  // HUD strip data while a run is active (score / streak / ring i of N / flash)
  function hud() {
    return {
      score, streak, ring: Math.min(index + 1, total), total, flash,
      bestStreak, perfects, hits,
    };
  }

  return {
    get active() { return active; },
    get state() { return active ? 'run' : 'idle'; },
    start, abort, update, hud,
  };
}
