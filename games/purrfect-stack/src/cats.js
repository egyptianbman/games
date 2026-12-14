// Purrfect Stack — procedural KITTEN factory (kitten recipe, evidence-backed).
// Unmistakably kitten: head ≈52% of sitting height on a pear-shaped body,
// low-set structured eyes with big irises, cheek ruffs, fat stub legs,
// big toe'd paws, flattened-sphere nose, gentle ω smile. Matte vinyl
// MeshStandard materials (no toon, no emissive face). Sitting → sploing
// pose tween; physics body is ONE flat box from birth.
// All randomness through the seeded rng passed to createCat.
import * as THREE from 'three';

export function createRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 12 handcrafted breeds — warm, light, toy-like. `iris` is the eye color
// (2 entries = odd-eyed pick per side); `pattern` drives subtle markings.
export const BREEDS = [
  { id: 'orange-tabby',   name: 'Orange Tabby',         fur: 0xe8963c, belly: 0xf6e7d3, stripe: 0xc9762e, pattern: 'stripes', iris: [0x7ab648] },
  { id: 'tuxedo',         name: 'Tuxedo',               fur: 0x4a4441, belly: 0xf4efe6, pattern: 'tuxedo', iris: [0x6aa84f] },
  { id: 'calico',         name: 'Calico',               fur: 0xf4efe6, belly: 0xfaf3e8, stripe: 0xe8963c, pattern: 'spots',   iris: [0xd98a2b] },
  { id: 'siamese',        name: 'Siamese Seal-Point',   fur: 0xf6e7d3, belly: 0xfaf0e0, stripe: 0x8a5a3b, pattern: 'points',  iris: [0x4a9fd4] },
  { id: 'gray',           name: 'Gray',                 fur: 0xb9b4ae, belly: 0xefe9e0, pattern: null,     iris: [0xd98a2b, 0x6aa84f] },
  { id: 'black',          name: 'Black',                fur: 0x3f3a37, belly: 0x655d57, pattern: null,     iris: [0xd9a53a] },
  { id: 'white-odd-eyed', name: 'White Odd-Eyed',       fur: 0xf4efe6, belly: 0xfaf6ee, pattern: null,     iris: [0x4a9fd4, 0xd98a2b], oddEyes: true },
  { id: 'cream',          name: 'Cream',                fur: 0xf0dcbe, belly: 0xfaf0dc, pattern: null,     iris: [0xa5652f] },
  { id: 'brown-mackerel', name: 'Brown Mackerel Tabby', fur: 0xa9805a, belly: 0xecdcc0, stripe: 0x7a5433, pattern: 'stripes', iris: [0x6aa84f] },
  { id: 'cow-spotted',    name: 'Cow-Spotted',          fur: 0xf4efe6, belly: 0xfaf3e8, stripe: 0x4a4441, pattern: 'spots',   iris: [0x4a9fd4, 0x7a4a2a] },
  { id: 'blue-point',     name: 'Blue Point',           fur: 0xece4d8, belly: 0xf6f0e6, stripe: 0x8b8f9a, pattern: 'points',  iris: [0x4a9fd4] },
  { id: 'ginger',         name: 'Ginger',               fur: 0xefa85a, belly: 0xf8e8d0, pattern: null,     iris: [0x6aa84f, 0xd98a2b] }
];

const PUPIL_COLOR = 0x2a1c12;   // dark brown, never pure black
const SCLERA_COLOR = 0xfffdf8;

// Shared geometry (built once per module load).
let G = null;
function geos() {
  if (G) return G;
  // pear-shaped sitting body (anti round-ball): wide hips, narrow chest
  const bodyPts = [
    [0.001, 0], [0.20, 0.015], [0.225, 0.09], [0.215, 0.18],
    [0.165, 0.30], [0.10, 0.395], [0.045, 0.435], [0.001, 0.45]
  ].map(([x, y]) => new THREE.Vector2(x, y));
  // tail: chunky S-curve rising from pivot (shared by all cats)
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.09, -0.075),
    new THREE.Vector3(0.02, 0.20, -0.035),
    new THREE.Vector3(0.01, 0.30, 0.045)
  ]);
  G = {
    sphere: new THREE.SphereGeometry(1, 20, 16),
    cone: new THREE.ConeGeometry(1, 1, 12),
    body: new THREE.LatheGeometry(bodyPts, 24),
    frontLeg: new THREE.CapsuleGeometry(0.055, 0.10, 4, 10),
    rearStub: new THREE.CapsuleGeometry(0.05, 0.09, 4, 10),
    tail: new THREE.TubeGeometry(tailCurve, 12, 0.045, 8),
    smile: new THREE.TorusGeometry(1, 0.10, 6, 12, Math.PI * 0.85),
    collar: new THREE.TorusGeometry(1, 0.055, 8, 24)
  };
  return G;
}

// soft accessory pastels — never more than one accessory per cat
const ACC_COLORS = [0xf2b8c1, 0x7fd1ae, 0xf8d3b8, 0xa8d8f0];

function mat(color, rough = 0.92) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function blob(geo, material, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(geo, material);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

export function createCat({ rng, scale, breedId } = {}) {
  const g = geos();
  scale = THREE.MathUtils.clamp(scale ?? 0.85 + rng() * 0.4, 0.85, 1.25);
  const breed = (breedId && BREEDS.find(b => b.id === breedId)) ||
    BREEDS[Math.floor(rng() * BREEDS.length)];

  const group = new THREE.Group();
  const furMat = mat(breed.fur, 0.90);
  const bellyMat = mat(breed.belly, 0.94);
  const cream = mat(0xfaf3e4, 0.94); // muzzle / paw tint

  // ---- body: pear lathe + cream belly patch (patch rides the body scale) ----
  const body = new THREE.Mesh(g.body, furMat);
  body.position.set(0, 0.02, 0.01);
  group.add(body);
  body.add(blob(g.sphere, bellyMat, 0.12, 0.15, 0.07, 0, 0.26, 0.13));

  // subtle markings
  if (breed.pattern === 'spots') {
    const patchMat = mat(breed.stripe, 0.92);
    const s = rng() < 0.5 ? 1 : -1;
    body.add(blob(g.sphere, patchMat, 0.10, 0.11, 0.09, 0.13 * s, 0.16, -0.08));
    body.add(blob(g.sphere, patchMat, 0.07, 0.07, 0.06, -0.14 * s, 0.30, 0.02));
  } else if (breed.pattern === 'stripes') {
    body.add(blob(g.sphere, mat(breed.stripe, 0.92), 0.09, 0.05, 0.07, 0, 0.40, -0.045));
  }

  // haunches
  const haunches = [];
  for (const s of [1, -1]) {
    const h = blob(g.sphere, furMat, 0.115, 0.105, 0.135, 0.150 * s, 0.115, -0.03);
    group.add(h);
    haunches.push(h);
  }
  // rear stubs (sploing only): scale ~0 while sitting
  const rearStubs = [];
  for (const s of [1, -1]) {
    const st = new THREE.Mesh(g.rearStub, furMat);
    st.position.set(0.17 * s, 0.045, -0.12);
    st.rotation.set(0, -0.6 * s, s * (Math.PI / 2 - 0.3));
    st.scale.setScalar(0.0001);
    group.add(st);
    rearStubs.push(st);
  }

  // front legs (groups; pivot at shoulder so sploing splays them)
  const legs = [];
  for (const s of [1, -1]) {
    const legGroup = new THREE.Group();
    legGroup.position.set(0.078 * s, 0.145, 0.175);
    legGroup.add(new THREE.Mesh(g.frontLeg, furMat));
    group.add(legGroup);
    legs.push(legGroup);
  }

  // paws: group per paw = pad + 3 MANDATORY toe bumps (+ sploing-only toe bean)
  const paws = [];
  const toeBeans = [];
  const beanMat = mat(0xf2a8b0, 0.85);
  for (const s of [1, -1]) {
    const pawGroup = new THREE.Group();
    pawGroup.position.set(0.078 * s, 0.048, 0.185);
    pawGroup.add(blob(g.sphere, cream, 0.075, 0.05, 0.085, 0, 0, 0));
    for (let i = 0; i < 3; i++) {
      pawGroup.add(blob(g.sphere, cream, 0.024, 0.020, 0.026, (i - 1) * 0.040, -0.006, 0.060));
    }
    const bean = blob(g.sphere, beanMat, 0.022, 0.022, 0.022, 0, 0.03, 0.05);
    bean.scale.setScalar(0.0001);
    pawGroup.add(bean);
    toeBeans.push(bean);
    group.add(pawGroup);
    paws.push(pawGroup);
  }

  // tail (pivot sways for idle; pose moves the pivot)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.20, -0.19);
  tailPivot.add(new THREE.Mesh(g.tail, furMat));
  const tailTip = blob(g.sphere, furMat, 0.055, 0.06, 0.055, 0.01, 0.30, 0.045);
  if (breed.pattern === 'points') tailTip.material = mat(breed.stripe, 0.92);
  tailPivot.add(tailTip);
  group.add(tailPivot);

  // ---- head group (head center at 0.60; head+ruff ≈ 0.62 wide > body 0.45) ----
  const head = new THREE.Group();
  head.position.set(0, 0.60, 0.02);
  head.rotation.z = (rng() - 0.5) * 0.12; // ≤ ±0.06 tilt
  group.add(head);

  head.add(blob(g.sphere, furMat, 0.29, 0.26, 0.26, 0, 0, 0)); // skull

  // cheek ruffs: 2 overlapping spheres per side, fanned outward
  for (const s of [1, -1]) {
    const ruffA = blob(g.sphere, furMat, 0.115, 0.095, 0.095, 0.185 * s, -0.075, 0.115);
    ruffA.rotation.z = -0.3 * s;
    const ruffB = blob(g.sphere, furMat, 0.09, 0.075, 0.075, 0.225 * s, -0.125, 0.075);
    ruffB.rotation.z = -0.3 * s;
    head.add(ruffA, ruffB);
  }

  // forehead stripes (tabby markings, subtle)
  if (breed.pattern === 'stripes') {
    const stripeMat = mat(breed.stripe, 0.92);
    head.add(blob(g.sphere, stripeMat, 0.016, 0.045, 0.02, 0, 0.20, 0.16));
    const sl = blob(g.sphere, stripeMat, 0.016, 0.040, 0.02, 0.06, 0.19, 0.15);
    sl.rotation.z = 0.25;
    const sr = blob(g.sphere, stripeMat, 0.016, 0.040, 0.02, -0.06, 0.19, 0.15);
    sr.rotation.z = -0.25;
    head.add(sl, sr);
  }

  // muzzle: cream base + 2 puffs + flattened-sphere nose (never a cone)
  head.add(blob(g.sphere, cream, 0.115, 0.075, 0.065, 0, -0.120, 0.230));
  head.add(blob(g.sphere, cream, 0.060, 0.052, 0.052, 0.050, -0.110, 0.250));
  head.add(blob(g.sphere, cream, 0.060, 0.052, 0.052, -0.050, -0.110, 0.250));
  head.add(blob(g.sphere, mat(0xe0788a, 0.7), 0.026, 0.020, 0.018, 0, -0.075, 0.285));

  // gentle smile: one wide, soft arc — two tiny arcs read as teeth at play scale
  const mouthMat = mat(0x8a6250, 0.9);
  const arc = new THREE.Mesh(g.smile, mouthMat);
  arc.scale.set(0.075, 0.045, 0.014);
  arc.position.set(0, -0.145, 0.288);
  arc.rotation.z = Math.PI;
  head.add(arc);

  // ears: big-base cones + inner ear (points breeds tint the inner ear)
  const ears = [];
  const innerMat = mat(breed.pattern === 'points' ? breed.stripe : 0xf2b0b8, 0.85);
  for (const s of [1, -1]) {
    const ear = new THREE.Group();
    ear.position.set(0.165 * s, 0.235, -0.01);
    ear.rotation.set(-0.1, 0, -0.45 * s);
    const outer = new THREE.Mesh(g.cone, furMat);
    outer.scale.set(0.085, 0.19, 0.05);
    const inner = new THREE.Mesh(g.cone, innerMat);
    inner.scale.set(0.052, 0.12, 0.032);
    inner.position.set(0, -0.010, 0.026);
    ear.add(outer, inner);
    head.add(ear);
    ears.push(ear);
  }

  // ---- eyes: LOW set on the skull (line ≈0.57 from crown), structured ----
  // iris ≈73% of sclera; catchlights SAME world side on both eyes (never
  // mirrored); skull clips the top of the iris (eye groups tilt back).
  const eyeGroups = [];
  const scleraMat = mat(SCLERA_COLOR, 0.4);
  const pupilMat = mat(PUPIL_COLOR, 0.28);
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xffffff }); // unlit, no emissive
  for (const s of [1, -1]) {
    const eg = new THREE.Group();
    eg.position.set(0.130 * s, -0.030, 0.185);
    eg.rotation.x = -0.12;
    const irisColor = breed.oddEyes && breed.iris.length > 1
      ? (s > 0 ? breed.iris[0] : breed.iris[1])
      : breed.iris[0];
    eg.add(blob(g.sphere, scleraMat, 0.074, 0.084, 0.044, 0, 0, 0));
    eg.add(blob(g.sphere, mat(irisColor, 0.3), 0.067, 0.080, 0.046, 0, 0, 0.028));
    eg.add(blob(g.sphere, pupilMat, 0.036, 0.048, 0.024, 0, 0.004, 0.052));
    eg.add(blob(g.sphere, hlMat, 0.017, 0.019, 0.011, 0.026, 0.030, 0.066));   // main
    eg.add(blob(g.sphere, hlMat, 0.008, 0.008, 0.006, -0.018, -0.028, 0.062)); // secondary
    head.add(eg);
    eyeGroups.push(eg);
  }

  // accessory ≤1: bow OR bell collar, under the chin (rides the head)
  const accRoll = rng();
  if (accRoll < 0.28) {
    const bowMat = mat(ACC_COLORS[Math.floor(rng() * ACC_COLORS.length)], 0.8);
    const bow = new THREE.Group();
    for (const s of [1, -1]) bow.add(blob(g.sphere, bowMat, 0.038, 0.026, 0.018, 0.036 * s, 0, 0));
    bow.add(blob(g.sphere, bowMat, 0.017, 0.017, 0.017, 0, 0, 0.004));
    bow.position.set(0, -0.225, 0.15);
    bow.rotation.x = -0.3;
    head.add(bow);
  } else if (accRoll < 0.45) {
    const collar = new THREE.Mesh(g.collar, mat(0xe8734a, 0.7));
    collar.scale.set(0.115, 0.115, 0.45);
    collar.rotation.x = Math.PI / 2 - 0.15;
    collar.position.set(0, -0.235, 0.02);
    head.add(collar);
    head.add(blob(g.sphere, mat(0xf2b23e, 0.5), 0.022, 0.022, 0.022, 0, -0.275, 0.13));
  }

  group.scale.setScalar(scale);
  group.updateMatrixWorld(true);

  // measured extents (stack-top math; sploing() overwrites height on landing)
  const box = new THREE.Box3().setFromObject(group);
  const height = box.max.y - Math.min(0, box.min.y);
  const radius = Math.max(Math.abs(box.min.x), box.max.x, Math.abs(box.min.z), box.max.z);

  // ---- physics spec: ONE flat box from birth (kittens always land sploing) ----
  const spec = {
    center: [0, 0.24 * scale, 0],
    parts: [
      { shape: 'box', half: [0.34 * scale, 0.24 * scale, 0.34 * scale], offset: [0, 0, 0] }
    ],
    mass: 1.2 * scale ** 3
  };

  // ---- pose tween: sitting (0) → sploing (1), overshoot easing ----
  let poseT = -1;          // <0 = idle sitting; else advances 0→1
  const SPLOING_DUR = 0.25;
  const SPL_HEIGHT = 0.50;
  const lerp = (a, b, e) => a + (b - a) * e;

  function easeOvershoot(k) {
    const c = 1.7; // back easing: dips past 1, settles at 1
    const x = k - 1;
    return 1 + (c + 1) * x * x * x + c * x * x;
  }

  // Applies the full pose for blend factor e (1 = sploing), from scratch each
  // frame so breathing/squash/sway layer on top without accumulating.
  function applyPose(e) {
    body.scale.set(1 + 0.2 * e, 1 - 0.45 * e, 1 + 0.2 * e);
    body.position.set(0, lerp(0.02, 0.01, e), 0.01);
    // head drops to the shoulders, chin up
    head.position.y = lerp(0.60, 0.24, e);
    head.rotation.x = 0.08 * e;
    // ears sweep back
    for (const ear of ears) ear.rotation.x = -0.1 - 0.4 * e;
    // front legs splay forward
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      legs[i].position.set(lerp(0.078, 0.15, e) * s, lerp(0.145, 0.055, e), lerp(0.175, 0.19, e));
      legs[i].rotation.set((-Math.PI / 2 + 0.15) * e, 0, -0.5 * s * e);
    }
    // paws slide out & flatten, toe beans appear
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      paws[i].position.set(lerp(0.078, 0.19, e) * s, lerp(0.048, 0.04, e), lerp(0.185, 0.24, e));
      paws[i].children[0].scale.y = 0.05 - 0.015 * e;
      toeBeans[i].scale.setScalar(Math.max(0.0001, 0.022 * e));
    }
    // haunches flatten & widen; rear stubs pop out
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      haunches[i].scale.set(0.115, 0.105 - 0.042 * e, 0.135);
      haunches[i].position.set(lerp(0.150, 0.18, e) * s, lerp(0.115, 0.075, e), -0.03);
      rearStubs[i].scale.setScalar(Math.max(0.0001, e));
    }
    // tail drops and wraps to one side
    tailPivot.position.set(0, lerp(0.20, 0.06, e), lerp(-0.19, -0.17, e));
    tailPivot.rotation.set(0.3 * e, 0, -1.35 * e);
  }

  function sploing() {
    if (poseT < 0) poseT = 0; // idempotent; callable mid-air
  }

  // ---- squash tween: BODY only (never the head), elastic, ~0.25 s ----
  let squashT = -1;
  function squash() { squashT = 0; }

  // ---- idle life ----
  const phase = rng() * Math.PI * 2;
  const swaySpeed = 1.2 + rng() * 0.8;
  const swayAmp = 0.10 + rng() * 0.10;
  let blinkTimer = 1.5 + rng() * 3.5;
  let blinkT = -1;

  const result = { group, spec, height, radius, breedId: breed.id, update, squash, sploing };

  function update(dt, t) {
    // pose tween
    if (poseT >= 0 && poseT < 1) {
      poseT = Math.min(1, poseT + dt / SPLOING_DUR);
      if (poseT >= 1) result.height = SPL_HEIGHT * scale; // stack-top math reads this
    }
    applyPose(poseT < 0 ? 0 : easeOvershoot(poseT));
    // tail sway (idle; calmed once landed)
    const sway = swayAmp * (1 - 0.6 * Math.max(0, poseT));
    tailPivot.rotation.z += Math.sin(t * swaySpeed + phase) * sway;
    tailPivot.rotation.y = Math.sin(t * swaySpeed * 0.6 + phase * 1.7) * sway * 0.5;
    // breathing: body y only, layered on pose
    body.scale.y *= 1 + Math.sin(t * 2.1 + phase) * 0.02;
    head.position.y += Math.sin(t * 2.1 + phase) * 0.006;
    // blink: y-squash whole eye group to 0.08 over 0.16 s
    if (blinkT >= 0) {
      blinkT += dt;
      const k = blinkT / 0.16;
      const lid = k < 0.5 ? 1 - k * 2 : (k - 0.5) * 2;
      for (const eg of eyeGroups) eg.scale.y = Math.max(0.08, lid);
      if (k >= 1) { blinkT = -1; blinkTimer = 2 + rng() * 4; }
    } else {
      blinkTimer -= dt;
      if (blinkTimer <= 0) blinkT = 0;
    }
    // landing squash-stretch: body compress then elastic settle (~0.25 s)
    if (squashT >= 0) {
      squashT += dt;
      let sy, sxz;
      if (squashT < 0.07) {
        const k = squashT / 0.07;
        sy = 1 + (0.72 - 1) * k;
        sxz = 1 + (1.18 - 1) * k;
      } else {
        const k = Math.min(1, (squashT - 0.07) / 0.18);
        sy = 0.72 + 0.28 * (1 - Math.exp(-7 * k) * Math.cos(12 * k));
        sxz = 1 + (1 - sy) * (0.18 / 0.28);
      }
      body.scale.set(body.scale.x * sxz, body.scale.y * sy, body.scale.z * sxz);
      if (squashT >= 0.25) squashT = -1;
    }
  }

  return result;
}