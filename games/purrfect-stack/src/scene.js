// Purrfect Stack — scene VARIANTS. The play platform is a cute BED whose
// MATTRESS TOP SURFACE IS y = 0 (cats stack from y=0 up; the physics ground
// plane is y=0). The bed travels to six kid-friendly scenes; each run rotates
// one variant. Statelessness: createScene() builds a fresh world per call and
// returns { group, update(dt,t), cameraRig, fog, background } — the same shape
// main.js consumes (it applies fog/background and drives cameraRig).
//
// Look: preserve the approved sunny cozy style — cream/peach palette, warm key
// light, bright fills, ONE shadow caster (PCFSoft), canvas textures. Space /
// moon / spaceship may have darker SKIES, but the bed + play zone stay brightly
// lit with warm fill — never gloomy (this is a kids' game). All randomness is
// fixed-seed / trig-based, never wall-clock.
import * as THREE from 'three';

export function createScene({ THREE: T, variant } = {}) {
  const THREE_ = T || THREE;
  const group = new THREE.Group();

  // ---------- shared constants ----------
  const BED = { w: 1.5, d: 1.1, mThick: 0.26 }; // kitten bed: width(x) / depth(z) / mattress thickness
  const FEET_Y = -1.15;                          // ground level: the bed base sits right on it

  // deterministic LCG (same seed every load — never wall-clock)
  let _seed = 20261213 >>> 0;
  const rand = () => ((_seed = (_seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  // small material helper (boring standard material)
  const mat = (color, roughness = 0.9, metalness = 0) =>
    new THREE_.MeshStandardMaterial({ color, roughness, metalness });

  // ============================================================
  //  CANVAS TEXTURE HELPERS (reused from the approved bedroom)
  // ============================================================
  function woodTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    const plankH = 64;
    for (let row = 0; row < 8; row++) {
      const j = Math.sin(row * 127.1) * 0.5 + Math.sin(row * 311.7) * 0.5;
      const base = 68 + j * 5;
      ctx.fillStyle = `hsl(${32 + j * 6}, 45%, ${base}%)`;
      ctx.fillRect(0, row * plankH, 512, plankH);
      ctx.strokeStyle = `hsla(${28 + j * 6}, 42%, ${base - 9}%, 0.45)`;
      for (let i = 0; i < 10; i++) {
        const gy = row * plankH + 6 + ((i * 37 + row * 53) % (plankH - 12));
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= 512; x += 64) ctx.lineTo(x, gy + Math.sin(x * 0.02 + i * 3 + row) * 2.5);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(160, 118, 74, 0.35)';
      ctx.fillRect(0, row * plankH, 512, 3);
      const jx = (row * 197) % 512;
      ctx.fillRect(jx, row * plankH, 3, plankH);
    }
    const tex = new THREE_.CanvasTexture(c);
    tex.colorSpace = THREE_.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE_.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.anisotropy = 4;
    return tex;
  }

  function grassTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#8ec96a';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) {
      const x = rand() * 256, y = rand() * 256;
      const l = 52 + rand() * 16;
      ctx.strokeStyle = `hsla(${96 + rand() * 18}, ${44 + rand() * 16}%, ${l}%, 0.5)`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 3, y - 3 - rand() * 4);
      ctx.stroke();
    }
    const tex = new THREE_.CanvasTexture(c);
    tex.colorSpace = THREE_.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE_.RepeatWrapping;
    tex.repeat.set(10, 10);
    tex.anisotropy = 4;
    return tex;
  }

  // sunny sky (window + porthole backdrop): warm blue, sun, 2 fluffy clouds
  function skyTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 300;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 300);
    grad.addColorStop(0, '#a8d8f0');
    grad.addColorStop(1, '#d8eefb');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 300);
    const sg = ctx.createRadialGradient(178, 74, 10, 178, 74, 70);
    sg.addColorStop(0, 'rgba(255, 238, 170, 0.95)');
    sg.addColorStop(0.4, 'rgba(255, 230, 150, 0.4)');
    sg.addColorStop(1, 'rgba(255, 230, 150, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(100, 0, 160, 160);
    ctx.fillStyle = '#ffdf7e';
    ctx.beginPath(); ctx.arc(178, 74, 26, 0, Math.PI * 2); ctx.fill();
    function cloud(cx, cy, s) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      for (const [dx, dy, r] of [[0, 0, 16], [14, -4, 12], [-14, -3, 12], [26, 2, 9], [-26, 3, 9]]) {
        ctx.beginPath(); ctx.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2); ctx.fill();
      }
    }
    cloud(70, 130, 1.1);
    cloud(190, 210, 0.8);
    const tex = new THREE_.CanvasTexture(c);
    tex.colorSpace = THREE_.SRGBColorSpace;
    return tex;
  }

  // starfield with a pastel planet (porthole / space-window backdrop)
  function spaceTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 1024; // 4x supersampled: the porthole magnifies this, 256px moired
    const ctx = c.getContext('2d');
    ctx.scale(4, 4);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#20204a');
    grad.addColorStop(1, '#2c2350');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = rand() * 256, y = rand() * 256, r = rand() * 1.4 + 0.3;
      ctx.fillStyle = `rgba(255,255,255,${0.5 + rand() * 0.5})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // a cute ringed planet
    const pg = ctx.createRadialGradient(176, 168, 4, 176, 168, 40);
    pg.addColorStop(0, '#ffd9b0');
    pg.addColorStop(1, '#e79ab0');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(176, 168, 34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,236,200,0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(176, 168, 54, 16, -0.5, 0, Math.PI * 2); ctx.stroke();
    const tex = new THREE_.CanvasTexture(c);
    tex.colorSpace = THREE_.SRGBColorSpace;
    return tex;
  }

  // paw-print texture for the kitten-bed base
  function pawTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f6e7d3';
    ctx.fillRect(0, 0, 256, 256);
    const paw = (x, y, s, rot) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(214, 138, 152, 0.75)';
      ctx.beginPath(); ctx.ellipse(0, 6, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
      for (const [tx, ty] of [[-11, -8], [-4, -13], [4, -13], [11, -8]]) {
        ctx.beginPath(); ctx.ellipse(tx, ty, 4.5, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };
    paw(60, 70, 1.1, 0.3); paw(180, 50, 0.9, -0.4); paw(120, 170, 1.2, 0.1);
    paw(220, 190, 0.8, 0.5); paw(40, 210, 0.7, -0.2);
    const tex = new THREE_.CanvasTexture(c);
    tex.colorSpace = THREE_.SRGBColorSpace;
    return tex;
  }

  // soft radial glow (floating-bed under-glow)
  function glowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255, 224, 178, 0.95)');
    g.addColorStop(0.45, 'rgba(255, 205, 155, 0.35)');
    g.addColorStop(1, 'rgba(255, 205, 155, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE_.CanvasTexture(c);
    tex.colorSpace = THREE_.SRGBColorSpace;
    return tex;
  }

  // ============================================================
  //  LIGHTING RIG — bright warm key + fills; ONE shadow caster
  // ============================================================
  const sun = new THREE_.DirectionalLight(0xfff2dc, 2.2);
  sun.position.set(5.2, 6.2, -2.6);
  sun.target.position.set(-0.6, 0.4, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0015;
  group.add(sun, sun.target);

  const hemi = new THREE_.HemisphereLight(0xcfe4ff, 0xf6e7d3, 0.9);
  group.add(hemi);
  const amb = new THREE_.AmbientLight(0xfff2dc, 0.7); // warm bounce so nothing goes gloomy
  group.add(amb);
  const fill = new THREE_.DirectionalLight(0xfff0dd, 0.7); // soft warm bounce from camera side
  fill.position.set(-1.5, 4.5, 9);
  fill.target.position.set(0, 1.5, -3);
  fill.castShadow = false;
  group.add(fill, fill.target);

  // ============================================================
  //  THE BED — play platform for EVERY variant. Mattress top = y 0.
  // ============================================================
  const woodLight = mat(0xd9b48a, 0.85);
  function buildBed() {
    const bed = new THREE.Group();
    group.add(bed);

    // mattress: TOP surface sits exactly at y = 0
    const mattress = new THREE.Mesh(
      new THREE_.BoxGeometry(BED.w, BED.mThick, BED.d),
      mat(0xfdf8ee, 0.95)
    );
    mattress.position.y = -BED.mThick / 2;
    mattress.castShadow = true; mattress.receiveShadow = true;
    bed.add(mattress);

    // kitten-bed base: a chunky paw-print condo block sitting on the ground
    const baseMat = mat(0xffffff, 0.9);
    baseMat.map = pawTexture();
    const base = new THREE.Mesh(new THREE_.BoxGeometry(BED.w, -BED.mThick - FEET_Y, BED.d), baseMat);
    base.position.y = (FEET_Y - BED.mThick) / 2;
    base.castShadow = true; base.receiveShadow = true;
    bed.add(base);

    // headboard at -Z (behind the stack; camera looks from +Z) with cat ears
    const headboard = new THREE.Mesh(new THREE_.BoxGeometry(BED.w, 0.7, 0.12), woodLight);
    headboard.position.set(0, 0.2, -(BED.d / 2) - 0.02);
    headboard.castShadow = true;
    bed.add(headboard);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE_.ConeGeometry(0.14, 0.26, 4), woodLight);
      ear.position.set(s * (BED.w / 2 - 0.16), 0.66, -(BED.d / 2) - 0.02);
      ear.rotation.y = Math.PI / 4;
      ear.castShadow = true;
      bed.add(ear);
    }

    // pillow tucked against the headboard (center of the play zone stays clear)
    const pillow = new THREE.Mesh(new THREE_.BoxGeometry(0.55, 0.14, 0.3), mat(0xf8d3b8, 1));
    pillow.position.set(0, 0.07, -(BED.d / 2) + 0.2);
    pillow.rotation.x = -0.16;
    pillow.castShadow = true;
    bed.add(pillow);

    // folded blanket at the foot corner (edge of the play zone)
    const blanket = new THREE.Mesh(new THREE_.BoxGeometry(0.42, 0.12, 0.32), mat(0x9fd8c0, 1));
    blanket.position.set(0.42, 0.06, BED.d / 2 - 0.22);
    blanket.castShadow = true;
    bed.add(blanket);

    return bed;
  }
  buildBed();

  // ============================================================
  //  SHARED ENVIRONMENT BITS
  // ============================================================
  // starfield as THREE.Points on a big sphere shell (deterministic)
  function makeStars(count, radius, color, size) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const k = i + 0.5;
      const phi = Math.acos(1 - 2 * k / count);
      const theta = Math.PI * (1 + Math.sqrt(5)) * k;
      const r = radius * (0.82 + rand() * 0.36);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE_.BufferGeometry();
    geo.setAttribute('position', new THREE_.BufferAttribute(pos, 3));
    const m = new THREE_.PointsMaterial({
      color, size, sizeAttenuation: true,
      transparent: true, opacity: 1, fog: false, depthWrite: false
    });
    return { points: new THREE_.Points(geo, m), mat: m };
  }

  // pastel planet, optional ring; returns { group, spin } for slow rotation
  function makePlanet(radius, color, x, y, z, ringColor) {
    const g = new THREE.Group();
    const p = new THREE.Mesh(new THREE_.SphereGeometry(radius, 24, 18), mat(color, 0.85));
    g.add(p);
    if (ringColor != null) {
      const ring = new THREE.Mesh(new THREE_.TorusGeometry(radius * 1.7, radius * 0.13, 8, 40), mat(ringColor, 0.8));
      ring.rotation.x = Math.PI / 2.2;
      g.add(ring);
    }
    g.position.set(x, y, z);
    return { group: g, spin: g };
  }

  // ============================================================
  //  PER-VARIANT ENVIRONMENT
  // ============================================================
  let fog = null;
  let background = null;
  const anim = { bunting: null, lamp: null, kite: null, planets: [], starMat: null, consoleLights: [], earth: null };

  function addGround(kind) {
    const g = new THREE.Mesh(
      new THREE_.PlaneGeometry(30, 30),
      kind === 'wood'
        ? new THREE_.MeshStandardMaterial({ map: woodTexture(), roughness: 0.7, metalness: 0 })
        : new THREE_.MeshStandardMaterial({ map: grassTexture(), roughness: 1 })
    );
    g.rotation.x = -Math.PI / 2;
    g.position.y = FEET_Y;
    g.receiveShadow = true;
    group.add(g);
    return g;
  }

  switch (variant) {
    // ---------------------------------------------------------- BEDROOM
    case 'bedroom': {
      addGround('wood');

      // cream back wall + peach left wall + white baseboards
      const backWall = new THREE.Mesh(new THREE_.PlaneGeometry(26, 10), mat(0xf7ead9, 0.95));
      backWall.position.set(0, FEET_Y + 5, -4.6);
      backWall.receiveShadow = true;
      group.add(backWall);
      const leftWall = new THREE.Mesh(new THREE_.PlaneGeometry(26, 10), mat(0xf8dfc9, 0.95));
      leftWall.rotation.y = Math.PI / 2;
      leftWall.position.set(-6.4, FEET_Y + 5, 0);
      leftWall.receiveShadow = true;
      group.add(leftWall);
      const baseMat = mat(0xfdfaf2, 0.9);
      const backBase = new THREE.Mesh(new THREE_.BoxGeometry(26, 0.32, 0.1), baseMat);
      backBase.position.set(0, FEET_Y + 0.16, -4.55);
      group.add(backBase);
      const leftBase = new THREE.Mesh(new THREE_.BoxGeometry(0.1, 0.32, 26), baseMat);
      leftBase.position.set(-6.35, FEET_Y + 0.16, 0);
      group.add(leftBase);

      // soft warm backdrop dome (stands in for a cozy enclosed room)
      const dome = new THREE.Mesh(
        new THREE_.SphereGeometry(55, 16, 12),
        new THREE_.MeshBasicMaterial({ color: 0xfdf3e3, side: THREE_.BackSide, fog: false })
      );
      group.add(dome);

      // sunny window on the back wall
      const winW = 2.6, winH = 3.0, winX = 3.1, winY = FEET_Y + 3.4, winZ = -4.55;
      const sky = new THREE.Mesh(
        new THREE_.PlaneGeometry(winW, winH),
        new THREE_.MeshBasicMaterial({ map: skyTexture(), fog: false })
      );
      sky.position.set(winX, winY, winZ + 0.01);
      group.add(sky);
      const frameMat = mat(0xfdfaf2, 0.7);
      const ft = 0.12, fd = 0.1;
      const bars = [
        [winW + ft * 2, ft, winX, winY + winH / 2 + ft / 2],
        [winW + ft * 2, ft, winX, winY - winH / 2 - ft / 2],
        [ft, winH, winX - winW / 2 - ft / 2, winY],
        [ft, winH, winX + winW / 2 + ft / 2, winY],
        [ft * 0.6, winH, winX, winY],
        [winW, ft * 0.6, winX, winY]
      ];
      for (const [bw, bh, bx, by] of bars) {
        const bar = new THREE.Mesh(new THREE_.BoxGeometry(bw, bh, fd), frameMat);
        bar.position.set(bx, by, winZ + 0.05);
        group.add(bar);
      }
      const sill = new THREE.Mesh(new THREE_.BoxGeometry(winW + 0.5, 0.1, 0.3), frameMat);
      sill.position.set(winX, winY - winH / 2 - 0.16, winZ + 0.12);
      group.add(sill);

      // pastel bunting across the back wall (sways)
      const bunting = new THREE.Group();
      group.add(bunting);
      const flagColors = [0xf2b8c1, 0xbfe3d0, 0xf8d3b8, 0xa8d8f0, 0xf2dfb8];
      const stringMat = mat(0xd9c4a8, 0.9);
      function buntingString(x0, y0, x1, y1, sag, count) {
        const pts = [];
        for (let i = 0; i <= 20; i++) {
          const k = i / 20;
          pts.push(new THREE_.Vector3(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * sag, -4.5));
        }
        const strCurve = new THREE_.CatmullRomCurve3(pts);
        bunting.add(new THREE_.Mesh(new THREE_.TubeGeometry(strCurve, 20, 0.012, 5), stringMat));
        for (let i = 1; i < count; i++) {
          const p = strCurve.getPoint(i / count);
          const flag = new THREE.Mesh(
            new THREE_.ConeGeometry(0.11, 0.26, 3),
            new THREE_.MeshStandardMaterial({ color: flagColors[i % flagColors.length], roughness: 0.95, side: THREE_.DoubleSide })
          );
          flag.rotation.x = Math.PI;
          flag.rotation.y = Math.PI / 6;
          flag.scale.z = 0.25;
          flag.position.set(p.x, p.y - 0.13, -4.48);
          bunting.add(flag);
        }
      }
      buntingString(-5.5, FEET_Y + 5.8, 0.4, FEET_Y + 5.4, 0.5, 12);
      buntingString(0.4, FEET_Y + 5.4, 5.8, FEET_Y + 5.9, 0.45, 11);
      anim.bunting = bunting;

      // bookshelf against the left wall
      const shelf = new THREE.Group();
      shelf.position.set(-5.9, FEET_Y, -1.2);
      shelf.rotation.y = Math.PI / 2;
      group.add(shelf);
      const shelfMat = mat(0xe6c9a0, 0.85);
      const shelfW = 1.8, shelfD = 0.42;
      for (const sy of [0.35, 1.05, 1.75]) {
        const board = new THREE.Mesh(new THREE_.BoxGeometry(shelfW, 0.07, shelfD), shelfMat);
        board.position.set(0, sy, 0);
        board.castShadow = true; board.receiveShadow = true;
        shelf.add(board);
      }
      for (const sx of [-shelfW / 2, shelfW / 2]) {
        const side = new THREE.Mesh(new THREE_.BoxGeometry(0.07, 1.9, shelfD), shelfMat);
        side.position.set(sx, 0.95, 0);
        side.castShadow = true;
        shelf.add(side);
      }
      const bookColors = [0xf29a9a, 0x8fc3e8, 0x8fd8a8, 0xf2cf7e, 0xc2a8e0, 0xf2b28a];
      let bi = 0;
      for (const sy of [0.35, 1.05, 1.75]) {
        let x = -shelfW / 2 + 0.14;
        while (x < shelfW / 2 - 0.2) {
          const bw = 0.09 + (Math.sin(bi * 71.3) * 0.5 + 0.5) * 0.07;
          const bh = 0.34 + (Math.sin(bi * 33.7) * 0.5 + 0.5) * 0.16;
          const book = new THREE.Mesh(new THREE_.BoxGeometry(bw, bh, 0.3), mat(bookColors[bi % bookColors.length], 0.9));
          book.position.set(x + bw / 2, sy + 0.035 + bh / 2, 0);
          book.rotation.z = bi % 7 === 6 ? 0.12 : 0;
          shelf.add(book);
          x += bw + 0.02;
          bi++;
        }
      }

      // bedside lamp (warm, gentle flicker — secondary, NO shadow)
      const lampX = -2.6, lampZ = -1.4;
      const stand = new THREE.Mesh(new THREE_.BoxGeometry(0.6, 0.7, 0.6), woodLight);
      stand.position.set(lampX, FEET_Y + 0.35, lampZ);
      stand.castShadow = true; stand.receiveShadow = true;
      group.add(stand);
      const lampBase = new THREE.Mesh(new THREE_.CylinderGeometry(0.08, 0.13, 0.44, 10), mat(0xc9a26a, 0.5, 0.2));
      lampBase.position.set(lampX, FEET_Y + 0.92, lampZ);
      lampBase.castShadow = true;
      group.add(lampBase);
      const shadeMat = new THREE_.MeshStandardMaterial({
        color: 0xffe6bd, roughness: 0.9, side: THREE_.DoubleSide, emissive: 0xffcf94, emissiveIntensity: 0.45
      });
      const shade = new THREE.Mesh(new THREE_.CylinderGeometry(0.2, 0.32, 0.4, 14, 1, true), shadeMat);
      shade.position.set(lampX, FEET_Y + 1.32, lampZ);
      group.add(shade);
      const bulb = new THREE.PointLight(0xffcf9e, 5, 8, 2);
      bulb.position.set(lampX, FEET_Y + 1.25, lampZ);
      bulb.castShadow = false; // the sun is the ONLY shadow caster
      group.add(bulb);
      const glow = new THREE.Mesh(new THREE_.SphereGeometry(0.08, 10, 8), new THREE_.MeshBasicMaterial({ color: 0xfff0d8 }));
      glow.position.copy(bulb.position);
      group.add(glow);
      anim.lamp = { light: bulb, shadeMat, base: 5 };

      fog = new THREE_.FogExp2(0xfdf3e3, 0.01);
      background = new THREE_.Color(0xfdf3e3);
      break;
    }

    // ---------------------------------------------------------- PARK
    case 'park': {
      addGround('grass');
      background = new THREE_.Color(0x9fd4f0); // blue sky
      fog = new THREE_.FogExp2(0xcdeaf7, 0.012);

      // smiling sun high in the sky
      const sunDisc = new THREE.Mesh(new THREE_.SphereGeometry(1.1, 20, 16), new THREE_.MeshBasicMaterial({ color: 0xffe07a, fog: false }));
      sunDisc.position.set(7.5, 8.5, -13);
      group.add(sunDisc);
      const sunGlow = new THREE.Mesh(new THREE_.SphereGeometry(1.7, 20, 16), new THREE_.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.35, fog: false }));
      sunGlow.position.copy(sunDisc.position);
      group.add(sunGlow);

      // 2-3 round trees around (kept clear of the bed)
      function tree(x, z, s) {
        const t = new THREE.Group();
        t.position.set(x, FEET_Y, z);
        const trunk = new THREE.Mesh(new THREE_.CylinderGeometry(0.16 * s, 0.2 * s, 1.1 * s, 8), mat(0xa9743f, 0.9));
        trunk.position.y = 0.55 * s;
        trunk.castShadow = true;
        t.add(trunk);
        const leaf = mat(0x6fbf5a, 0.95);
        for (const [dx, dy, dz, r] of [[0, 1.5, 0, 0.85], [-0.5, 1.2, 0.2, 0.6], [0.5, 1.25, -0.2, 0.62], [0.1, 1.95, 0, 0.55]]) {
          const blob = new THREE.Mesh(new THREE_.SphereGeometry(r * s, 14, 12), leaf);
          blob.position.set(dx * s, dy * s, dz * s);
          blob.castShadow = true;
          t.add(blob);
        }
        group.add(t);
      }
      tree(-4.4, -2.2, 1.15);
      tree(4.6, -1.6, 1.0);
      tree(-3.6, 2.4, 0.85);

      // a kite dancing in the sky (sways)
      const kite = new THREE.Group();
      const body = new THREE.Mesh(new THREE_.OctahedronGeometry(0.5), mat(0xf2869a, 0.8));
      body.scale.set(1, 1.5, 0.16);
      kite.add(body);
      // little tail bows
      const bowMat = mat(0xf2cf7e, 0.9);
      for (let i = 0; i < 3; i++) {
        const bow = new THREE.Mesh(new THREE_.BoxGeometry(0.12, 0.12, 0.02), bowMat);
        bow.position.set(0, -0.9 - i * 0.35, 0);
        bow.rotation.z = 0.6;
        kite.add(bow);
      }
      kite.position.set(3.2, 5.4, -3.2);
      group.add(kite);
      anim.kite = kite;
      break;
    }

    // ---------------------------------------------------------- BACKYARD
    case 'backyard': {
      addGround('grass');
      background = new THREE_.Color(0xa9dcf2);
      fog = new THREE_.FogExp2(0xd3ecf7, 0.012);

      // white picket fence across the back
      const fence = new THREE.Group();
      fence.position.set(0, FEET_Y, -3.6);
      group.add(fence);
      const picketMat = mat(0xfdfaf2, 0.85);
      const railMat = mat(0xf3ece0, 0.85);
      const nPickets = 15;
      for (let i = 0; i < nPickets; i++) {
        const x = -6 + (12 / (nPickets - 1)) * i;
        const picket = new THREE.Mesh(new THREE_.BoxGeometry(0.22, 1.1, 0.08), picketMat);
        picket.position.set(x, 0.55, 0);
        picket.castShadow = true;
        fence.add(picket);
        const cap = new THREE.Mesh(new THREE_.ConeGeometry(0.156, 0.18, 4), picketMat);
        cap.position.set(x, 1.19, 0);
        cap.rotation.y = Math.PI / 4;
        fence.add(cap);
      }
      for (const ry of [0.35, 0.85]) {
        const rail = new THREE.Mesh(new THREE_.BoxGeometry(12.4, 0.14, 0.06), railMat);
        rail.position.set(0, ry, -0.06);
        fence.add(rail);
      }

      // flower dots scattered on the grass (deterministic, clear of the bed)
      const petalColors = [0xf29a9a, 0xf2cf7e, 0xc2a8e0, 0xf2b8c1, 0xfffaf0];
      const stemMat = mat(0x5fa84a, 0.9);
      for (let i = 0; i < 22; i++) {
        const a = rand() * Math.PI * 2;
        const rr = 2.2 + rand() * 4.2;
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr * 0.7 - 0.4;
        if (Math.abs(x) < 1.6 && Math.abs(z) < 1.4) continue; // keep the bed clear
        const f = new THREE.Group();
        f.position.set(x, FEET_Y, z);
        const stem = new THREE.Mesh(new THREE_.CylinderGeometry(0.02, 0.02, 0.26, 5), stemMat);
        stem.position.y = 0.13;
        f.add(stem);
        const head = new THREE.Mesh(new THREE_.SphereGeometry(0.09, 10, 8), mat(petalColors[i % petalColors.length], 0.9));
        head.position.y = 0.3;
        f.add(head);
        group.add(f);
      }

      // cute grill off to one side
      const grill = new THREE.Group();
      grill.position.set(3.4, FEET_Y, -1.2);
      grill.rotation.y = -0.5;
      group.add(grill);
      const grillBodyMat = mat(0x3a3f4a, 0.5, 0.4);
      const bowl = new THREE.Mesh(new THREE_.SphereGeometry(0.5, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), grillBodyMat);
      bowl.rotation.x = Math.PI;
      bowl.position.y = 0.72;
      bowl.castShadow = true;
      grill.add(bowl);
      const lid = new THREE.Mesh(new THREE_.SphereGeometry(0.5, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.4), mat(0x2c313a, 0.4, 0.5));
      lid.position.y = 0.74;
      lid.castShadow = true;
      grill.add(lid);
      const knob = new THREE.Mesh(new THREE_.SphereGeometry(0.06, 8, 6), mat(0xc9a26a, 0.4, 0.3));
      knob.position.y = 1.2;
      grill.add(knob);
      const legGeo = new THREE_.CylinderGeometry(0.03, 0.03, 0.72, 6);
      for (const [lx, lz] of [[-0.3, -0.2], [0.3, -0.2], [0, 0.28]]) {
        const leg = new THREE.Mesh(legGeo, grillBodyMat);
        leg.position.set(lx, 0.36, lz);
        leg.castShadow = true;
        grill.add(leg);
      }
      break;
    }

    // ---------------------------------------------------------- SPACE
    case 'space': {
      // NO floor — bed floats in a bright starfield.
      background = new THREE_.Color(0x1b1b40); // deep-but-not-black indigo
      fog = new THREE_.FogExp2(0x232356, 0.014);

      const stars = makeStars(700, 46, 0xffffff, 0.5);
      group.add(stars.points);
      anim.starMat = stars.mat;
      // faint nebula tint: soft radial glow sprites (camera-facing, no hard seams)
      function nebulaSprite(color, x, y, z, scale, opacity) {
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,255,255,0.85)');
        g.addColorStop(0.45, 'rgba(255,255,255,0.30)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        const tex = new THREE_.CanvasTexture(c);
        tex.colorSpace = THREE_.SRGBColorSpace;
        const spr = new THREE_.Sprite(new THREE_.SpriteMaterial({
          map: tex, color, transparent: true, opacity, depthWrite: false, fog: false
        }));
        spr.position.set(x, y, z);
        spr.scale.set(scale, scale, 1);
        group.add(spr);
      }
      nebulaSprite(0x9a6ad0, -18, 9, -34, 34, 0.5);
      nebulaSprite(0x4f86c8, 20, -7, -30, 30, 0.45);
      nebulaSprite(0xd07ab0, 2, 15, -38, 26, 0.3);

      // 2-3 pastel planets, one ringed (slowly rotating)
      const p1 = makePlanet(2.4, 0xf6c8a0, -8.5, 3.2, -14, 0xf0a9c0); // ringed
      const p2 = makePlanet(1.5, 0xa8e0c8, 8.0, -1.5, -12);
      const p3 = makePlanet(1.0, 0xc9b8f0, 5.5, 5.0, -16);
      for (const p of [p1, p2, p3]) { group.add(p.group); anim.planets.push(p); }

      // soft glow disc under the floating bed
      const disc = new THREE.Mesh(
        new THREE_.PlaneGeometry(4.6, 3.6),
        new THREE_.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, fog: false })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(0, FEET_Y - 0.15, 0);
      group.add(disc);
      break;
    }

    // ---------------------------------------------------------- MOON
    case 'moon': {
      background = new THREE_.Color(0x070a18); // black sky
      fog = new THREE_.FogExp2(0x0b1024, 0.012);

      // gray cratered ground (bed planted on it)
      const ground = new THREE.Mesh(new THREE_.CircleGeometry(24, 48), mat(0x9a9aa6, 1));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = FEET_Y;
      ground.receiveShadow = true;
      group.add(ground);
      // flattened-sphere craters (shallow dark dents) + a few rocks
      const craterMat = mat(0x7c7c88, 1);
      const rockMat = mat(0x8a8a96, 1);
      for (let i = 0; i < 12; i++) {
        const a = rand() * Math.PI * 2;
        const rr = 2.6 + rand() * 9;
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        if (Math.abs(x) < 1.8 && Math.abs(z) < 1.6) continue; // keep bed clear
        const s = 0.3 + rand() * 0.7;
        const crater = new THREE.Mesh(new THREE_.SphereGeometry(s, 14, 10), craterMat);
        crater.scale.set(1, 0.16, 1);
        crater.position.set(x, FEET_Y + 0.01, z);
        crater.receiveShadow = true;
        group.add(crater);
      }
      for (let i = 0; i < 8; i++) {
        const a = rand() * Math.PI * 2;
        const rr = 2.2 + rand() * 7;
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        if (Math.abs(x) < 1.8 && Math.abs(z) < 1.6) continue;
        const rock = new THREE.Mesh(new THREE_.DodecahedronGeometry(0.12 + rand() * 0.16), rockMat);
        rock.position.set(x, FEET_Y + 0.06, z);
        rock.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        rock.castShadow = true;
        group.add(rock);
      }

      // stars + a small blue Earth in the black sky
      const stars = makeStars(600, 44, 0xffffff, 0.5);
      group.add(stars.points);
      anim.starMat = stars.mat;
      const earth = new THREE.Mesh(new THREE_.SphereGeometry(1.5, 24, 18), mat(0x4a90d9, 0.8));
      earth.position.set(-7.5, 7.5, -16);
      group.add(earth);
      const atmo = new THREE.Mesh(new THREE_.SphereGeometry(1.72, 24, 18), new THREE_.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.22, fog: false }));
      atmo.position.copy(earth.position);
      group.add(atmo);
      anim.earth = earth;
      break;
    }

    // ---------------------------------------------------------- SPACESHIP
    case 'spaceship': {
      background = new THREE_.Color(0x0c0c1e); // interior — dark but lit deck
      fog = new THREE_.FogExp2(0x14142c, 0.014);

      const hull = mat(0x8a90a4, 0.4, 0.6);
      const deckMat = mat(0x6f7688, 0.5, 0.5);

      // circular metal deck
      const deck = new THREE.Mesh(new THREE_.CylinderGeometry(6.2, 6.2, 0.3, 48), deckMat);
      deck.position.y = FEET_Y - 0.15;
      deck.receiveShadow = true;
      group.add(deck);
      // deck trim ring
      const trim = new THREE.Mesh(new THREE_.TorusGeometry(6.2, 0.14, 8, 48), hull);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = FEET_Y;
      group.add(trim);

      // panel greebles on the deck (deterministic little boxes/pipes)
      const greebleMat = mat(0x9aa0b4, 0.4, 0.6);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const rr = 3.4 + (i % 3) * 0.7;
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        if (Math.abs(x) < 1.8 && Math.abs(z) < 1.6) continue;
        const g = new THREE.Mesh(new THREE_.BoxGeometry(0.3 + rand() * 0.3, 0.16 + rand() * 0.2, 0.3), greebleMat);
        g.position.set(x, FEET_Y + 0.1, z);
        g.rotation.y = a;
        g.castShadow = true;
        group.add(g);
      }

      // back bulkhead wall with a big round porthole (stars + planet)
      const wall = new THREE.Mesh(new THREE_.BoxGeometry(13, 8.5, 0.4), mat(0x565c70, 0.6, 0.4));
      wall.position.set(0, FEET_Y + 4.0, -4.2);
      wall.receiveShadow = true;
      group.add(wall);
      const portR = 1.9;
      const portView = new THREE.Mesh(new THREE_.CircleGeometry(portR, 40), new THREE_.MeshBasicMaterial({ map: spaceTexture(), fog: false }));
      portView.position.set(0, FEET_Y + 3.4, -3.99); // 1cm off the wall face: was coplanar (z-fight)
      group.add(portView);
      const portFrame = new THREE.Mesh(new THREE_.TorusGeometry(portR + 0.05, 0.16, 10, 40), hull);
      portFrame.position.set(0, FEET_Y + 3.4, -3.98);
      group.add(portFrame);
      // a few bolts around the porthole
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const bolt = new THREE.Mesh(new THREE_.SphereGeometry(0.07, 8, 6), mat(0xc9cdd8, 0.4, 0.6));
        bolt.position.set(Math.cos(a) * (portR + 0.05), FEET_Y + 3.4 + Math.sin(a) * (portR + 0.05), -3.9);
        group.add(bolt);
      }

      // console with a few blinking emissive lights (emissive on PROP only)
      const console_ = new THREE.Group();
      console_.position.set(2.7, FEET_Y, -1.4);
      console_.rotation.y = -0.6;
      group.add(console_);
      const deskMat = mat(0x4a5064, 0.5, 0.4);
      const desk = new THREE.Mesh(new THREE_.BoxGeometry(1.5, 0.7, 0.7), deskMat);
      desk.position.y = 0.55;
      desk.castShadow = true; desk.receiveShadow = true;
      console_.add(desk);
      const panelTop = new THREE.Mesh(new THREE_.BoxGeometry(1.5, 0.1, 0.7), mat(0x2f3444, 0.4, 0.3));
      panelTop.position.set(0, 0.93, 0.02);
      panelTop.rotation.x = -0.35;
      console_.add(panelTop);
      const lightColors = [0x6ee7a0, 0xf2cf7e, 0xf2869a, 0x8fc3e8, 0xc2a8e0];
      for (let i = 0; i < 5; i++) {
        const lm = new THREE.MeshStandardMaterial({
          color: lightColors[i], emissive: lightColors[i], emissiveIntensity: 0.8, roughness: 0.4
        });
        const light = new THREE.Mesh(new THREE_.SphereGeometry(0.07, 10, 8), lm);
        light.position.set(-0.55 + i * 0.28, 0.99, 0.06);
        console_.add(light);
        anim.consoleLights.push({ mat: lm, phase: i * 1.1 });
      }
      break;
    }

    // ---------------------------------------------------------- fallback
    default:
      // unknown variant → bedroom (defensive; caller passes a known variant)
      addGround('wood');
      background = new THREE_.Color(0xfdf3e3);
      fog = new THREE_.FogExp2(0xfdf3e3, 0.01);
      break;
  }

  // ============================================================
  //  CAMERA RIG (API + behavior identical to the approved bedroom)
  // ============================================================
  const camera = new THREE_.PerspectiveCamera(50, 1, 0.1, 100);
  const CAM_BASE = new THREE_.Vector3(0.6, 2.4, 8.4);
  const LOOK_BASE = new THREE_.Vector3(0, 0.8, 0); // bed + stack sit mid-frame, not bottom third
  camera.position.copy(CAM_BASE);
  const lookCur = LOOK_BASE.clone();
  const par = { x: 0, y: 0, cx: 0, cy: 0 };

  const cameraRig = {
    camera,
    update(towerTopY = 0, dt = 1 / 60) {
      const rise = Math.max(0, towerTopY - 2) * 0.8;
      const targetY = LOOK_BASE.y + rise;
      const targetZ = CAM_BASE.z + rise * 0.55;
      const targetYCam = CAM_BASE.y + rise * 0.5;
      const k = Math.min(1, dt * 3);
      lookCur.y += (targetY - lookCur.y) * k;
      par.cx += (par.x - par.cx) * Math.min(1, dt * 5);
      par.cy += (par.y - par.cy) * Math.min(1, dt * 5);
      camera.position.x = CAM_BASE.x + par.cx * 0.45;
      camera.position.y = targetYCam + par.cy * 0.25;
      camera.position.z = targetZ;
      camera.lookAt(lookCur.x + par.cx * 0.1, lookCur.y, lookCur.z);
    },
    setParallax(px, py) {
      par.x = THREE_.MathUtils.clamp(px, -1, 1);
      par.y = THREE_.MathUtils.clamp(py, -1, 1);
    },
    resize(w, h) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  };

  // ============================================================
  //  PER-FRAME IDLE LIFE (cheap; NO per-frame allocations)
  // ============================================================
  function update(dt, t) {
    if (anim.bunting) {
      anim.bunting.rotation.z = Math.sin(t * 0.7) * 0.006;
      anim.bunting.position.y = Math.sin(t * 0.9 + 1.3) * 0.01;
    }
    if (anim.lamp) {
      const f = anim.lamp.base * (0.94 + 0.06 * Math.sin(t * 9.0) + 0.02 * Math.sin(t * 23.0));
      anim.lamp.light.intensity = f;
      anim.lamp.shadeMat.emissiveIntensity = 0.42 + 0.06 * Math.sin(t * 9.0);
    }
    if (anim.kite) {
      anim.kite.rotation.z = Math.sin(t * 1.3) * 0.18;
      anim.kite.position.x = 3.2 + Math.sin(t * 0.8) * 0.5;
      anim.kite.position.y = 5.4 + Math.sin(t * 1.1) * 0.25;
    }
    if (anim.planets.length) {
      for (let i = 0; i < anim.planets.length; i++) {
        anim.planets[i].spin.rotation.y = t * (0.06 + i * 0.02);
      }
    }
    if (anim.starMat) {
      anim.starMat.opacity = 0.78 + 0.22 * Math.sin(t * 2.0); // gentle twinkle
    }
    if (anim.earth) {
      anim.earth.rotation.y = t * 0.05;
    }
    if (anim.consoleLights.length) {
      for (const L of anim.consoleLights) {
        L.mat.emissiveIntensity = 0.5 + 0.5 * (0.5 + 0.5 * Math.sin(t * 3.0 + L.phase));
      }
    }
  }

  return { group, update, cameraRig, fog, background };
}