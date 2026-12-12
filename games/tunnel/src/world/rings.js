import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Palette is visual identity rather than a gameplay tunable, so it lives here
// instead of in CONFIG. The next-up ring is deliberately warm: the only cue a
// player has for which aperture to line up with.
const BAND_COLOR = 0x0a1626;
const BAND_EMISSIVE = 0x2aa8d8;
const BAND_EMISSIVE_NEXT = 0xffb347;
const MEMBRANE_COLOR = 0x5aa8c8;
const MEMBRANE_COLOR_NEXT = 0xffd79a;
const SPOT_COLOR = 0x93c6de;
const SPOT_COLOR_NEXT = 0xfff0c0;

// Background rings sit well back so the course reads as a path without
// competing for attention; the next-up ring is pushed hot for contrast.
const BAND_INTENSITY = 0.7;
const BAND_INTENSITY_NEXT = 2.8;
const MEMBRANE_OPACITY = 0.05;
const MEMBRANE_OPACITY_NEXT = 0.5;
const SPOT_OPACITY = 0.1;
const SPOT_OPACITY_NEXT = 0.95;

// Ring meshes are unit-sized and scaled by `radius`, so one geometry serves the
// whole pool and radii stay free to vary per ring.
function makeApertureTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  const c = size / 2;

  const glow = g.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, 'rgba(255,255,255,0.05)');
  glow.addColorStop(0.7, 'rgba(255,255,255,0.14)');
  glow.addColorStop(0.94, 'rgba(255,255,255,0.55)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);

  // Ticks give the spin something visible; a bare torus is rotationally
  // symmetric and would look frozen.
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 3;
  const ticks = 24;
  for (let i = 0; i < ticks; i += 1) {
    const a = (i / ticks) * Math.PI * 2;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * c * 0.74, c + Math.sin(a) * c * 0.74);
    g.lineTo(c + Math.cos(a) * c * 0.93, c + Math.sin(a) * c * 0.93);
    g.stroke();
  }

  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(c, c, c * 0.97, 0, Math.PI * 2);
  g.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRingFactory(scene) {
  const bandGeo = new THREE.TorusGeometry(1, 0.055, 10, 72);
  const membraneGeo = new THREE.CircleGeometry(0.94, 48);
  const spotGeo = new THREE.TorusGeometry(CONFIG.pass.perfectFraction, 0.008, 6, 64);
  const apertureTex = makeApertureTexture();

  const _zAxis = new THREE.Vector3(0, 0, 1);
  const _bandColor = new THREE.Color(BAND_COLOR);
  const _bandEmissive = new THREE.Color();
  const _basicColor = new THREE.Color();
  const _hot = new THREE.Color();

  const all = [];
  const live = [];
  const free = [];

  for (let i = 0; i < CONFIG.track.ringCount; i += 1) {
    const group = new THREE.Group();
    group.visible = false;

    const bandMat = new THREE.MeshStandardMaterial({
      color: _bandColor,
      emissive: BAND_EMISSIVE,
      emissiveIntensity: BAND_INTENSITY,
      roughness: 0.35,
      metalness: 0.1,
    });
    const band = new THREE.Mesh(bandGeo, bandMat);
    group.add(band);

    const membraneMat = new THREE.MeshBasicMaterial({
      map: apertureTex,
      color: MEMBRANE_COLOR,
      transparent: true,
      opacity: MEMBRANE_OPACITY,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const membrane = new THREE.Mesh(membraneGeo, membraneMat);
    group.add(membrane);

    const spotMat = new THREE.MeshBasicMaterial({
      color: SPOT_COLOR,
      transparent: true,
      opacity: SPOT_OPACITY,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spot = new THREE.Mesh(spotGeo, spotMat);
    group.add(spot);

    scene.add(group);

    const ring = {
      index: 0,
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(0, 0, -1),
      radius: 1,
      mesh: group,
      status: 'pending',
      judged: false,
    };

    group.userData.isNext = false;
    group.userData.spin = 0;
    group.userData.glow = 0;
    group.userData.membrane = membrane;
    group.userData.bandMat = bandMat;
    group.userData.membraneMat = membraneMat;
    group.userData.spotMat = spotMat;

    all.push(ring);
    free.push(ring);
  }

  function acquire(index, position, normal, radius) {
    const ring = free.pop();
    ring.index = index;
    ring.position.copy(position);
    ring.normal.copy(normal).normalize();
    ring.radius = radius;
    ring.status = 'pending';
    ring.judged = false;

    const ud = ring.mesh.userData;
    ud.isNext = false;
    ud.spin = 0;
    ud.glow = 0;

    ring.mesh.position.copy(ring.position);
    ring.mesh.quaternion.setFromUnitVectors(_zAxis, ring.normal);
    ring.mesh.scale.setScalar(radius);
    ring.mesh.visible = true;

    const mat = ud.bandMat;
    mat.emissive.setHex(BAND_EMISSIVE);
    mat.emissiveIntensity = BAND_INTENSITY;
    ud.membraneMat.color.setHex(MEMBRANE_COLOR);
    ud.membraneMat.opacity = MEMBRANE_OPACITY;
    ud.spotMat.color.setHex(SPOT_COLOR);
    ud.spotMat.opacity = SPOT_OPACITY;

    live.push(ring);
    return ring;
  }

  function release(ring) {
    ring.mesh.visible = false;
    ring.mesh.userData.isNext = false;
    const i = live.indexOf(ring);
    if (i >= 0) {
      live[i] = live[live.length - 1];
      live.pop();
    }
    free.push(ring);
  }

  function releaseAll() {
    while (live.length > 0) release(live[live.length - 1]);
  }

  function animate(ring, dt, state) {
    const ud = ring.mesh.userData;
    const isNext = ud.isNext === true;

    // Exponential approach keeps the hot look-in cheap and frame-rate safe.
    const target = isNext ? 1 : 0;
    ud.glow += (target - ud.glow) * Math.min(1, dt * 6);
    const glow = ud.glow;

    // Only the membrane spins: the band and the spot marker are bodies of
    // revolution, so rotating them would show nothing.
    ud.spin += (isNext ? 0.9 : 0.35) * dt;
    ud.membrane.rotation.z = -ud.spin;

    const phase = state.time * (isNext ? 4.2 : 1.6) + ring.index * 0.6;
    const pulse = 0.5 + 0.5 * Math.sin(phase);

    const bandMat = ud.bandMat;
    _bandEmissive.setHex(BAND_EMISSIVE);
    _hot.setHex(BAND_EMISSIVE_NEXT);
    bandMat.emissive.copy(_bandEmissive).lerp(_hot, glow);
    const calm = BAND_INTENSITY + pulse * 0.25;
    const hot = BAND_INTENSITY_NEXT + pulse * 0.8;
    bandMat.emissiveIntensity = calm + (hot - calm) * glow;

    // The chase camera flies through every ring plane; right at that moment the
    // flat membrane/spot discs would fill the frame. Fade them near the plane.
    const cp = state.camPos;
    const camD = Math.abs(
      (cp.x - ring.position.x) * ring.normal.x
      + (cp.y - ring.position.y) * ring.normal.y
      + (cp.z - ring.position.z) * ring.normal.z);
    const discFade = THREE.MathUtils.clamp(camD / (ring.radius * 1.1), 0, 1);

    _basicColor.setHex(MEMBRANE_COLOR);
    _hot.setHex(MEMBRANE_COLOR_NEXT);
    ud.membraneMat.color.copy(_basicColor).lerp(_hot, glow);
    ud.membraneMat.opacity = (MEMBRANE_OPACITY + pulse * 0.05
      + (MEMBRANE_OPACITY_NEXT - MEMBRANE_OPACITY) * glow) * discFade;

    _basicColor.setHex(SPOT_COLOR);
    _hot.setHex(SPOT_COLOR_NEXT);
    ud.spotMat.color.copy(_basicColor).lerp(_hot, glow);
    ud.spotMat.opacity = (SPOT_OPACITY + pulse * 0.1
      + (SPOT_OPACITY_NEXT - SPOT_OPACITY) * glow) * discFade;

    // The next ring also breathes, so it is unmistakable even at the far end of
    // the window where colour alone is washed out by fog.
    ring.mesh.scale.setScalar(ring.radius * (1 + glow * pulse * 0.05));
  }

  function dispose() {
    releaseAll();
    for (const ring of all) scene.remove(ring.mesh);
    bandGeo.dispose();
    membraneGeo.dispose();
    spotGeo.dispose();
    apertureTex.dispose();
    for (const ring of all) {
      const ud = ring.mesh.userData;
      ud.bandMat.dispose();
      ud.membraneMat.dispose();
      ud.spotMat.dispose();
    }
    all.length = 0;
    free.length = 0;
  }

  return { acquire, release, animate, releaseAll, dispose };
}