// Small procedural-art toolkit: cached materials & geometries, rounded
// boxes, canvas-painted signs and decorative sprites. Everything in the
// game is built from primitives — no external models or image files.

import * as THREE from 'three';

const matCache = new Map();
const geoCache = new Map();

// ---------- materials ----------
export function mat(color, opts = {}) {
  const {
    roughness = 0.78,
    metalness = 0,
    emissive = null,
    emissiveIntensity = 1,
    transparent = false,
    opacity = 1,
    flatShading = false,
    side = THREE.FrontSide,
    map = null,
    depthWrite = true,
  } = opts;
  const simple = !emissive && !transparent && opacity === 1 && !map && depthWrite;
  const key = simple
    ? `${new THREE.Color(color).getHexString()}|${roughness}|${metalness}|${flatShading}|${side}`
    : null;
  if (key && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading,
    transparent,
    opacity,
    side,
    map,
    depthWrite,
  });
  if (emissive) {
    m.emissive = new THREE.Color(emissive);
    m.emissiveIntensity = emissiveIntensity;
  }
  if (key) matCache.set(key, m);
  return m;
}

export function glowMat(color, opts = {}) {
  const { transparent = true, opacity = 1, side = THREE.DoubleSide, depthWrite = false, blending = THREE.NormalBlending } = opts;
  return new THREE.MeshBasicMaterial({
    color,
    transparent,
    opacity,
    side,
    depthWrite,
    blending,
    toneMapped: false,
  });
}

// ---------- geometry helpers ----------
function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  const rr = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001));
  s.moveTo(x + rr, y);
  s.lineTo(x + w - rr, y);
  s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + h - rr);
  s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  s.lineTo(x + rr, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - rr);
  s.lineTo(x, y + rr);
  s.quadraticCurveTo(x, y, x + rr, y);
  return s;
}

// A box with soft rounded corners on every edge. Dimensions are exact
// outer bounds (w, h, d) centred on the origin.
export function roundedBox(w, h, d, r = 0.12, seg = 2) {
  const key = `rb:${w}:${h}:${d}:${r}:${seg}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const b = Math.max(0.002, Math.min(r * 0.68, w * 0.16, h * 0.16, d * 0.2));
  const shape = roundedRectShape(w - 2 * b, h - 2 * b, Math.max(0.005, r - b));
  const depth = Math.max(0.002, d - 2 * b);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: seg,
    steps: 1,
    bevelSize: b,
    bevelThickness: b,
    curveSegments: 3,
  });
  // ExtrudeGeometry spans z from -b to depth + b; recentre it.
  geo.translate(0, 0, -(depth / 2));
  geo.computeVertexNormals();
  geoCache.set(key, geo);
  return geo;
}

export function boxGeo(w, h, d) {
  const key = `b:${w}:${h}:${d}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(key);
}

export function cylGeo(rTop, rBottom, h, seg = 16, open = false) {
  const key = `c:${rTop}:${rBottom}:${h}:${seg}:${open}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open));
  return geoCache.get(key);
}

export function sphereGeo(r, ws = 16, hs = 12) {
  const key = `s:${r}:${ws}:${hs}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.SphereGeometry(r, ws, hs));
  return geoCache.get(key);
}

export function coneGeo(r, h, seg = 12) {
  const key = `co:${r}:${h}:${seg}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.ConeGeometry(r, h, seg));
  return geoCache.get(key);
}

// Add a mesh to a parent in one call. Options: rx, ry, rz, cast, receive, name.
export function add(parent, geometry, material, x = 0, y = 0, z = 0, opts = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  if (opts.sx !== undefined || opts.sy !== undefined || opts.sz !== undefined) {
    m.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  }
  m.castShadow = opts.cast !== false;
  m.receiveShadow = opts.receive !== false;
  if (opts.name) m.name = opts.name;
  parent.add(m);
  return m;
}

// Rounded box mesh directly added to parent.
export function addRounded(parent, w, h, d, r, material, x = 0, y = 0, z = 0, opts = {}) {
  return add(parent, roundedBox(w, h, d, r), material, x, y, z, opts);
}

// Mark a subtree as dynamic so bakeStatic() leaves it alone.
export function markDynamic(obj) {
  obj.traverse((o) => { o.userData.noBake = true; });
  return obj;
}

// Collapse every static, opaque, texture-free mesh under `root` into one
// merged mesh per (material, shadow flags) bucket. The town and depot are
// built from well over a thousand little rounded boxes; baking turns that
// into a few hundred draw calls without changing how anything looks.
export function bakeStatic(root) {
  root.updateWorldMatrix(true, true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();

  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.userData.noBake || o.children.length > 0 || !o.visible) return;
    for (let a = o.parent; a && a !== root; a = a.parent) {
      if (a.userData.noBake) return;
    }
    const m = o.material;
    if (!m || Array.isArray(m)) return;
    if (!(m.isMeshStandardMaterial || m.isMeshBasicMaterial)) return;
    if (m.transparent || m.map || m.alphaMap || m.opacity < 1) return;
    const g = o.geometry;
    if (!g || !g.attributes || !g.attributes.position || !g.attributes.normal || !g.attributes.uv) return;
    const key = `${m.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { material: m, cast: o.castShadow, receive: o.receiveShadow, items: [], total: 0 };
      buckets.set(key, b);
    }
    b.items.push(o);
    b.total += g.index ? g.index.count : g.attributes.position.count;
  });

  const rel = new THREE.Matrix4();
  let removed = 0;
  for (const b of buckets.values()) {
    if (b.items.length < 2) continue;
    const pos = new Float32Array(b.total * 3);
    const nor = new Float32Array(b.total * 3);
    const uv = new Float32Array(b.total * 2);
    let vp = 0;
    let up = 0;
    for (const o of b.items) {
      rel.multiplyMatrices(invRoot, o.matrixWorld);
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(rel);
      pos.set(g.attributes.position.array, vp);
      nor.set(g.attributes.normal.array, vp);
      uv.set(g.attributes.uv.array, up);
      vp += g.attributes.position.array.length;
      up += g.attributes.uv.array.length;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const merged = new THREE.Mesh(geo, b.material);
    merged.castShadow = b.cast;
    merged.receiveShadow = b.receive;
    merged.matrixAutoUpdate = false;
    merged.userData.baked = true;
    merged.name = 'baked-batch';
    for (const o of b.items) {
      if (o.parent) o.parent.remove(o);
      removed++;
    }
    root.add(merged);
  }
  return removed;
}

export function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry && !Array.from(geoCache.values()).includes(o.geometry)) {
      // Keep custom disposable geometry only if caller owns it; shared cache
      // geometries are flagged via userData.sharedGeometry.
      if (!o.geometry.userData.shared) o.geometry.dispose();
    }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (m.userData && m.userData.disposable) {
        for (const k of Object.keys(m)) {
          if (m[k] && m[k].isTexture) m[k].dispose();
        }
        m.dispose();
      }
    }
  });
}

// ---------- canvas textures ----------
export function canvasTexture(width, height, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 4;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return tex;
}

// A readable sign texture. auto-shrinks the text to fit.
export function signTexture(text, opts = {}) {
  const {
    width = 512,
    height = 160,
    bg = '#1f7a72',
    fg = '#fff7e6',
    border = null,
    borderWidth = 10,
    radius = 26,
    weight = 900,
    font = '"Trebuchet MS", "Arial Rounded MT Bold", "DejaVu Sans", sans-serif',
    stroke = null,
    strokeWidth = 8,
    subtitle = null,
    fit = 0.84,
  } = opts;
  return canvasTexture(width, height, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (bg !== 'transparent') {
      const r = Math.min(radius, h / 2);
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.arcTo(w, 0, w, h, r);
      ctx.arcTo(w, h, 0, h, r);
      ctx.arcTo(0, h, 0, 0, r);
      ctx.arcTo(0, 0, w, 0, r);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();
      if (border) {
        ctx.lineWidth = borderWidth;
        ctx.strokeStyle = border;
        ctx.stroke();
      }
    }
    const lines = subtitle ? 1 : 0;
    let fontSize = Math.floor(h * (subtitle ? 0.48 : 0.58));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const mainY = subtitle ? h * 0.43 : h * 0.53;
    const maxW = w * fit;
    do {
      ctx.font = `${weight} ${fontSize}px ${font}`;
      if (ctx.measureText(text).width <= maxW) break;
      fontSize -= 2;
    } while (fontSize > 14);
    if (stroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = stroke;
      ctx.strokeText(text, w / 2, mainY);
    }
    ctx.fillStyle = fg;
    ctx.fillText(text, w / 2, mainY);
    if (subtitle) {
      let subSize = Math.floor(h * 0.2);
      do {
        ctx.font = `700 ${subSize}px ${font}`;
        if (ctx.measureText(subtitle).width <= maxW) break;
        subSize -= 1;
      } while (subSize > 10);
      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.9;
      ctx.fillText(subtitle, w / 2, h * 0.8);
      ctx.globalAlpha = 1;
    }
  });
}

export function signPlane(text, width, height, opts = {}) {
  const tex = signTexture(text, opts);
  const m = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.82,
    metalness: 0,
    transparent: opts.bg === 'transparent',
    side: THREE.DoubleSide,
  });
  m.userData.disposable = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), m);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

export function radialGlowTexture(inner = 'rgba(255,240,180,1)', outer = 'rgba(255,240,180,0)', size = 128) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.5, inner.replace(/[\d.]+\)$/, '0.35)'));
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function glowSprite(color, scale = 4, opacity = 0.7) {
  const tex = radialGlowTexture(color, 'rgba(255,255,255,0)', 128);
  const m = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const s = new THREE.Sprite(m);
  s.scale.set(scale, scale, 1);
  return s;
}

// Deterministic seeded RNG for set dressing.
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// ---------- math / tween helpers ----------
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
export function angleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
