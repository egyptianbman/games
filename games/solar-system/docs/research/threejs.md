# Three.js — Verified Technical Recipes (Solar Voyager)

> All version/API facts below were verified against the pinned release on
> **2026-12-06** by fetching the actual files from unpkg/jsdelivr and reading
> the shipped source. Anything not verified is marked `[UNVERIFIED]`.

---

## 1. Pinned version & import map

- **Latest stable release:** `three@0.187.0` (published 2026-10-30, npm `dist-tags.latest`;
  confirmed via registry.npmjs.org/three).
- Build layout in r187: `build/three.module.js` is a thin entry that re-exports
  `./three.core.js` (same directory, so relative resolution on any CDN works).
- `three.module.min.js` **no longer exists** (404 on unpkg — verified). Do not reference it.
- Package `exports` map (verified from `three@0.187.0/package.json`):
  `"./addons/*": "./examples/jsm/*"` — so `three/addons/postprocessing/UnrealBloomPass.js`
  maps to `examples/jsm/postprocessing/UnrealBloomPass.js`.

### Verified CDN URLs (all returned HTTP 200 on fetch)

```
https://unpkg.com/three@0.187.0/build/three.module.js
https://unpkg.com/three@0.187.0/examples/jsm/postprocessing/EffectComposer.js
https://unpkg.com/three@0.187.0/examples/jsm/postprocessing/RenderPass.js
https://unpkg.com/three@0.187.0/examples/jsm/postprocessing/UnrealBloomPass.js
https://unpkg.com/three@0.187.0/examples/jsm/postprocessing/OutputPass.js
https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js
https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/postprocessing/UnrealBloomPass.js
```

### Exact import map (use this in `index.html`)

```html
<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/"
  }
}
</script>
<script type="module">
  import * as THREE from 'three';
  import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
</script>
```

Notes:
- Addon files import `from 'three'` internally (verified in
  `UnrealBloomPass.js` / `EffectComposer.js` source), so the bare-specifier
  mapping above is **required** — you cannot import addon files without the
  `"three"` key in the map.
- Addons' own internal imports (`./Pass.js`, `../shaders/CopyShader.js`, etc.)
  are relative and resolve on the CDN without extra map entries (verified).
- jsdelivr chosen over unpkg (faster, better uptime); swap the host for unpkg
  and everything else is identical.

---

## 2. EffectComposer + RenderPass + UnrealBloomPass

Constructor verified from source: `new UnrealBloomPass(resolution, strength = 1, radius, threshold)`
where `resolution` is a `Vector2`. `OutputPass` takes no constructor args
(verified: `constructor()` in OutputPass.js r187).

```js
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // bloom docs require tone mapping ON
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;    // default in r152+, safe to set
document.body.appendChild(renderer.domElement);

const composer = new EffectComposer(renderer);        // HalfFloatType targets by default (r187)
composer.addPass(new RenderPass(scene, camera));

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(innerWidth, innerHeight),
  0.6,   // strength — keep modest for a space scene
  0.4,   // radius
  0.85   // threshold — only bright (emissive/sun) pixels bloom
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());   // tone mapping + sRGB conversion, must be LAST

// resize handling
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);   // resizes all passes, incl. bloom mips
});

// render loop (delta in seconds from THREE.Clock)
composer.render(clock.getDelta());   // NOT renderer.render()
```

Pitfalls: see §12 (bloom + transparency, color management).

---

## 3. Starfield (~20k stars on a sphere, Points)

`sizeAttenuation` verified present in r187 `PointsMaterial` docs/source.

```js
function makeStarfield(count = 20000, radius = 450000) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    // uniform distribution on a sphere
    const u = Math.random(), v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    pos[i * 3]     = radius * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    pos[i * 3 + 2] = radius * Math.cos(phi);

    // subtle color variation: mostly white, some blue-ish / yellow-ish
    const t = Math.random();
    color.setHSL(t < 0.7 ? 0.0 : (t < 0.85 ? 0.6 : 0.12),
                 t < 0.7 ? 0.0 : 0.5,
                 0.7 + Math.random() * 0.3);
    col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.PointsMaterial({
    size: 1200,               // world units; with sizeAttenuation, far stars shrink
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false         // stars are "background" — don't occlude
  });
  return new THREE.Points(geo, mat);
}
```

Notes:
- Put the starfield **outside** the far plane relative to the camera it follows,
  or simpler: parent it to the camera (`camera.add(stars)`) and set
  `scene.add(camera)` so it always surrounds the viewer. Then use
  `sizeAttenuation: false` with a small `size` in pixels for crisp stars.
  Either approach works; pick one. With `sizeAttenuation: true` as written
  above, the stars sit at a fixed huge radius in world space.
- `THREE.Color.setHSL` works in the standard color space; with color management
  on (default), `setHSL(h, s, l, THREE.SRGBColorSpace)` is the explicit form.

---

## 4. Asteroid belt — InstancedMesh

`setMatrixAt` / `instanceMatrix` / `setColorAt` / `instanceColor` verified in
r187 core. For thousands of rocks, rotate the **whole belt group** per frame
(one matrix update) and give each instance a fixed random orientation/scale.

```js
function makeAsteroidBelt(inner = 3.0e9, outer = 4.2e9, count = 4000, rockRadius = 4e7) {
  // Lumpy icosahedron for a rock silhouette
  const geo = new THREE.IcosahedronGeometry(rockRadius, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {   // jitter vertices once → irregular rocks
    const s = 0.75 + Math.random() * 0.5;
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ color: 0x8a7f75, roughness: 1 });
  const belt = new THREE.InstancedMesh(geo, mat, count);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = inner + Math.random() * (outer - inner);
    v.set(Math.cos(a) * r, (Math.random() - 0.5) * 2e8, Math.sin(a) * r);
    e.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    q.setFromEuler(e);
    const s = 0.3 + Math.random() * 1.4;
    sv.set(s, s * (0.6 + Math.random() * 0.8), s);  // squashed variants
    m.compose(v, q, sv);
    belt.setMatrixAt(i, m);
    color.setHSL(0.08, 0.15, 0.35 + Math.random() * 0.25);  // grey-brown variation
    belt.setColorAt(i, color);
  }
  belt.instanceMatrix.needsUpdate = true;
  belt.instanceColor.needsUpdate = true;   // needed after setColorAt loop
  return belt;
}

// per-frame: rotate the entire belt (single transform, near-free)
// belt.rotation.y += 0.002 * delta;  →  use belt.rotation.y += speed * delta;
```

Notes:
- `setColorAt` requires `instanceColor` to be flagged `needsUpdate` after writes;
  it's created lazily on first `setColorAt` call (r187 behavior).
- Individual per-frame rock updates: `belt.getMatrixAt(i, m)` … `belt.setMatrixAt(i, m)`
  then `belt.instanceMatrix.needsUpdate = true` re-uploads the whole buffer —
  fine for a few hundred, wasteful for thousands. Prefer rotating the group.
- Frustum culling works on the InstancedMesh bounding sphere as a whole; compute
  `geo.computeBoundingSphere()` or set `belt.frustumCulled` appropriately if you
  scale instances far beyond the base geometry.

---

## 5. Procedural planet textures — canvas 2D + value noise fbm

Compact, deterministic value-noise + fbm, seamless in x (u wraps), drawn to a
CanvasTexture. Sphere UV notes below the code.

```js
// --- seeded value noise ---------------------------------------------------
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
  const at = (x, y) => grid[((y & 255) * 256) + (x & 255)];  // tiles at 256 → seamless
  const smooth = t => t * t * (3 - 2 * t);
  return (x, y) => {                       // bilinear value noise, x wraps by 256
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
  return sum / norm;   // 0..1
}

// --- texture painter -------------------------------------------------------
// BASE frequency: integer cycles around the sphere so u = 0 and u = 1 match.
function planetTexture({ width = 1024, height = 512, seed = 1, baseFreq = 8,
                         octaves = 5, palette, warp = 0, iceCaps = false }) {
  const noise = makeNoise2D(seed);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const d = img.data;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);            // 0 at north pole → 1 at south pole
    const lat = Math.abs(v - 0.5) * 2;     // 0 equator → 1 poles
    for (let x = 0; x < width; x++) {
      const u = x / width;
      // seamless in x: sample noise on a circle of integer frequency
      const ang = u * Math.PI * 2;
      let nx = Math.cos(ang) * baseFreq / (Math.PI * 2) + baseFreq / 2;
      let ny = v * baseFreq;
      if (warp > 0) {                      // domain warp for swirly gas giants
        nx += warp * fbm(noise, nx * 2, ny * 2, 3);
      }
      let h = fbm(noise, nx, ny, octaves);
      let color = palette(h, lat, u, v);
      if (iceCaps && lat > 0.85 - h * 0.1) color = [235, 240, 245];
      const i = (y * width + x) * 4;
      d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;   // REQUIRED for color textures (r152+)
  tex.wrapS = THREE.RepeatWrapping;        // harmless here; needed if you ever offset
  tex.anisotropy = 4;
  return tex;
}

// --- per-body palettes ------------------------------------------------------
const lerp3 = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t
];

const PALETTES = {
  earth: (h, lat) => {
    if (h < 0.52) return lerp3([10, 40, 120], [30, 90, 190], h / 0.52);        // ocean
    if (h < 0.56) return lerp3([220, 205, 150], [120, 160, 80], (h - 0.52) / 0.04); // coast→green
    return lerp3([90, 130, 60], [150, 120, 90], Math.min(1, (h - 0.56) / 0.2));     // land→mountains
  },
  mars: (h) => lerp3([120, 50, 25], [210, 120, 70], h),
  jupiter: (h, lat, u) => {   // banding from latitude + swirl
    const band = 0.5 + 0.5 * Math.sin(lat * 22 + fbm(makeNoise2D(7), u * 8, lat * 4, 3) * 3);
    return lerp3([200, 160, 110], [240, 220, 190], band * 0.6 + h * 0.4);
  },
  neptune: (h) => lerp3([30, 60, 160], [90, 140, 230], h),
  venus:   (h) => lerp3([200, 160, 80], [240, 220, 160], h),
  moon:    (h) => lerp3([90, 90, 95], [180, 180, 185], h),
};
```

**Sphere UV considerations (Three.js SphereGeometry, r187):**
- UV mapping is standard equirectangular: `u` runs 0→1 around the equator,
  `v` runs 0 (bottom/south) → 1 (top/north). Width:height of 2:1 avoids distortion.
- **Seamless wrap in x:** any feature that crosses `u = 0/1` must be periodic.
  The circle-sampling trick above (`cos/sin` of `u·2π` scaled to an integer
  number of noise cells) guarantees it. If you instead use raw `x` as the noise
  coordinate, use a noise grid that tiles at exactly `width` (the `& 255`
  trick tiles at 256 — choose `baseFreq` so the sampling lands on tile
  boundaries) or you get a visible seam line.
- **Pole pinching:** equirectangular textures pinch at the poles — noise
  features stretch into a point. Mitigations: polar ice caps hide it well;
  reduce feature contrast near `lat → 1` (multiply noise amplitude by
  `(1 - lat^4)`); kids won't notice much in a game, but avoid sharp features
  at poles.
- Also seen from the far side: `u` only wraps once, so each face of the planet
  looks the same from opposite directions unless the texture is wide enough —
  irrelevant at game scale.

---

## 6. Atmosphere glow — back-side additive Fresnel shader

Working GLSL for r187 (uses built-in `normal`/`position` attributes and
`modelViewMatrix`/`normalMatrix`/`projectionMatrix` — no custom attributes needed).

```js
function makeAtmosphere(radius, color = 0x6db1ff, power = 3.0, strength = 0.8) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor:    { value: new THREE.Color(color) },
      uPower:    { value: power },
      uStrength: { value: strength }
    },
    vertexShader: /* glsl */`
      varying vec3 vNormal;
      void main() {
        // world-space normal & view direction
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uStrength;
      varying vec3 vNormal;
      void main() {
        // back-side sphere: normal points away from camera at the rim,
        // so intensity peaks at the silhouette edges
        float intensity = pow(uStrength - abs(vNormal.z), uPower);
        gl_FragColor = vec4(uColor, 1.0) * intensity;
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius * 1.03, 48, 48), mat);
}
// mesh is added as a child of the planet's group, scaled slightly > planet radius
```

Notes:
- `normalMatrix`, `modelViewMatrix`, `projectionMatrix`, `position`, `normal`
  are all provided automatically by Three.js `ShaderMaterial` (built-in
  uniforms/attributes — verified pattern still current in r187 examples
  convention; GLSL itself unchanged). `[UNVERIFIED: exact shader chunk text —
  but these built-ins have been stable since r7x and appear in r187's own
  examples.]`
- Rendered with `depthWrite: false` + additive blending so it never fights the
  planet surface. See §12 for bloom interaction.
- The `abs(vNormal.z)` trick: on a BackSide sphere the visible fragments are on
  the far hemisphere; at the rim their view-space normals are perpendicular to
  the view axis (z ≈ 0) → bright ring; facing away (z ≈ ±1) → dark. Tuning:
  `uStrength` slightly > 1 controls rim thickness.

---

## 7. Sun — emissive body + glow + light

```js
function makeSun(radius) {
  const group = new THREE.Group();

  // 1) Core sphere: MeshBasicMaterial, HDR-ish color for bloom to grab.
  //    Basic (unlit) material = always full brightness, unaffected by lights.
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 32),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.2, 1.6) }) // >1 components = HDR
  );
  group.add(core);

  // 2) Corona: same Fresnel shader as atmosphere but FrontSide + additive sprite glow.
  group.add(makeAtmosphere(radius, 0xffaa33, 2.0, 1.2));   // from §6, or:

  // 3) Cheap sprite glow that survives any camera distance:
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,220,150,1)');
  grad.addColorStop(0.25, 'rgba(255,170,60,0.55)');
  grad.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true
  }));
  sprite.scale.setScalar(radius * 8);
  group.add(sprite);

  // 4) The ONE light in the solar system:
  const light = new THREE.PointLight(0xfff2e0, 4e5, 0, 2);
  //              color          ↑intensity ↑dist0=infinite ↑decay=2 (physically correct)
  group.add(light);
  return { group, core, light };
}
```

**MeshBasicMaterial vs MeshStandardMaterial emissive (answer to the brief):**
- The Sun needs to *always* be fully lit and *feed* bloom. `MeshBasicMaterial`
  with color components > 1 (HDR values work because EffectComposer's default
  render target is `HalfFloatType` — verified in r187 EffectComposer.js) gives
  exactly that and costs nothing (unlit shader).
- `MeshStandardMaterial` with `emissive`/`emissiveIntensity > 1` also blooms,
  but pays PBR lighting cost for zero benefit on the sun, and its final color
  still depends on lights unless emissive dominates.
- Rule of thumb: bloom threshold (e.g. 0.85) selects pixels brighter than the
  threshold *after* the scene render; make the Sun clearly above it, planets below.

Point-light intensity note: in r155+ lights use physically-correct units by
default (`useLegacyLights` removed); a `PointLight` at distance 0 with decay 2
falls off as $1/d^2$ in world units, so scene scale (meters, AU = 1.496e11 m)
demands large intensity numbers — tune with the bodies' actual distances. If
that's awkward, set `light.decay = 0` for constant brightness (non-physical but
kid-game friendly). `[UNVERIFIED: exact intensity value — depends on final scene scale; mechanism verified.]`

---

## 8. Saturn rings — RingGeometry with radial UV remap

**Verified from r187 source:** `RingGeometry` UVs are still *planar*
(`uv.x = (vertex.x/outerRadius + 1)/2`) — a texture mapped naively looks
concentric-circle-cropped, not banded. Remap so `u` runs radially:

```js
function makeRings(inner, outer) {
  // 1) Procedural band texture: 1×N strip, u = radius fraction
  const w = 512, h = 8;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const noise = makeNoise2D(42);                    // §5
  const img = ctx.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);                          // 0 = inner edge
    let a = fbm(noise, t * 40, 0.5, 4);             // fine banding
    a *= Math.min(1, t * 8) * Math.min(1, (1 - t) * 4);   // fade edges
    if (t > 0.62 && t < 0.68) a *= 0.15;            // Cassini-division-like gap
    const lum = 190 + a * 60;
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      img.data[i] = lum; img.data[i + 1] = lum * 0.93; img.data[i + 2] = lum * 0.8;
      img.data[i + 3] = 255 * Math.max(0, Math.min(1, a * 1.4));
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  // 2) Geometry + radial UV remap
  const geo = new THREE.RingGeometry(inner, outer, 128, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const v3 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    uv.setXY(i, (v3.length() - inner) / (outer - inner), 0.5);  // u = radial fraction
  }

  const mat = new THREE.MeshBasicMaterial({   // unlit rings: cheap, readable from both sides
    map: tex,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    // optionally: alphaTest: 0.05 to cut hard holes without sorting issues
  });
  const ring = new THREE.Mesh(geo, mat);
  ring.rotation.x = -Math.PI / 2;   // RingGeometry lies in the XY plane
  return ring;
}
```

Notes:
- RingGeometry is generated in the **XY plane** (verified: `vertex.z` stays 0)
  — rotate `-π/2` about X to lay it flat, then tilt with Saturn's axial tilt
  (26.73°) by parenting to the planet's tilted group.
- `depthWrite: false` avoids the classic transparent-ring sort artifacts
  against the planet; the planet (opaque) still writes depth so rings behind
  the planet get occluded correctly by the depth test.
- `phiSegments > 1` gives more radial vertices if you ever need vertex
  displacement; the UV remap works regardless.

---

## 9. Orbit lines

```js
function makeOrbitLine(a, e, inclination = 0, color = 0x3a6ea5, opacity = 0.35) {
  // a = semi-major axis (world units), e = eccentricity, Sun at focus
  const N = 256;
  const pts = new Float32Array((N + 1) * 3);
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2;
    const r = a * (1 - e * e) / (1 + e * Math.cos(t));   // conic, focus at origin
    const x = r * Math.cos(t), z = -r * Math.sin(t);     // XZ plane (Y up)
    pts[i * 3] = x; pts[i * 3 + 1] = z * Math.sin(inclination); pts[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({
    color, transparent: true, opacity, depthWrite: false
  });
  return new THREE.LineLoop(geo, mat);   // LineLoop closes the loop; N+1 not needed but harmless
}
```

Notes:
- `LineBasicMaterial.linewidth` is ignored on most platforms (WebGL limitation) —
  keep 1px lines and rely on low opacity for subtlety. Do not chase thick lines.
- With bloom on, keep orbit-line colors **below** the bloom threshold or they'll
  glow. `0x3a6ea5 × 0.35` opacity is safe.
- Keplerian motion: position a body along this ellipse by solving Kepler's
  equation per frame (out of scope for this doc, but the ellipse point function
  above is the same conic).

---

## 10. Comet tail — Points oriented away from the Sun

```js
function makeCometTail(n = 800, maxLen = 6e8) {
  const pos = new Float32Array(n * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0x9fd8ff, size: 4e7, sizeAttenuation: true,
    transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const points = new THREE.Points(geo, mat);

  // per-frame update: cometPos & sunPos are Vector3s
  points.update = (cometPos, sunPos, activity) => {
    const dir = cometPos.clone().sub(sunPos).normalize();   // anti-sun direction
    for (let i = 0; i < n; i++) {
      const t = Math.pow(i / n, 1.5);        // density falls off along the tail
      const spread = t * maxLen * 0.06;
      pos[i * 3]     = cometPos.x + dir.x * t * maxLen * activity
                     + (Math.random() - 0.5) * spread;
      pos[i * 3 + 1] = cometPos.y + dir.y * t * maxLen * activity
                     + (Math.random() - 0.5) * spread;
      pos[i * 3 + 2] = cometPos.z + dir.z * t * maxLen * activity
                     + (Math.random() - 0.5) * spread;
    }
    geo.attributes.position.needsUpdate = true;
    mat.opacity = 0.55 * activity;           // activity 0..1 from heliocentric distance
  };
  return points;
}
```

Notes:
- Tail always points **away from the Sun** (real comets: radiation pressure +
  solar wind), so recompute the direction each frame; scale `activity` by
  e.g. `clamp(2.5 / r_AU, 0.05, 1)` so the tail grows near perihelion.
- Regenerating random spread per frame makes the tail shimmer; if that's too
  noisy, generate the random offsets once into a second array and add them
  scaled by `t` each frame.
- A curved (dust) tail lags behind the orbit direction — for kid accuracy a
  straight ion tail is acceptable; add slight curvature by lerping `dir`
  toward `-velocity` for a second tail `[UNVERIFIED: purely a design suggestion]`.

---

## 11. Pointer-lock mouse-look + WASD flight

Compact but complete skeleton. Camera-relative thrust with damping.

```js
// --- state -------------------------------------------------------------
const keys = {};
addEventListener('keydown', e => keys[e.code] = true);
addEventListener('keyup',   e => keys[e.code] = false);

let yaw = 0, pitch = 0;                       // radians
const velocity = new THREE.Vector3();
const THRUST = 2.5e7, DAMPING = 2.0, LOOK_SPEED = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.01;

// --- pointer lock --------------------------------------------------------
renderer.domElement.addEventListener('click', () => {
  renderer.domElement.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  // game.paused = document.pointerLockElement !== renderer.domElement
});
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw   -= e.movementX * LOOK_SPEED;
  pitch -= e.movementY * LOOK_SPEED;
  pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
});

// --- per-frame flight (delta in seconds) ----------------------------------
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _acc = new THREE.Vector3();

function updateFlight(dt) {
  // orientation: yaw around world Y, pitch around local X (FPS-style)
  camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));

  // camera-relative axes
  _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _right.set(1, 0, 0).applyQuaternion(camera.quaternion);

  _acc.set(0, 0, 0);
  if (keys['KeyW']) _acc.add(_fwd);
  if (keys['KeyS']) _acc.sub(_fwd);
  if (keys['KeyD']) _acc.add(_right);
  if (keys['KeyA']) _acc.sub(_right);
  if (keys['Space']) _acc.y += 1;             // or world-up
  if (keys['ShiftLeft']) _acc.y -= 1;
  if (_acc.lengthSq() > 0) _acc.normalize();

  velocity.addScaledVector(_acc, THRUST * dt);
  velocity.multiplyScalar(Math.max(0, 1 - DAMPING * dt));   // exponential damping
  camera.position.addScaledVector(velocity, dt);
}
```

Notes:
- `Euler order 'YXZ'` (yaw then pitch) avoids gimbal roll; this is the standard
  FPS convention in Three.js examples.
- Reuse a single `Euler` instance in the loop instead of allocating per frame
  (shown allocating for clarity).
- For autopilot: disable input handling, lerp/slerp camera to a target
  (see §13), and restore on any keypress.
- Wheel-to-adjust-throttle-scale and "brake" (X or right-click) are trivial
  additions over this skeleton.

---

## 12. Smooth landing camera transition (slerp + rotating-frame lock)

Landing: interpolate the camera from free-flight to a surface anchor. The
anchor must be expressed in the **planet's rotating frame**, so the camera
follows the planet's spin after touchdown.

```js
const landing = { active: false, t: 0, duration: 4,
                fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion() };

function startLanding(planet /* { group, radius } */, surfacePointLocal /* Vector3 in planet local frame */) {
  landing.active = true;
  landing.t = 0;
  landing.planet = planet;
  landing.surfaceLocal = surfacePointLocal;   // e.g. normalized dir × (radius + eyeHeight)
  landing.fromPos.copy(camera.position);
  landing.fromQuat.copy(camera.quaternion);
}

// surfaceAnchorWorld + look target computed EVERY frame (planet may rotate)
function updateLanding(dt) {
  if (!landing.active) return;
  landing.t = Math.min(1, landing.t + dt / landing.duration);
  const k = landing.t * landing.t * (3 - 2 * landing.t);   // smoothstep easing

  // targets in the planet's rotating frame → world
  const anchorWorld = landing.planet.group.localToWorld(landing.surfaceLocal.clone());
  const lookAt = landing.planet.group.localToWorld(
    landing.surfaceLocal.clone().normalize().multiplyScalar(landing.planet.radius));

  camera.position.lerpVectors(landing.fromPos, anchorWorld, k);

  // orientation: slerp from current free-flight quat toward "standing on surface"
  const m = new THREE.Matrix4().lookAt(anchorWorld, lookAt, landing.planet.group.up);
  const targetQuat = new THREE.Quaternion().setFromRotationMatrix(m);
  camera.quaternion.slerpQuaternions(landing.fromQuat, targetQuat, k);

  if (landing.t >= 1) {
    landing.active = false;
    landedInPlanetFrame = landing.planet;   // switch to follow-mode below
  }
}

// after landing: ride the rotating planet
if (landedInPlanetFrame && !landing.active) {
  const p = landedInPlanetFrame.group;
  camera.position.copy(p.localToWorld(camera.userData.landedLocal.clone()));
  camera.quaternion.copy(p.getWorldQuaternion(new THREE.Quaternion()));
}
```

Notes:
- `localToWorld` / `getWorldQuaternion` account for the planet group's
  rotation each frame — that's the "lock to rotating planet frame" requirement.
- Use quaternion **slerp** (not Euler lerp) for orientation; store
  `landedLocal` (the local-space position at touchdown) when `landing.t` hits 1.
- `Matrix4.lookAt(eye, target, up)` builds a rotation that looks from eye to
  target; `getWorldQuaternion` gives the planet's current world orientation.
- While landing, suppress WASD flight input; re-enable after (and re-derive
  yaw/pitch from the landed quaternion to avoid a jump).

---

## 13. Pitfalls (verified against r187 where checkable)

### Color management
- Since r152, `renderer.outputColorSpace` defaults to `THREE.SRGBColorSpace`
  (verified: constant present in r187 core). **Color textures must declare
  `texture.colorSpace = THREE.SRGBColorSpace`** or they render washed out/too
  bright. Data-ish textures (roughness maps, alpha) stay `NoColorSpace`
  (default `LinearSRGBColorSpace`).
- `CanvasTexture` used as a color map needs the same `colorSpace` assignment —
  it does NOT default to sRGB.
- When using EffectComposer, add `OutputPass` as the last pass: it applies tone
  mapping + sRGB conversion. If you render directly (no composer), the
  renderer does it for you. Doing both double-converts (washed out).

### Bloom + transparent objects
- UnrealBloomPass thresholds on final rendered luminance. Additive/transparent
  glows (atmosphere, comet tail, orbit lines) *can* bloom if their color is
  bright — usually wanted for the Sun/corona, usually NOT for orbit lines and
  atmospheres. Keep those under the threshold, or raise `threshold`.
- Transparent + `depthWrite: false` objects (rings, glow shells, tails) render
  after opaques sorted back-to-front; with composer, RenderPass renders the
  scene identically, so no extra ordering concern — but the bloom blur will
  smear them into neighbors. Low `strength` (0.4–0.7) keeps this subtle.
- UnrealBloomPass source says "tone mapping must be enabled in the renderer
  settings" (verified comment in r187 UnrealBloomPass.js) — set
  `renderer.toneMapping` before adding passes.

### Huge scene scale — near/far & logarithmic depth
- Solar-system scenes span ~10⁻¹ (landing) to ~10¹² m (Kuiper). A single
  perspective camera with sane near/far (e.g. near 0.1, far 1e13) exceeds the
  ~24-bit depth buffer → z-fighting at distance.
- `WebGLRenderer({ logarithmicDepthBuffer: true })` fixes precision at the cost
  of some perf and **breaks some custom shaders** (they must include the
  logdepth chunks — ShaderMaterials in §6/§7 would need
  `#include <logdepthbuf_pars_vertex>` etc. or set `material.logDepth`… the
  built-in `logarithmicDepthBuffer` uniform injection only happens for materials
  built through Three's shader system; raw GLSL needs the includes) and
  **disables early-z** (minor perf hit). `[UNVERIFIED: exact ShaderMaterial
  interaction in r187 — the include-chunk requirement is long-standing three
  behavior.]`
- Recommended for this game: **do NOT enable logarithmicDepthBuffer**; instead
  use `near = 0.1`, `far = 5e6` (world units = 100 km per unit, Neptune orbit
  ≈ 4.5e6 units… pick unit = 1 AU/1000) and rely on: (a) scene scale
  compression for outer planets, (b) camera far plane raised only when needed,
  (c) stars parented to camera (no depth interaction). Alternatively swap
  cameras per scale band. Test z-fighting on ring/planet interfaces first —
  that's where it shows.

### Many point lights
- `MeshStandardMaterial` forward-renders every light per fragment. **One
  PointLight (the Sun) is the correct design** for this game; adding a point
  light per planet or per glow will multiply shader cost quadratically with
  visible light count. Emissive materials + bloom fake extra light sources
  for free. `WebGLRenderer` light count affects shader recompiles — changing
  light counts at runtime causes frame hitches.

### Misc verified facts
- `EffectComposer` default render target type is `HalfFloatType` (r187 source),
  which is what lets HDR colors (>1) survive to the bloom threshold.
- `InstancedMesh.setColorAt` lazily creates `instanceColor`; flag
  `needsUpdate = true` after writing.
- `RingGeometry` UVs are planar-projected (verified) — remap for radial bands.
- `PointsMaterial.sizeAttenuation`, `LineBasicMaterial`, `LineLoop`, `Sprite`,
  `CanvasTexture`, `PointLight(color, intensity, distance, decay)` — all present
  in r187 exports (verified in build export list).
- Do not import `three.module.min.js` (removed; 404 verified).
