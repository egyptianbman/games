// js/ship.js — low-poly player spaceship attached to the camera.
// Three view modes (chase / close / cockpit) cycled with V, smooth transitions,
// idle bob, engine glow pulse, and bank into horizontal turns (yaw rate from
// camera). Cockpit view is a detailed bridge: framed canopy with tinted glass,
// layered dashboard with emissive instrument screens, backlit button banks,
// side consoles, overhead switch panel, warm cabin fill, zero roll.

import * as THREE from 'three';
import { shipScale, SCALE_STATE } from './data/scale.js';
const MODES = ['chase', 'close', 'cockpit'];
const PRESETS = {
  chase:   { pos: new THREE.Vector3(0, -0.7, -3.7), scale: 1.0 },
  close:   { pos: new THREE.Vector3(0, -0.9, -4.4), scale: 1.6 },
  cockpit: { pos: new THREE.Vector3(0, 0, 0),       scale: 1.0 },
};
const BANK_MAX = THREE.MathUtils.degToRad(8);
const TWO_PI = Math.PI * 2;

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(150,215,255,0.75)');
  grd.addColorStop(1, 'rgba(60,140,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createShip(camera) {
  const rig = new THREE.Group();
  const shipAttitude = new THREE.Quaternion(); // world attitude held while free-looking
  // subtle fill light so the hull reads even when backlit (only the nearby ship is in range)
  const fill = new THREE.PointLight(0xcfd8e8, 2.2, 12, 2);
  fill.position.set(0, 0.9, 1.6);
  rig.add(fill);
  const ship = new THREE.Group(); // inner: bob + bank, without touching mode transitions
  rig.add(ship);

  const hullMat = new THREE.MeshStandardMaterial({ color: 0xc9d2da, metalness: 0.1, roughness: 0.9 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x3a4250, metalness: 0.4, roughness: 0.6 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xd96f32, metalness: 0.35, roughness: 0.55 });
  const ventralMat = new THREE.MeshStandardMaterial({ color: 0x79828e, metalness: 0.45, roughness: 0.6 });
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffe2b8, toneMapped: false });

  // ---------- exterior (facing -Z) — slim, elongated, starship-flavored ----------
  const exterior = new THREE.Group();
  ship.add(exterior);

  // slender central hull: long thin capsule along Z
  const spineHull = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 1.5, 6, 12), hullMat);
  spineHull.rotation.x = Math.PI / 2;
  spineHull.position.z = 0.15;
  exterior.add(spineHull);

  // forward saucer: flattened disc, gently pointed at the bow
  const saucer = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 8), hullMat);
  saucer.scale.set(1, 0.2, 0.95);
  saucer.position.set(0, 0.02, -0.75);
  exterior.add(saucer);

  // bow probe: small cone extending from the saucer tip
  const bowProbe = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.35, 10), darkMat);
  bowProbe.rotation.x = -Math.PI / 2; // cone +Y → -Z
  bowProbe.position.set(0, 0, -1.3);
  exterior.add(bowProbe);

  // bridge dome on the saucer (dark, no blue glass)
  const bridge = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), darkMat);
  bridge.scale.set(1, 0.6, 1.3);
  bridge.position.set(0, 0.1, -0.6);
  exterior.add(bridge);

  // secondary nacelles on swept pylons — keeps a readable silhouette from behind
  for (const side of [1, -1]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.035, 0.2), darkMat);
    pylon.position.set(side * 0.38, 0, 0.42);
    pylon.rotation.y = side * 0.22; // sweep back
    exterior.add(pylon);

    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.95, 12), hullMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(side * 0.66, 0, 0.45);
    exterior.add(nacelle);

    // nacelle cap ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 8, 14), accentMat);
    ring.position.set(side * 0.66, 0, 0.0);
    exterior.add(ring);

    // nacelle fin
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.2, 0.26), accentMat);
    fin.position.set(side * 0.66, 0.12, 0.78);
    exterior.add(fin);
    // panel ribs, intake ring, warm side window strip
    for (const z of [0.2, 0.45, 0.7]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.006, 6, 14), darkMat);
      rib.position.set(side * 0.66, 0, z);
      exterior.add(rib);
    }
    const intake = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.016, 6, 14), darkMat);
    intake.position.set(side * 0.66, 0, -0.01);
    exterior.add(intake);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.016, 0.55), winMat);
    strip.position.set(side * 0.757, 0.015, 0.45);
    exterior.add(strip);
  }

  // ---------- hull detail pass ----------
  // panel-seam rings around the spine
  for (const z of [-0.4, -0.05, 0.35, 0.7]) {
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.008, 6, 14), darkMat);
    seam.position.set(0, 0, z);
    exterior.add(seam);
  }
  // two-tone hull: darker ventral plank, dorsal ridge
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.03, 1.35), ventralMat);
  belly.position.set(0, -0.098, 0.2);
  exterior.add(belly);
  const dorsalRidge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, 1.25), hullMat);
  dorsalRidge.position.set(0, 0.105, 0.2);
  exterior.add(dorsalRidge);
  // warm emissive window strips flanking the spine
  for (const side of [1, -1]) {
    const spineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.014, 0.95), winMat);
    spineStrip.position.set(side * 0.106, 0.012, 0.2);
    exterior.add(spineStrip);
  }
  // saucer rim ring + dorsal panel
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.485, 0.013, 6, 24), darkMat);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1, 0.95, 1);
  rim.position.set(0, 0.02, -0.75);
  exterior.add(rim);
  const saucerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.012, 0.5), ventralMat);
  saucerPanel.position.set(0, 0.105, -0.85);
  saucerPanel.rotation.x = 0.12;
  exterior.add(saucerPanel);
  // comm dish on a short mast, dorsal spine aft of the saucer
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6), darkMat);
  mast.position.set(0, 0.145, -0.28);
  exterior.add(mast);
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 5, 0, TWO_PI, 0, Math.PI * 0.42), hullMat);
  dish.position.set(0, 0.19, -0.28);
  dish.rotation.x = -2.2; // bowl faces up-forward
  exterior.add(dish);
  // engineering greeble cluster: small dark boxes + ventral tanks aft
  const greebleGeo = new THREE.BoxGeometry(0.045, 0.04, 0.07);
  for (const [gx, gy, gz, gr] of [
    [0.09, 0.06, 0.62, 0.3], [0.11, -0.02, 0.7, -0.4], [0.07, 0.09, 0.72, 1.2],
    [-0.1, 0.04, 0.66, -0.8], [-0.08, -0.05, 0.76, 0.5], [0.02, -0.1, 0.6, 0.9],
  ]) {
    const gb = new THREE.Mesh(greebleGeo, darkMat);
    gb.position.set(gx, gy, gz);
    gb.rotation.set(gr, gr * 0.7, 0);
    exterior.add(gb);
  }
  for (const side of [1, -1]) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.09, 4, 8), darkMat);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(side * 0.06, -0.1, 0.88);
    exterior.add(tank);
  }
  // navigation strobes: red port (−X), green starboard (+X), atop the intake rings
  const strobeMats = [];
  for (const [side, col] of [[-1, 0xff3020], [1, 0x20ff50]]) {
    const sm = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
    const st = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), sm);
    st.position.set(side * 0.66, 0.115, -0.04);
    exterior.add(st);
    strobeMats.push({ m: sm, base: new THREE.Color(col) });
  }

  // engine glow sprites (additive) at the nacelle rears
  const glowTex = makeGlowTexture();
  const glows = [];
  for (const side of [1, -1]) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0x9fd8ff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    sprite.position.set(side * 0.66, 0, 0.98);
    sprite.scale.setScalar(0.32);
    exterior.add(sprite);
    glows.push(sprite);
  }

  // small cyan deflector glow at the bow
  const deflector = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0x45e8d0, transparent: true, opacity: 0.28,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  deflector.position.set(0, 0, -1.45);
  deflector.scale.setScalar(0.08);
  exterior.add(deflector);

  // ---------- cockpit interior (cockpit mode only): detailed bridge deck ----------
  const interior = new THREE.Group();
  interior.visible = false;
  ship.add(interior);

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x23262c, metalness: 0.4, roughness: 0.75 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x3d434c, metalness: 0.5, roughness: 0.6 });
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.55, roughness: 0.55 });
  const dashMat2 = new THREE.MeshStandardMaterial({ color: 0x1e2126, metalness: 0.5, roughness: 0.65 });

  // ---------- canopy: framed windscreen with struts, tinted glass, defog line ----------
  const canopy = new THREE.Group();
  interior.add(canopy);

  // A-pillars, raked outward at the base
  const pillarGeo = new THREE.BoxGeometry(0.034, 1.05, 0.05);
  for (const side of [1, -1]) {
    const pillar = new THREE.Mesh(pillarGeo, frameMat);
    pillar.position.set(side * 0.54, 0.0, -0.62);
    pillar.rotation.z = side * -0.16;
    canopy.add(pillar);
    // corner gusset up in the top corners
    const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.045), frameMat);
    gusset.position.set(side * 0.47, 0.345, -0.62);
    gusset.rotation.z = side * 0.5;
    canopy.add(gusset);
  }
  // header beam + slanted overhead brow
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.045, 0.055), frameMat);
  topBeam.position.set(0, 0.36, -0.62);
  canopy.add(topBeam);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 0.16), dashMat2);
  brow.position.set(0, 0.415, -0.50);
  brow.rotation.x = 0.55;
  canopy.add(brow);
  // lower cowl with a thin warm defog glow line along its top edge
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.09, 0.12), dashMat2);
  cowl.position.set(0, -0.375, -0.56);
  cowl.rotation.x = 0.35;
  canopy.add(cowl);
  const defogLine = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.005, 0.005),
    new THREE.MeshBasicMaterial({ color: 0x8a4f22, toneMapped: false }));
  defogLine.position.set(0, -0.335, -0.51);
  canopy.add(defogLine);

  // glass tint + faint diagonal reflection streak (both barely-there)
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5),
    new THREE.MeshBasicMaterial({
      color: 0x9db8d8, transparent: true, opacity: 0.045,
      depthWrite: false, side: THREE.FrontSide,
    }));
  glass.position.set(0, 0.02, -0.80);
  glass.renderOrder = 5;
  canopy.add(glass);

  const streakC = document.createElement('canvas');
  streakC.width = streakC.height = 256;
  {
    const g = streakC.getContext('2d');
    const grd = g.createLinearGradient(0, 256, 256, 0);
    grd.addColorStop(0.0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.42, 'rgba(255,255,255,0)');
    grd.addColorStop(0.5, 'rgba(210,225,245,0.10)');
    grd.addColorStop(0.58, 'rgba(255,255,255,0)');
    grd.addColorStop(1.0, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
  }
  const streakTex = new THREE.CanvasTexture(streakC);
  streakTex.colorSpace = THREE.SRGBColorSpace;
  const streak = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5),
    new THREE.MeshBasicMaterial({
      map: streakTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    }));
  streak.position.set(0, 0.02, -0.79);
  streak.renderOrder = 6;
  canopy.add(streak);

  // ---------- instrument screen textures (canvas, drawn once) ----------
  function screenBase(w, h, bg) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { tex, g, w, h };
  }
  // Live instrument screens: canvases redrawn on a throttle (~9 Hz) from the
  // telemetry main.js passes in opts.cockpit. AU convention (data/scale.js):
  // helioUnits(au) = 80*au (Sun at origin, no offset), so au = r / 80, clamped ≥ 0.
  const plotScr = screenBase(320, 176, '#050d14');
  const hdgScr = screenBase(256, 160, '#071018');
  const staScr = screenBase(256, 160, '#0a0f0a');
  let screenAcc = 0;

  const PLOT_LOGMAX = Math.log10(1 + 70); // covers out to 70 AU
  const auOf = (r) => Math.max(0, r / 80);

  function drawPlot(ck) {
    const g = plotScr.g, w = plotScr.w, h = plotScr.h;
    g.fillStyle = '#050d14';
    g.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2 + 6;
    const maxR = Math.min(cx, cy) - 12;
    // faint log-spaced range rings
    g.strokeStyle = 'rgba(70,150,120,0.25)';
    g.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      g.beginPath(); g.arc(cx, cy, maxR * frac, 0, TWO_PI); g.stroke();
    }
    // sun at center
    g.fillStyle = '#ffd27a';
    g.beginPath(); g.arc(cx, cy, 4, 0, TWO_PI); g.fill();
    // live bodies from current world positions
    let nearName = null;
    for (const { body, group } of ck.bodies) {
      const p = group.position;
      const r = Math.sqrt(p.x * p.x + p.z * p.z);
      const t = Math.min(Math.log10(1 + auOf(r)) / PLOT_LOGMAX, 1);
      const ang = Math.atan2(p.z, p.x);
      const x = cx + Math.cos(ang) * t * maxR;
      const y = cy + Math.sin(ang) * t * maxR;
      const near = body.id === ck.nearestId;
      g.fillStyle = near ? '#e8f0f8' : '#68b8e8';
      g.beginPath(); g.arc(x, y, near ? 3 : 2, 0, TWO_PI); g.fill();
      if (near) {
        g.strokeStyle = '#e08a3c';
        g.beginPath(); g.arc(x, y, 6, 0, TWO_PI); g.stroke();
        g.fillStyle = '#e0b060';
        g.font = '10px monospace';
        g.fillText(body.name, x + 9, y + 3);
        nearName = body.name;
      }
    }
    // ship marker at camera world (x,z), with heading tick (0 = −Z = up-plot)
    const cam = ck.camWorld;
    const cr = Math.sqrt(cam.x * cam.x + cam.z * cam.z);
    const ct = Math.min(Math.log10(1 + auOf(cr)) / PLOT_LOGMAX, 1);
    const cang = Math.atan2(cam.z, cam.x);
    const sx = cx + Math.cos(cang) * ct * maxR;
    const sy = cy + Math.sin(cang) * ct * maxR;
    const ha = (ck.headingDeg - 90) * Math.PI / 180;
    g.strokeStyle = '#e08a3c';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + Math.cos(ha) * 11, sy + Math.sin(ha) * 11);
    g.stroke();
    g.fillStyle = '#e08a3c';
    g.beginPath(); g.arc(sx, sy, 2.5, 0, TWO_PI); g.fill();
    // labels
    g.fillStyle = '#78c860';
    g.font = '11px monospace';
    g.fillText('NAV — SOL SYSTEM', 8, 14);
    g.fillStyle = '#5fe0c8';
    g.fillText(nearName ? 'TGT ' + nearName.toUpperCase() : 'TGT ---', 8, h - 8);
    g.fillStyle = '#e0b060';
    g.fillText(ck.sunAU.toFixed(2) + ' AU', w - g.measureText(ck.sunAU.toFixed(2) + ' AU').width - 8, h - 8);
    plotScr.tex.needsUpdate = true;
  }

  function drawSta(ck, speed) {
    const g = staScr.g, w = staScr.w, h = staScr.h;
    g.fillStyle = '#0a0f0a';
    g.fillRect(0, 0, w, h);
    g.font = '11px monospace';
    let nearName = '—';
    for (const { body } of ck.bodies) {
      if (body.id === ck.nearestId) { nearName = body.name; break; }
    }
    const auStr = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
    let nearDistStr = '—';
    if (ck.nearestDist !== null && ck.nearestDist !== undefined) {
      const ndAU = ck.nearestDist / 80;
      nearDistStr = ndAU >= 0.01 ? auStr(ndAU) + ' AU' : ck.nearestDist.toFixed(0) + ' U';
    }
    const pct = Math.max(ck.sunLight * 100, 0.01);
    const pctStr = pct >= 10000 ? pct.toExponential(1) + '%'
      : pct >= 100 ? Math.round(pct) + '%'
      : pct.toFixed(2) + '%';
    const rows = [
      ['DIST SUN', auStr(ck.sunAU) + ' AU', '#e0b060'],
      ['NEAREST', nearName + '  ' + nearDistStr, '#5fe0c8'],
      ['SPEED', speed.toFixed(1) + ' U/S', '#78c860'],
      ['SUNLIGHT', pctStr, '#e08a3c'],
    ];
    rows.forEach(([k, v, col], i) => {
      const y = 22 + i * 25;
      g.fillStyle = '#90a0a8';
      g.fillText(k, 10, y);
      g.fillStyle = col;
      g.fillText(v, 10, y + 13);
    });
    // sunlight bar, log-scaled (0.01% … 10000% of Earth's)
    const t = Math.min(Math.max((Math.log10(pct) + 2) / 4, 0.03), 1);
    g.fillStyle = '#90a0a8';
    g.font = '9px monospace';
    g.fillText('SUNLIGHT — LOG', 10, h - 28);
    g.strokeStyle = 'rgba(144,160,168,0.4)';
    g.strokeRect(10, h - 22, w - 20, 12);
    g.fillStyle = '#e08a3c';
    g.fillRect(12, h - 20, (w - 24) * t, 8);
    staScr.tex.needsUpdate = true;
  }

  function drawHdg(ck) {
    const g = hdgScr.g, w = hdgScr.w, h = hdgScr.h;
    g.fillStyle = '#071018';
    g.fillRect(0, 0, w, h);
    const cx = 64, cy = h / 2 + 4, R = 48;
    const hdg = ck.headingDeg;
    // rotating compass card
    g.strokeStyle = '#e08a3c';
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, R, 0, TWO_PI); g.stroke();
    for (let b = 0; b < 360; b += 30) {
      const phi = (b - hdg - 90) * Math.PI / 180; // bearing b sits (b−hdg) clockwise from top
      const major = b % 90 === 0;
      g.strokeStyle = major ? '#e0b060' : 'rgba(224,138,60,0.55)';
      g.lineWidth = major ? 2 : 1;
      g.beginPath();
      g.moveTo(cx + Math.cos(phi) * (R - (major ? 10 : 6)), cy + Math.sin(phi) * (R - (major ? 10 : 6)));
      g.lineTo(cx + Math.cos(phi) * R, cy + Math.sin(phi) * R);
      g.stroke();
      if (major) {
        const letter = ['N', 'E', 'S', 'W'][b / 90];
        g.fillStyle = '#5fe0c8';
        g.font = '10px monospace';
        g.fillText(letter, cx + Math.cos(phi) * (R - 19) - 3, cy + Math.sin(phi) * (R - 19) + 4);
      }
    }
    // fixed lubber line at top + heading needle
    g.fillStyle = '#e08a3c';
    g.beginPath();
    g.moveTo(cx, cy - R + 12);
    g.lineTo(cx - 4, cy - R + 4);
    g.lineTo(cx + 4, cy - R + 4);
    g.closePath();
    g.fill();
    // readout column
    g.fillStyle = '#5fe0c8';
    g.font = '16px monospace';
    g.fillText(hdg.toFixed(1) + '°', 132, 62);
    g.font = '10px monospace';
    g.fillStyle = '#90a0a8';
    g.fillText('ECLIPTIC HDG', 132, 80);
    g.fillText('0 = −Z', 132, 94);
    g.fillStyle = '#78c860';
    g.fillText('NAV LINK OK', 132, 118);
    hdgScr.tex.needsUpdate = true;
  }

  const screenMat = (t) => new THREE.MeshBasicMaterial({ map: t, toneMapped: false });

  // ---------- dashboard: layered panels with depth ----------
  const dash = new THREE.Group();
  dash.position.set(0, -0.24, -0.56);
  dash.rotation.x = -0.42;
  interior.add(dash);

  // main instrument face
  dash.add(new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.22, 0.03), panelMat));
  // upper cowl lip overhanging toward the pilot (layered depth)
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.028, 0.09), dashMat);
  lip.position.set(0, 0.115, 0.028);
  lip.rotation.x = 0;
  dash.add(lip);
  // lower fascia, angled away
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.11, 0.02), dashMat2);
  fascia.position.set(0, -0.155, -0.028);
  fascia.rotation.x = -0.5;
  dash.add(fascia);
  // side wings wrapping toward the console edges
  for (const side of [1, -1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.19, 0.028), dashMat);
    wing.position.set(side * 0.64, -0.01, -0.075);
    wing.rotation.y = side * 0.62;
    dash.add(wing);
  }

  // instrument screens with dark bezels (screens sit on the face at z=0.016)
  function addScreen(tex, w, h, x, y) {
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.018, h + 0.018, 0.008), dashMat2);
    bezel.position.set(x, y, 0.016);
    dash.add(bezel);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMat(tex));
    scr.position.set(x, y, 0.021);
    dash.add(scr);
  }
  addScreen(plotScr.tex, 0.27, 0.145, 0, 0.035);
  addScreen(hdgScr.tex, 0.20, 0.125, -0.30, 0.037);
  addScreen(staScr.tex, 0.20, 0.125, 0.30, 0.037);

  // orange accent strip — primary strip light along the dash top edge
  const stripA = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.008, 0.008),
    new THREE.MeshBasicMaterial({ color: 0xd96f32, toneMapped: false }));
  stripA.position.set(0, 0.115, 0.076);
  dash.add(stripA);
  // fainter secondary strip low on the fascia
  const stripB = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.005, 0.005),
    new THREE.MeshBasicMaterial({ color: 0x6e421c, toneMapped: false }));
  stripB.position.set(0, -0.106, 0.018);
  dash.add(stripB);

  // backlit button banks: instanced, varied colors, two rows + lamp pairs
  const btnPalette = [
    0x2e6e42, 0x2e6e42, 0x8a6f28, 0x35566e, 0x6e352c, 0x4a5560, 0x4a5560, 0x8a6f28,
  ];
  const BTN_COLS = 26, BTN_ROWS = 2;
  const btnGeo = new THREE.BoxGeometry(0.015, 0.011, 0.009);
  const btns = new THREE.InstancedMesh(btnGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), BTN_COLS * BTN_ROWS);
  {
    const m = new THREE.Matrix4();
    let i = 0;
    const col = new THREE.Color();
    for (let r = 0; r < BTN_ROWS; r++) {
      for (let c = 0; c < BTN_COLS; c++) {
        m.makeTranslation(-0.475 + c * 0.0305, -0.055 - r * 0.022, 0.018);
        btns.setMatrixAt(i, m);
        col.setHex(btnPalette[(c * 3 + r * 5) % btnPalette.length]);
        btns.setColorAt(i, col);
        i++;
      }
    }
    btns.instanceMatrix.needsUpdate = true;
    btns.instanceColor.needsUpdate = true;
  }
  dash.add(btns);

  // indicator lamps flanking the center screen (2 columns x 3)
  const lampGeo = new THREE.CircleGeometry(0.0055, 10);
  const lamps = new THREE.InstancedMesh(lampGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 6);
  {
    const m = new THREE.Matrix4();
    const lampCols = [0x78c860, 0xe0b060, 0x78c860, 0xc85840, 0x5fe0c8, 0x78c860];
    const col = new THREE.Color();
    let i = 0;
    for (const x of [-0.165, 0.165]) {
      for (let r = 0; r < 3; r++) {
        m.makeTranslation(x, 0.075 - r * 0.022, 0.017);
        lamps.setMatrixAt(i, m);
        col.setHex(lampCols[i]);
        lamps.setColorAt(i, col);
        i++;
      }
    }
    lamps.instanceMatrix.needsUpdate = true;
    lamps.instanceColor.needsUpdate = true;
  }
  dash.add(lamps);

  // toggle switch cluster, right of the button banks
  for (let s = 0; s < 4; s++) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.006), dashMat2);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.016, 0.004),
      new THREE.MeshBasicMaterial({ color: 0x9aa4ac, toneMapped: false }));
    const x = 0.375 + s * 0.028;
    base.position.set(x, -0.055, 0.017);
    lever.position.set(x, -0.049, 0.021);
    lever.rotation.x = s % 2 ? 0.55 : -0.55;
    dash.add(base, lever);
  }

  // ---------- side consoles hinting wrap-around at the view edges ----------
  for (const side of [1, -1]) {
    const console3d = new THREE.Group();
    console3d.position.set(side * 0.60, -0.20, -0.62);
    console3d.rotation.y = side * -0.85;
    interior.add(console3d);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.30), dashMat);
    console3d.add(body);
    const topPanel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 0.26), dashMat2);
    topPanel.position.set(0, 0.083, 0);
    topPanel.rotation.x = side * 0.06;
    console3d.add(topPanel);
    // small screen + button row on the console top
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.09), screenMat(side > 0 ? staScr.tex : hdgScr.tex));
    scr.position.set(0, 0.091, -0.02);
    scr.rotation.x = -Math.PI / 2 + 0.12;
    console3d.add(scr);
    for (let b = 0; b < 5; b++) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.012),
        new THREE.MeshBasicMaterial({ color: btnPalette[(b * 2 + (side > 0 ? 1 : 3)) % btnPalette.length], toneMapped: false }));
      bl.position.set(-0.08 + b * 0.04, 0.091, 0.09);
      console3d.add(bl);
    }
  }

  // ---------- overhead switch panel at the very top edge ----------
  const overhead = new THREE.Group();
  overhead.position.set(0, 0.325, -0.56);
  overhead.rotation.x = 0.65;
  interior.add(overhead);
  overhead.add(new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.02, 0.16), dashMat2));
  {
    const sw = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.014, 0.012),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 8);
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    for (let i = 0; i < 8; i++) {
      m.makeTranslation(-0.14 + (i % 4) * 0.093, -0.014, -0.035 + Math.floor(i / 4) * 0.07);
      sw.setMatrixAt(i, m);
      col.setHex(i % 3 === 0 ? 0x8a6f28 : 0x3d444c);
      sw.setColorAt(i, col);
    }
    sw.instanceMatrix.needsUpdate = true;
    sw.instanceColor.needsUpdate = true;
    overhead.add(sw);
  }

  // ---------- control stick silhouette peeking at bottom center ----------
  const stick = new THREE.Group();
  stick.position.set(0.09, -0.42, -0.33);
  stick.rotation.x = -0.12;
  interior.add(stick);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.2, 10), dashMat2);
  grip.position.y = 0.1;
  stick.add(grip);
  const gripTop = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), dashMat2);
  gripTop.position.y = 0.2;
  stick.add(gripTop);
  const stickBtn = new THREE.Mesh(new THREE.CircleGeometry(0.006, 10),
    new THREE.MeshBasicMaterial({ color: 0xc85840, toneMapped: false }));
  stickBtn.position.set(0, 0.215, 0.019);
  stickBtn.rotation.x = -0.5;
  stick.add(stickBtn);

  // ---------- interior lighting: dim warm fill, local range only ----------
  const consoleLight = new THREE.PointLight(0xd9b48a, 0.32, 1.3, 2);
  consoleLight.position.set(0, -0.08, -0.30);
  interior.add(consoleLight);
  const canopyLight = new THREE.PointLight(0x8aa0c0, 0.22, 1.4, 2);
  canopyLight.position.set(0, 0.22, -0.4);
  interior.add(canopyLight);

  // ---------- state ----------
  camera.add(rig);
  let mode = 'chase';
  let elapsed = 0;
  let bank = 0;
  let prevYaw = null;
  let scale = PRESETS.chase.scale;
  let fSm = NaN; // smoothed hull factor for the chase offset
  rig.position.copy(PRESETS.chase.pos);

  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  function setViewMode(m) {
    if (!PRESETS[m]) return;
    mode = m;
    const cockpit = m === 'cockpit';
    exterior.visible = !cockpit;
    interior.visible = cockpit;
  }

  function cycleView() {
    setViewMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
  }

  function update(dt, opts = {}) {
    elapsed += dt;
    const { speed = 0, thrusting = false, landed = false, freeLook = false } = opts;
    // free-look: camera pans, hull keeps its stored flight attitude (rig is camera-parented,
    // so counter-rotate to pin world orientation); otherwise rig stays identity = follows view
    if (freeLook) rig.quaternion.copy(camera.quaternion).invert().multiply(shipAttitude);
    else { rig.quaternion.identity(); shipAttitude.copy(camera.quaternion); }

    const f = shipScale(SCALE_STATE.s) / 2.6; // hull world factor, true-scale speck at s=0
    if (Number.isNaN(fSm)) fSm = f;
    ship.scale.setScalar(f);
    // live instrument screens: redraw on a ~9 Hz throttle, cockpit mode only
    const ck = opts.cockpit;
    if (ck && interior.visible) {
      screenAcc += dt;
      if (screenAcc >= 0.11) {
        screenAcc = 0;
        drawPlot(ck);
        drawSta(ck, speed);
        drawHdg(ck);
      }
    }

    // mode transition: exponential ease toward preset (~0.4 s settle)
    const preset = PRESETS[mode];
    const k = 1 - Math.exp(-10 * dt);
    // chase offset = preset · smoothed hull factor: world-distance shrinks with
    // scale (hull sits milli-units away at accurate, 3.7 u at exaggerated) so the
    // hull stays a visible few-hundred-px model at every slider position
    fSm += (f - fSm) * k;
    rig.position.copy(preset.pos).multiplyScalar(fSm);
    scale += (preset.scale - scale) * k;
    // uniform hull scaling (rig is camera-parented; PRESETS offsets are rig-local,
    // so they scale with the hull automatically)
    rig.scale.setScalar(scale);

    // gentle idle bob (not in cockpit — deck must stay steady)
    ship.position.y = mode === 'cockpit' ? 0 : Math.sin(elapsed * 1.6) * 0.02 * f; // bob is rig-space: scale with hull or it dominates at accurate

    // bank into horizontal turns: signed yaw rate from camera orientation delta.
    // Yaw+ = turning left; banking into the turn means roll left = +rotation.z,
    // so the target is +yawRate (was inverted before). Cockpit: zero roll always.
    if (!landed && mode !== 'cockpit' && !freeLook && dt > 0) {
      _euler.setFromQuaternion(camera.quaternion, 'YXZ');
      if (prevYaw !== null) {
        let dYaw = _euler.y - prevYaw;
        if (dYaw > Math.PI) dYaw -= TWO_PI;
        else if (dYaw < -Math.PI) dYaw += TWO_PI;
        const yawRate = dYaw / dt;
        const target = THREE.MathUtils.clamp(yawRate * 0.35, -BANK_MAX, BANK_MAX);
        bank += (target - bank) * Math.min(1, 8 * dt);
      }
      prevYaw = _euler.y;
    } else {
      prevYaw = null;
      if (mode === 'cockpit') bank = 0; // hard-zero roll in bridge view
      else bank += (0 - bank) * Math.min(1, 8 * dt);
    }
    ship.rotation.z = bank;

    // engine glow: pulse + grow with speed and thrust
    const level = Math.min(speed / 30, 1) + (thrusting ? 0.5 : 0);
    const pulse = 1 + Math.sin(elapsed * 18) * 0.08 + Math.sin(elapsed * 7.3) * 0.05;
    const s = 0.32 * (0.7 + 0.9 * Math.min(level, 1.5)) * pulse;
    for (const g of glows) g.scale.setScalar(s);
    deflector.scale.setScalar(0.08 * pulse);
    // nav strobes: sharp blink
    const strobe = Math.sin(elapsed * 5) > 0.85 ? 2 : 0.15;
    for (const { m, base } of strobeMats) m.color.copy(base).multiplyScalar(strobe);
  }

  return { rig, ship, fill, setViewMode, cycleView, update, get mode() { return mode; } };
}
