// Purrfect Stack — the magic bag. One coherent hierarchy: body, stars, seam
// and lid are siblings under `body`, so the wiggle (squash/stretch + sway)
// moves everything in sync. Stars sit offset above the lathe surface (opaque)
// so they never z-fight or blink. `hitProxy` is the bag-click input target.
import * as THREE from 'three';

const VELVET = 0x8a63c9;
const VELVET_DARK = 0x5f4394;
const GOLD = 0xf2c14e;

// Lathe profile of the sack: round belly → narrow neck → flared mouth.
// [radius, height] pairs; stars are placed against these radii.
const PROFILE = [
  [0.0, 0.0], [0.34, 0.0], [0.46, 0.1], [0.52, 0.3], [0.5, 0.52],
  [0.4, 0.7], [0.26, 0.8], [0.24, 0.86], [0.3, 0.92], [0.26, 0.96],
];

function radiusAt(y) {
  for (let i = 1; i < PROFILE.length; i++) {
    const [r0, y0] = PROFILE[i - 1];
    const [r1, y1] = PROFILE[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0 || 1);
  }
  return 0.26;
}

export function createMagicBag({ THREE: T }) {
  const group = new T.Group();
  const body = new T.Group(); // every visual part lives under here → in-sync wiggle
  group.add(body);

  const velvet = new T.MeshStandardMaterial({ color: VELVET, roughness: 0.95, metalness: 0 });
  const velvetDark = new T.MeshStandardMaterial({ color: VELVET_DARK, roughness: 0.95, metalness: 0 });
  const gold = new T.MeshStandardMaterial({
    color: GOLD, roughness: 0.35, metalness: 0.4,
    emissive: GOLD, emissiveIntensity: 0.15,
  });

  /* ---------- sack ---------- */
  const profile = PROFILE.map(([x, y]) => new T.Vector2(x, y));
  const sack = new T.Mesh(new T.LatheGeometry(profile, 28), velvet);
  sack.castShadow = true;
  body.add(sack);

  /* ---------- gold stars, offset above the surface ---------- */
  const star = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.075 : 0.032;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) star.moveTo(px, py); else star.lineTo(px, py);
  }
  star.closePath();
  const starGeo = new T.ExtrudeGeometry(star, { depth: 0.02, bevelEnabled: false });
  const STAR_SPOTS = [
    [0.4, 0.32], [1.7, 0.46], [2.9, 0.24], [4.1, 0.56], [5.2, 0.36],
  ];
  for (const [ang, y] of STAR_SPOTS) {
    const r = radiusAt(y) + 0.015;
    const m = new T.Mesh(starGeo, gold);
    m.position.set(Math.sin(ang) * r, y, Math.cos(ang) * r);
    m.lookAt(Math.sin(ang) * (r + 1), y, Math.cos(ang) * (r + 1));
    body.add(m);
  }

  /* ---------- glowing seam + mouth ---------- */
  const seam = new T.Mesh(new T.TorusGeometry(0.25, 0.035, 10, 24), gold.clone());
  seam.material.emissiveIntensity = 0.4;
  seam.rotation.x = Math.PI / 2;
  seam.position.y = 0.86;
  body.add(seam);

  const mouth = new T.Mesh(new T.CircleGeometry(0.2, 20), velvetDark);
  mouth.rotation.x = -Math.PI / 2;
  mouth.position.y = 0.855;
  body.add(mouth);

  const glow = new T.PointLight(0xb98cff, 2.2, 2.4, 2);
  glow.position.set(0, 0.95, 0);
  body.add(glow);

  /* ---------- lid on a hinge so it opens with the body ---------- */
  const lidPivot = new T.Group();
  lidPivot.position.set(0, 0.9, -0.18);
  body.add(lidPivot);
  const lid = new T.Mesh(new T.SphereGeometry(0.26, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), velvetDark);
  lid.scale.set(1, 0.5, 1);
  lid.position.set(0, 0.0, 0.18);
  lid.castShadow = true;
  lidPivot.add(lid);

  /* ---------- sparkle pool (world-space, hidden unless bursting) ---------- */
  const SPARKS = 60;
  const sparkGeo = new T.BufferGeometry();
  const sparkPos = new Float32Array(SPARKS * 3);
  const sparkCol = new Float32Array(SPARKS * 3);
  sparkGeo.setAttribute('position', new T.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new T.BufferAttribute(sparkCol, 3));
  const sparkMat = new T.PointsMaterial({
    size: 0.07, vertexColors: true, transparent: true,
    blending: T.AdditiveBlending, depthWrite: false,
  });
  const sparks = new T.Points(sparkGeo, sparkMat);
  sparks.visible = false;
  sparks.frustumCulled = false;
  group.add(sparks);
  const vel = new Float32Array(SPARKS * 3);
  const life = new Float32Array(SPARKS);

  function sparkleBurst(worldPos) {
    const local = group.worldToLocal(worldPos.clone());
    for (let i = 0; i < SPARKS; i++) {
      life[i] = 0.5 + Math.random() * 0.5;
      sparkPos[i * 3] = local.x;
      sparkPos[i * 3 + 1] = local.y;
      sparkPos[i * 3 + 2] = local.z;
      const a = Math.random() * Math.PI * 2;
      const up = 0.8 + Math.random() * 1.4;
      vel[i * 3] = Math.cos(a) * 0.5 * Math.random();
      vel[i * 3 + 1] = up;
      vel[i * 3 + 2] = Math.sin(a) * 0.5 * Math.random();
      sparkCol[i * 3] = 1; sparkCol[i * 3 + 1] = 0.85; sparkCol[i * 3 + 2] = 0.4;
    }
    sparks.visible = true;
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;
  }

  /* ---------- input proxy (invisible, generous for touch) ---------- */
  const hitProxy = new T.Mesh(
    new T.SphereGeometry(0.72, 10, 10),
    new T.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.set(0, 0.5, 0);
  group.add(hitProxy);

  /* ---------- state ---------- */
  let excitement = 0.3;
  let hover = false;
  let hoverScale = 1;
  let lidTarget = 0;

  function playPull() {
    lidTarget = -1.9;
    sparkleBurst(new T.Vector3(0, 1.0, 0).applyMatrix4(group.matrixWorld));
  }

  function playRecess() {
    lidTarget = 0;
  }

  function setExcitement(v) { excitement = Math.max(0, Math.min(1, v)); }
  function setHover(v) { hover = !!v; }

  function update(dt, t) {
    // Whole-body squash/stretch: every child moves together (in-sync wiggle).
    hoverScale += ((hover ? 1.07 : 1) - hoverScale) * Math.min(1, dt * 10);
    const w = 0.05 * excitement;
    body.scale.set(
      hoverScale * (1 + w * Math.sin(t * 6.1)),
      hoverScale * (1 - w * 0.9 * Math.sin(t * 6.1)),
      hoverScale * (1 + w * Math.sin(t * 6.1))
    );
    body.rotation.z = 0.06 * excitement * Math.sin(t * 3.2);
    body.position.y = 0.025 * excitement * Math.abs(Math.sin(t * 4.7));
    lidPivot.rotation.x += (lidTarget - lidPivot.rotation.x) * Math.min(1, dt * 8);
    glow.intensity = 1.6 + 1.2 * excitement + (hover ? 0.8 : 0);

    if (sparks.visible) {
      let alive = 0;
      for (let i = 0; i < SPARKS; i++) {
        if (life[i] <= 0) continue;
        alive++;
        life[i] -= dt;
        vel[i * 3 + 1] -= 2.2 * dt;
        sparkPos[i * 3] += vel[i * 3] * dt;
        sparkPos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        sparkPos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const f = Math.max(0, life[i]);
        sparkCol[i * 3] = f; sparkCol[i * 3 + 1] = f * 0.85; sparkCol[i * 3 + 2] = f * 0.4;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkGeo.attributes.color.needsUpdate = true;
      if (!alive) sparks.visible = false;
    }
  }

  return {
    group,
    hitProxy,
    holdPoint: new T.Vector3(0, 1.15, 0),
    update,
    playPull,
    playRecess,
    setExcitement,
    setHover,
    sparkleBurst,
  };
}