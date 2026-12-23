// textures.js — real planet/moon textures vendored under assets/textures/
// (same origin — no CDN dependency, no CORS, no timeout risk; 1.5 MB total).
// Sources: Solar System Scope set (GemB1123 mirror) + three.js example set,
// downloaded 2026-12-07. Every loader still resolves null on error so callers
// keep the procedural surfaceTexture(body) fallback.
import * as THREE from 'three';

const TEX = 'assets/textures';

// Shared progress for the intro card: every texture request registers with
// this manager, so the bar reports real loaded/total counts and real completion.
const _mgr = new THREE.LoadingManager();
let _onProgress = null;
_mgr.onProgress = (url, loaded, total) => _onProgress?.(url, loaded, total);
/** onLoadProgress(cb) — cb(url, loaded, total) as each texture finishes. */
export function onLoadProgress(cb) { _onProgress = cb; }
/** Resolves once every started load has settled (finished or failed). */
export const texturesSettled = new Promise((res) => { _mgr.onLoad = res; });

// body.id → equirectangular day map (Solar System Scope set, 1024×512).
// Bodies not listed here (ceres, io, europa, ganymede, callisto, titan, enceladus,
// triton, rhea, mimas, umbriel, phobos, deimos) have no texture and keep
// the procedural surface.
export const BODY_TEXTURES = {
  sun: `${TEX}/sun.jpg`,
  mercury: `${TEX}/mercury.jpg`,
  venus: `${TEX}/venus_surface.jpg`, // radar-mapped surface, not the yellow atmosphere
  earth: `${TEX}/earth.jpg`,
  mars: `${TEX}/mars.jpg`,
  jupiter: `${TEX}/jupiter.jpg`,
  saturn: `${TEX}/saturn.jpg`,
  uranus: `${TEX}/uranus.jpg`,
  neptune: `${TEX}/neptune.jpg`,
  pluto: `${TEX}/pluto.jpg`,
  moon: `${TEX}/moon.jpg`,
};

// Earth extras from the three.js example set — same equirect projection/orientation
// as the day map (continents verified aligned).
export const EARTH_NORMAL_URL = `${TEX}/earth_normal_2048.jpg`;
export const EARTH_CLOUDS_URL = `${TEX}/earth_clouds_1024.png`; // white RGB + alpha channel

const TIMEOUT_MS = 8000; // local files; generous only as a safety net

function loadTexture(url, colorSpace) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (tex) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(tex);
    };
    const timer = setTimeout(() => done(null), TIMEOUT_MS);
    // TextureLoader defaults to crossOrigin='anonymous' (required: ACAO sources).
    new THREE.TextureLoader(_mgr).load(
      url,
      (tex) => {
        tex.colorSpace = colorSpace;
        tex.anisotropy = 16; // GPU clamps to its max; sharper at grazing angles
        done(tex);
      },
      undefined,
      () => done(null), // network error / decode failure → procedural fallback
    );
  });
}

/** loadBodyTexture(url) → Promise<THREE.Texture|null> — sRGB color map, null on failure. */
export function loadBodyTexture(url) {
  return loadTexture(url, THREE.SRGBColorSpace);
}

/** Normal maps carry geometry, not color — must stay linear (NoColorSpace). */
export function loadNormalTexture(url) {
  return loadTexture(url, THREE.NoColorSpace);
}

/** Cloud shell map (white + alpha); same async null-on-failure contract. */
export function loadCloudTexture(url) {
  return loadTexture(url, THREE.SRGBColorSpace);
}