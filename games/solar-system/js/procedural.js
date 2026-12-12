// procedural.js — value-noise fbm + canvas texture generators (ARCHITECTURE.md §procedural).
// Noise implementation is verbatim from docs/research/threejs.md §5 (verified recipes).
import * as THREE from 'three';

/* ---------- seeded value noise (docs/research/threejs.md §5) ---------------- */

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise2D(seed) {
  const rnd = mulberry32(seed);
  const SIZE = 256, grid = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const at = (x, y) => grid[((y & 255) * 256) + (x & 255)]; // tiles at 256 → seamless
  const smooth = t => t * t * (3 - 2 * t);
  return (x, y) => { // bilinear value noise, x wraps by 256
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = smooth(x - xi), yf = smooth(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

function fbm(noise, x, y, octaves = 5, lacunarity = 2, gain = 0.5) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp; amp *= gain; freq *= lacunarity;
  }
  return sum / norm; // 0..1
}

/* ---------- color helpers ---------------------------------------------------- */

function hexToRgb(hex) {
  let h = String(hex ?? '').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16) || 0x888888;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const lerp3 = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];
const clamp01 = t => (t < 0 ? 0 : t > 1 ? 1 : t);
const scale3 = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// FNV-1a string hash → deterministic per-body seed
function seedFromString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/* ---------- per-kind parameters ---------------------------------------------- */

const KINDS = {
  sun:     { baseFreq: 6,  octaves: 6, warp: 0 },
  gas:     { baseFreq: 8,  octaves: 5, warp: 1.6 },  // domain warp → swirly bands
  ice:     { baseFreq: 5,  octaves: 4, warp: 0.6 },  // smooth, low-frequency
  rocky:   { baseFreq: 8,  octaves: 5, warp: 0 },
  dwarf:   { baseFreq: 9,  octaves: 5, warp: 0.3 },
  moonBig: { baseFreq: 8,  octaves: 5, warp: 0 },
  moon:    { baseFreq: 9,  octaves: 5, warp: 0 },
  moonlet: { baseFreq: 7,  octaves: 4, warp: 0 },
  comet:   { baseFreq: 10, octaves: 5, warp: 0 },
};

const CRATERS = { moonBig: 110, moon: 80, moonlet: 30, rocky: 70, dwarf: 40 };
const NO_CRATERS = new Set(['earth']); // living world — no impact scars

const desat3 = (c, t) => {
  const l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];
  return lerp3(c, [l, l, l], t);
};

/* ---------- per-kind painters -------------------------------------------------
   Palette-driven factory. Each painter: (h, lat, u, v, noiseB) → [r,g,b].
   h = fbm 0..1, lat 0 (equator) .. 1 (poles), noiseB = secondary noise.
   base/spot come from body.palette so every body carries its own colors.      */

function makePainters(kind, base, spot) {
  const P = {
    // rocky: base seas/lowlands mottled with spot highlands, icy poles
    rocky: (h, lat, _u, _v, noiseB) => {
      const mote = 0.92 + 0.16 * noiseB(h * 31, lat * 17);
      const land = clamp01((h - 0.55) * 2.8); // mostly ocean/base, fewer highlands
      let c = lerp3(scale3(base, 0.55), lerp3(spot, [255, 255, 255], 0.18), land);
      if (lat > 0.86) c = lerp3(c, [240, 245, 250], (lat - 0.86) / 0.14);
      return scale3(c, mote);
    },
    // moons: desaturated base with maria-ish patches
    moonBig: null, moon: null, moonlet: null,
    // dwarf: base↔spot mottling with bright frost patches
    dwarf: (h, lat, u, v, noiseB) => {
      let c = lerp3(scale3(base, 0.4), lerp3(spot, [255, 255, 255], 0.3), clamp01(h * 1.4 - 0.2));
      if (fbm(noiseB, u * 14 + 3, v * 9, 3) > 0.62) c = lerp3(c, [235, 230, 220], 0.55);
      return scale3(c, 1 - lat * 0.12);
    },
    // gas: latitude banding between darkened base and lightened spot
    gas: (h, lat, u, v) => {
      const band = 0.5 + 0.5 * Math.sin(v * Math.PI * 13 + (h - 0.5) * 6);
      const c = lerp3(scale3(base, 0.4), lerp3(spot, [255, 255, 255], 0.35), clamp01(band * 0.7 + h * 0.45));
      return scale3(c, 1 - lat * lat * 0.35); // darker poles
    },
    // ice: smooth two-tone from base with bright poles
    ice: (h, lat) => {
      const c = lerp3(scale3(base, 0.45), lerp3(base, [255, 255, 255], 0.75), clamp01(h * 1.2));
      return lerp3(c, [235, 245, 250], lat * lat * 0.35);
    },
    // sun: granulation from base, kept hot and bright to feed bloom
    sun: (h) => {
      const t = clamp01(h * 1.7 - 0.35);
      let c = lerp3(scale3(base, 0.6), lerp3(base, [255, 250, 215], 0.6), t);
      if (t > 0.7) c = lerp3(c, [255, 250, 215], (t - 0.7) / 0.3);
      return c;
    },
    // comet: dark, dusty, low contrast
    comet: (h) => lerp3(scale3(base, 0.3), lerp3(base, [200, 190, 180], 0.35), 0.25 + 0.5 * h),
  };
  const moon = (h, lat, u, v, noiseB) => {
    const grey = desat3(base, 0.55);
    const tint = noiseB(u * 5, v * 5);
    let c = lerp3(scale3(grey, 0.35), lerp3(grey, [255, 255, 255], 0.6), clamp01(h * 1.5 - 0.25));
    c = lerp3(c, scale3(c, 0.82), tint * 0.5);
    return scale3(c, 1 - lat * 0.1);
  };
  P.moonBig = P.moon = P.moonlet = moon;
  return P[kind] || P.rocky;
}

/* ---------- crater + fracture overlays ---------------------------------------- */

function drawCraters(ctx, width, height, rnd, count, base) {
  const dark = scale3(base, 0.45), light = lerp3(base, [255, 255, 255], 0.35);
  for (let i = 0; i < count; i++) {
    const cx = rnd() * width;
    const cy = height * (0.06 + rnd() * 0.88);
    const r = 3 + rnd() * rnd() * 20; // many small, few large
    for (const dx of [-width, 0, width]) { // wrap around the seam
      const x = cx + dx;
      if (x + r < 0 || x - r > width) continue;
      const g = ctx.createRadialGradient(x, cy, r * 0.15, x, cy, r);
      g.addColorStop(0, rgba(dark, 0.32));
      g.addColorStop(0.7, rgba(dark, 0.14));
      g.addColorStop(0.85, rgba(light, 0.28)); // rim highlight
      g.addColorStop(1, rgba(light, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawFractures(ctx, width, height, rnd, base) {
  const line = rgba(lerp3(base, [255, 255, 255], 0.5), 0.22);
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    let x = rnd() * width, y = height * (0.15 + rnd() * 0.7);
    let ang = rnd() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      ang += (rnd() - 0.5) * 1.2;
      x += Math.cos(ang) * (15 + rnd() * 45);
      y += Math.sin(ang) * (8 + rnd() * 22);
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 1 + rnd() * 1.5;
    ctx.strokeStyle = line;
    for (const dx of [-width, 0, width]) { // seam-safe duplicates
      ctx.save();
      ctx.translate(dx, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/* ---------- public API --------------------------------------------------------- */

/**
 * surfaceTexture(body) → THREE.CanvasTexture (1024x512, seamless in x).
 * Driven by body.kind + body.palette {base, spot}; deterministic per body.id.
 */
export function surfaceTexture(body) {
  const width = 1024, height = 512;
  const cfg = KINDS[body.kind] || KINDS.rocky;
  const seed = seedFromString(body.id || body.kind);
  const base = hexToRgb(body.palette?.base);
  const spot = hexToRgb(body.palette?.spot ?? body.palette?.base);
  const painter = makePainters(body.kind, base, spot);

  const noise = makeNoise2D(seed);
  const noiseB = makeNoise2D((seed ^ 0x9e3779b9) >>> 0);

  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const d = img.data;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);          // 0 north pole → 1 south pole
    const lat = Math.abs(v - 0.5) * 2;   // 0 equator → 1 poles
    for (let x = 0; x < width; x++) {
      const u = x / width;
      // seamless in x: sample noise on a circle of integer frequency
      const ang = u * Math.PI * 2;
      let nx = Math.cos(ang) * cfg.baseFreq / (Math.PI * 2) + cfg.baseFreq / 2;
      const ny = v * cfg.baseFreq;
      if (cfg.warp > 0) nx += cfg.warp * fbm(noise, nx * 2, ny * 2, 3);
      const h = fbm(noise, nx, ny, cfg.octaves);
      const color = painter(h, lat, u, v, noiseB);
      const i = (y * width + x) * 4;
      d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // deterministic overlays per kind
  const rnd = mulberry32((seed ^ 0x51ed270b) >>> 0);
  const craterCount = NO_CRATERS.has(body.id) ? 0 : (CRATERS[body.kind] ?? 0);
  if (craterCount > 0) drawCraters(ctx, width, height, rnd, craterCount, base);
  if (body.kind === 'ice') drawFractures(ctx, width, height, rnd, base);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; // REQUIRED for color textures (r152+)
  tex.wrapS = THREE.RepeatWrapping;      // harmless here; needed if ever offset
  tex.anisotropy = 4;
  return tex;
}

/**
 * ringsTexture(palette) → THREE.CanvasTexture.
 * 512x16 radial strip: u = inner→outer radius fraction, banded with gaps
 * (Cassini-like division), alpha faded at both edges. palette {base, spot}.
 */
export function ringsTexture(palette = {}) {
  const w = 512, h = 16;
  const base = hexToRgb(palette.base ?? '#d9c9a3');
  const spot = hexToRgb(palette.spot ?? '#8a7a5e');
  const noise = makeNoise2D(42);

  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let x = 0; x < w; x++) {
    const t = x / (w - 1); // 0 = inner edge, 1 = outer edge
    let a = fbm(noise, t * 40, 0.5, 4);              // fine banding
    if (t > 0.44 && t < 0.47) a *= 0.1;             // narrow gap
    if (t > 0.70 && t < 0.76) a *= 0.12;            // Cassini-division-like gap
    a *= Math.min(1, t * 8) * Math.min(1, (1 - t) * 4); // fade both edges
    const c = lerp3(spot, base, clamp01(a * 1.6));
    const alpha = 255 * clamp01(a * 1.5);
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2];
      img.data[i + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}