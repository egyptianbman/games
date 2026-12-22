// environment.js — starfield backdrop, Milky Way band + solar-system lighting.
//
// GALACTIC GEOMETRY (all in the scene's Three.js frame: Y-up, ecliptic = XZ
// plane, +Y = ecliptic north — see js/orbits.js header):
//   Ecliptic Z-up → Three.js: (x, y, z)_ecl → (x, z, −y).
//   Galactic center (J2000 eq. α=266.405°, δ=−28.936°) transforms (rotating by
//   the obliquity ε=23.4393° about the equinox axis) to ecliptic
//   λ≈266.8°, β≈−5.5° → unit vector Ĝ = (−0.0550, −0.0966, +0.9937).
//   North galactic pole (α=192.859°, δ=+27.128°) → ecliptic λ≈180°, β=+29.81°
//   → P̂ = (−0.8675, +0.4973, +0.0008). P̂·Ĝ ≈ 0.
//   Galactic plane ⟂ P̂, so it is inclined 90° − 29.81° = 60.19° to the
//   ecliptic (neither parallel nor perpendicular). For any sky direction d:
//   galactic longitude l = atan2(d·(P̂×Ĝ), d·Ĝ), latitude b = asin(d·P̂).
import * as THREE from 'three';

const STAR_COUNT = 20000;
const BRIGHT_COUNT = 400;
const STAR_RADIUS = 24000;   // inside camera far (30000); sky follows the camera
const BAND_RADIUS = 23000;   // Milky Way glow sphere, just inside the stars

// galactic frame, scene axes (derivation in the header comment)
const GAL_POLE = new THREE.Vector3(-0.8675, 0.4973, 0.0008).normalize();
const GAL_CENTER = new THREE.Vector3(-0.0550, -0.0966, 0.9937).normalize();
const GAL_Y = new THREE.Vector3().crossVectors(GAL_POLE, GAL_CENTER).normalize(); // l=90° dir

function starLayer(count, radius, size, brightness, opts = {}) {
  const { bandFraction = 0, bandSigma = 0.12 } = opts; // band stars: gauss-lat about galactic plane
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  const dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    if (bandFraction > 0 && i < count * bandFraction) {
      // Milky Way clustering: uniform galactic longitude, gaussian galactic latitude
      const l = Math.random() * Math.PI * 2;
      const b = (Math.random() + Math.random() + Math.random() - 1.5) * bandSigma; // ~gaussian
      const cb = Math.cos(b);
      dir.set(
        cb * Math.cos(l) * GAL_CENTER.x + cb * Math.sin(l) * GAL_Y.x + Math.sin(b) * GAL_POLE.x,
        cb * Math.cos(l) * GAL_CENTER.y + cb * Math.sin(l) * GAL_Y.y + Math.sin(b) * GAL_POLE.y,
        cb * Math.cos(l) * GAL_CENTER.z + cb * Math.sin(l) * GAL_Y.z + Math.sin(b) * GAL_POLE.z,
      );
    } else {
      // uniform distribution on the sphere: cos-lat uniform, longitude uniform
      const cosLat = Math.random() * 2 - 1;
      const sinLat = Math.sqrt(1 - cosLat * cosLat);
      const lon = Math.random() * Math.PI * 2;
      dir.set(sinLat * Math.cos(lon), cosLat, sinLat * Math.sin(lon));
    }
    positions[i * 3] = dir.x * radius;
    positions[i * 3 + 1] = dir.y * radius;
    positions[i * 3 + 2] = dir.z * radius;
    // subtle color variation: mostly warm-white, some blue, some amber
    const t = Math.random();
    const hue = t < 0.6 ? 0.09 + Math.random() * 0.04   // warm white
      : t < 0.85 ? 0.58 + Math.random() * 0.07          // cool blue-white
      : 0.05 + Math.random() * 0.03;                    // amber
    const sat = Math.random() * 0.35;
    color.setHSL(hue, sat, brightness + Math.random() * 0.15);
    colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  return new THREE.Points(geo, mat);
}

/**
 * Procedural Milky Way equirectangular canvas → glow map.
 * Brightness ∝ exp(−(b/σ)²) band profile, boosted toward the galactic center,
 * with subtle dark dust rifts and faint amber(core)/violet(outer) tints.
 * Canvas layout matches THREE.SphereGeometry UVs: canvas top = +Y (ecliptic
 * north); pixel (px,py) → direction x=−cos(2πu)sin(πv), y=cos(πv), z=sin(2πu)sin(πv).
 */
function milkyWayTexture(W = 1024, H = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const d = new THREE.Vector3();
  for (let py = 0; py < H; py++) {
    const theta = (py + 0.5) / H * Math.PI;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let px = 0; px < W; px++) {
      const phi = (px + 0.5) / W * 2 * Math.PI;
      d.set(-Math.cos(phi) * st, ct, Math.sin(phi) * st);
      const b = Math.asin(THREE.MathUtils.clamp(d.dot(GAL_POLE), -1, 1)); // galactic latitude
      // band profile: gaussian about the galactic equator, σ≈10°
      let inten = Math.exp(-(b * b) / (0.17 * 0.17));
      // galactic longitude l (for dust rifts)
      const l = Math.atan2(d.dot(GAL_Y), d.dot(GAL_CENTER));
      // core boost: bulge toward Sagittarius (l≈0, |b| small)
      const dc = Math.acos(THREE.MathUtils.clamp(d.dot(GAL_CENTER), -1, 1)); // angle from galactic center
      inten *= 1 + 1.5 * Math.exp(-(dc * dc) / (0.42 * 0.42)) * Math.exp(-(b * b) / (0.13 * 0.13));
      // subtle dark dust rifts snaking through the band (Great Rift flavor)
      const rift = Math.exp(-(b * b) / (0.07 * 0.07)) * (0.5 + 0.5 * Math.sin(3 * l + 1.3 * Math.sin(7 * l)));
      inten *= 1 - 0.4 * rift;
      // faint tint shift: amber near the core, cool violet toward anti-center
      const coreMix = Math.exp(-(dc * dc) / (0.9 * 0.9));
      const r = 255 * (0.70 + 0.30 * coreMix);
      const g = 255 * (0.68 + 0.20 * coreMix - 0.05 * (1 - coreMix));
      const bl = 255 * (0.84 - 0.24 * coreMix + 0.08 * (1 - coreMix));
      const i4 = (py * W + px) * 4;
      data[i4] = r; data[i4 + 1] = g; data[i4 + 2] = bl;
      data[i4 + 3] = Math.min(255, inten * 12); // subdued: additive glow, max α≈0.05 — keep well below the Sun
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function milkyWayMesh() {
  const geo = new THREE.SphereGeometry(BAND_RADIUS, 64, 32);
  const mat = new THREE.MeshBasicMaterial({
    map: milkyWayTexture(),
    side: THREE.BackSide,           // viewed from inside
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Mesh(geo, mat);
}

const _skyCamPos = new THREE.Vector3();

/**
 * createStarfield() → THREE.Points (the sky root).
 * Faint + bright stars on a sphere r≈24000; ~30% of the faint layer clusters
 * along the galactic equator. Children: bright stars + the Milky Way glow
 * sphere. The whole sky follows the camera via onBeforeRender (no main.js
 * wiring needed): position ← camera world position, matrices refreshed so
 * children render at the new spot in the same frame.
 */
export function createStarfield() {
  const stars = starLayer(STAR_COUNT, STAR_RADIUS, 90, 0.65, { bandFraction: 0.3 });
  const bright = starLayer(BRIGHT_COUNT, STAR_RADIUS * 0.999, 210, 0.8);
  stars.add(bright);
  stars.add(milkyWayMesh());
  stars.onBeforeRender = (renderer, scene, camera) => {
    camera.getWorldPosition(_skyCamPos);
    stars.position.copy(_skyCamPos);
    stars.updateMatrixWorld(true); // refresh self + children (bright stars, band mesh)
  };
  return stars;
}

/**
 * setupLighting(scene) → THREE.PointLight (the Sun's light, at the origin).
 * At true scale Earth sits 80 game units out and Neptune ~2406u. decay=1.0
 * (linear falloff) is a DELIBERATE gameplay choice, not physical (docs/research/
 * threejs.md §7 prefers decay=2): intensity 570 gives Earth ≈ 2.5 irradiance
 * (ACES tone-mapped to a well-exposed surface) while Neptune (~0.23) stays dim
 * but visible thanks to the faint ambient.
 */
export function setupLighting(scene) {
  const sunLight = new THREE.PointLight(0xfff2e0, 570, 0, 1.0); // linear falloff: Earth ≈ 2.5, Neptune ≈ 0.23
  sunLight.position.set(0, 0, 0); // Sun at origin; celestial.js may reparent it
  scene.add(sunLight);

  // faint cool ambient so night sides are barely visible, not pitch black
  const ambient = new THREE.AmbientLight(0x334466, 0.5);
  scene.add(ambient);

  return sunLight;
}