// js/probes.js — real deep-space probes: approximate straight-line interstellar tracks.
//
// Each probe: an epoch heliocentric distance (AU) + flight direction (ecliptic
// lon/lat) + radial speed (AU/yr), extrapolated linearly with the SIM tDays clock
// (epoch = J2000, same as orbits.js). Epoch distances pinned to NASA/JPL Horizons
// published values of 10 Nov 2026 (V1 172.3 AU, V2 144.4, P10 142.2, P11 118.2,
// NH 66.0) backed out to J2000. Probes launched AFTER J2000 (New Horizons) anchor
// their epoch at launch instead — and no probe is ever extrapolated before its
// epoch, so distances can't go negative. Directions are approximate; all
// distances are marked "approximate" in the info cards.
//
// Exports:
//   PROBE_INFO / PROBE_MAP — body-like descriptors for hud.js info cards
//   buildProbes()          — THREE.Group: glowing dot + spacecraft icon per probe
//   updateProbes(tDays, earthPos) — reposition every probe (call each frame)
//   probePosition(probe, tDays, earthPos) — live world position (autopilot-safe)

import * as THREE from 'three';
import { helioUnits, SCALE_STATE, jwstOffsetUnits } from './data/scale.js';

const DEG = Math.PI / 180;
const DAYS_PER_YEAR = 365.25;
// JWST sits beyond Earth by jwstOffsetUnits(SCALE_STATE.s): 0.8u at true scale, 10u at full
// exaggeration. Real Sun–Earth L2 sits 0.01 AU past Earth; exaggerated so it clears Earth's sphere.

// Ecliptic lon/lat → unit vector in the Three.js Y-up frame (ecliptic plane = XZ,
// +Y = ecliptic north) — the same mapping orbits.js uses: (x, y, z) = (cosβ·cosλ, sinβ, −cosβ·sinλ).
const dir = (lonDeg, latDeg) => {
  const lo = lonDeg * DEG, la = latDeg * DEG, c = Math.cos(la);
  return new THREE.Vector3(c * Math.cos(lo), Math.sin(la), -c * Math.sin(lo));
};

export const PROBE_INFO = [
  {
    id: 'voyager-1', name: 'Voyager 1', type: 'probe',
    displayRadius: 0.5,
    color: 0xffd27f,
    dir: dir(262, 5),        // heading into Ophiuchus, slightly north of the ecliptic
    epochDay: 0, epochDistAU: 76.2, speedAUyr: 3.58,
    facts: [
      'Launched in 1977, it is now the farthest human-made object from Earth — more than 170 AU away, in interstellar space.',
      'It was the first spacecraft to reach interstellar space, crossing the heliopause on August 25, 2012.',
      'It took the "Pale Blue Dot" portrait of Earth in 1990 from 6 billion km away.',
      'It carries a golden record with the sounds of Earth, music, and greetings in 55 languages — a message for whoever finds it.',
      'It is still talking: its radio signal now takes more than 24 hours to reach Earth.',
      'In about 40,000 years it will pass within 1.6 light-years of the star Gliese 445.',
    ],
    didYouKnow: 'Voyager 1 was designed to explore Jupiter and Saturn — its trip into interstellar space was a bonus.',
    stats: {
      diameterKm: '2.5 m bus · 3.7 m antenna',
      massEarths: '722 kg',
      launched: 'Sep 5, 1977',
      status: 'Active — in interstellar space',
      distanceAU: '~172 AU from the Sun (approximate)',
      speedAUyr: '3.6 AU/yr (17 km/s)',
    },
  },
  {
    id: 'voyager-2', name: 'Voyager 2', type: 'probe',
    displayRadius: 0.5,
    color: 0x7fb4ff,
    dir: dir(275, -35),      // heading south, below the ecliptic
    epochDay: 0, epochDistAU: 59.7, speedAUyr: 3.15,
    facts: [
      'The only spacecraft ever to visit all four outer planets: Jupiter, Saturn, Uranus and Neptune.',
      'It found nitrogen-ice geysers erupting from Triton, Neptune\'s strange backward-orbiting moon.',
      'It entered interstellar space on November 5, 2018 — the second human-made object ever to do so.',
      'It is still operating, with more science instruments switched on than twin Voyager 1.',
      'Like Voyager 1, it carries a golden record of Earth — greetings in 55 languages.',
      'It launched first, but Voyager 1 reached Jupiter four months earlier on a faster trajectory.',
    ],
    didYouKnow: 'The Voyager "Grand Tour" of the outer planets only lines up once every 176 years.',
    stats: {
      diameterKm: '3.7 m antenna',
      massEarths: '722 kg',
      launched: 'Aug 20, 1977',
      status: 'Active — in interstellar space',
      distanceAU: '~144 AU from the Sun (approximate)',
      speedAUyr: '3.2 AU/yr (15.4 km/s)',
    },
  },
  {
    id: 'pioneer-10', name: 'Pioneer 10', type: 'probe',
    displayRadius: 0.5,
    color: 0xff9f66,
    dir: dir(70, -5),        // heading toward Aldebaran (Taurus)
    epochDay: 0, epochDistAU: 74.0, speedAUyr: 2.54,
    facts: [
      'The first spacecraft to fly past Jupiter (1973) and the first to cross the asteroid belt.',
      'It used Jupiter\'s gravity to slingshot itself out of the solar system — the first gravity assist ever used.',
      'It carries a gold-anodized plaque showing a man, a woman, and the Sun\'s location — mapped from pulsar positions.',
      'Its last signal was received on January 23, 2003; it has been coasting in silence ever since.',
      'It is headed toward the star Aldebaran and will pass about 2 light-years from it in 2 million years.',
    ],
    didYouKnow: 'The Pioneer plaque is a message in a bottle, thrown into an ocean that may never read it.',
    stats: {
      diameterKm: '2.5 m bus · 2.7 m antenna',
      massEarths: '258 kg',
      launched: 'Mar 2, 1972',
      status: 'Silent since Jan 2003 — coasting',
      distanceAU: '~142 AU from the Sun (approximate)',
      speedAUyr: '2.5 AU/yr (12 km/s)',
    },
  },
  {
    id: 'pioneer-11', name: 'Pioneer 11', type: 'probe',
    displayRadius: 0.5,
    color: 0xffb366,
    dir: dir(297, 29),       // heading up toward Aquila (the Eagle)
    epochDay: 0, epochDistAU: 53.7, speedAUyr: 2.4,
    facts: [
      'The first spacecraft to fly past Saturn (1979), passing between the F ring and the cloud tops.',
      'It discovered a new Saturnian ring and a new moon during its 1979 flyby.',
      'It was the first probe to cross the orbit of Neptune (1990).',
      'Designed for a 21-month mission, it kept working for over 22 years — contact ended in 1995.',
      'It carries its own plaque for future finders, and is now heading toward the constellation Aquila, the eagle.',
    ],
    didYouKnow: 'Pioneer 11\'s Saturn trajectory took it under the rings — a view Voyager 1 could never repeat.',
    stats: {
      diameterKm: '2.5 m bus · 2.7 m antenna',
      massEarths: '259 kg',
      launched: 'Apr 6, 1973',
      status: 'Silent since Nov 1995 — coasting',
      distanceAU: '~118 AU from the Sun (approximate)',
      speedAUyr: '2.4 AU/yr (11.5 km/s)',
    },
  },
  {
    id: 'new-horizons', name: 'New Horizons', type: 'probe',
    displayRadius: 0.5,
    color: 0x9fe8ff,
    dir: dir(285, -20),      // moderate southern ecliptic latitude, into the Kuiper belt
    epochDay: 2209, epochDistAU: 1.0, speedAUyr: 3.12, // epoch: launch, Jan 19 2006 (1 AU)
    facts: [
      'Launched in 2006, it reached Pluto in just 9.5 years — the fastest trip to any planet ever driven.',
      'Its July 2015 flyby revealed Pluto\'s heart: Sputnik Planitia, a 2,700-km plain of nitrogen ice.',
      'On January 1, 2019 it flew past Arrokoth — the most distant object any spacecraft has ever visited.',
      'It is still exploring the Kuiper Belt today, mapping the frozen worlds out where sunlight is 1,000× fainter than on Earth.',
      'It launched faster than anything humans had ever built — 58,500 km/h relative to Earth.',
    ],
    didYouKnow: 'New Horizons flew past Pluto at nearly 50,000 km/h — the whole flyby was planned months in advance because a radio signal takes hours to reach it.',
    stats: {
      diameterKm: '2.1 m bus · 2.1 m antenna',
      massEarths: '478 kg',
      launched: 'Jan 19, 2006',
      status: 'Active — exploring the Kuiper Belt',
      distanceAU: '~66 AU from the Sun (approximate)',
      speedAUyr: '3.1 AU/yr (14 km/s)',
    },
  },
  {
    id: 'jwst', name: 'JWST', type: 'probe',
    displayRadius: 0.5,
    color: 0xffe9a8,
    l2: true,                // rides with Earth at Sun–Earth L2, ~0.01 AU beyond it
    facts: [
      'It is parked at Sun–Earth L2, about 1.5 million km — 4× the distance to the Moon — beyond Earth, riding along with our planet.',
      'Its tennis-court-sized sunshield keeps the mirrors colder than −223 °C so it can see faint infrared light.',
      'Its 6.5 m mirror is made of 18 gold-coated beryllium segments and collects 6× the light of Hubble.',
      'It has found some of the most distant galaxies ever seen — light from when the universe was only ~300 million years old.',
      'At L2 it slowly loops around an invisible balance point, using tiny thrusters to stay in its halo orbit.',
    ],
    didYouKnow: 'JWST\'s orbit at L2 is like balancing a basketball on a pinhead — if it drifts, small thrusters nudge it back.',
    stats: {
      diameterKm: '6.5 m mirror (18 segments)',
      massEarths: '6,200 kg',
      launched: 'Dec 25, 2021',
      status: 'Active at Sun–Earth L2',
      distanceAU: '~1.01 AU — just beyond Earth, riding along with it',
      speedAUyr: 'Follows Earth: 1 AU/yr around the Sun',
    },
  },
];

export const PROBE_MAP = Object.fromEntries(PROBE_INFO.map((p) => [p.id, p]));

/** Live world position of a probe at time tDays. earthPos: Earth group position (JWST only). */
export function probePosition(probe, tDays, earthPos) {
  if (probe.l2) {
    if (!earthPos) return null;
    const d = earthPos.length();
    if (d < 1e-6) return null;
    return earthPos.clone().multiplyScalar((d + jwstOffsetUnits(SCALE_STATE.s)) / d);
  }
  // Anchored epochs: t is clamped to the probe's epoch day, so a probe never
  // extrapolates backwards into negative radii (NH sits at 1 AU pre-launch).
  const epochDay = probe.epochDay || 0;
  const t = Math.max(tDays, epochDay);
  const rAU = probe.epochDistAU + probe.speedAUyr * ((t - epochDay) / DAYS_PER_YEAR);
  return probe.dir.clone().multiplyScalar(Math.max(helioUnits(rAU), 1));
}

// ---------- scene visuals -------------------------------------------------------

function glowTexture(hex) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const col = new THREE.Color(hex);
  const rgb = `${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)}`;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, `rgba(${rgb},0.9)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- spacecraft icons (canvas-drawn silhouettes — no text) --------------

const INK = 'rgba(238,242,255,0.95)';

function iconTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 5;
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const hex = (ctx, cx, cy, r) => {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 6;
    const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
    if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
};

// Voyager: big dish + feed strut, boom to a small bus, three RTG booms.
const drawVoyager = (ctx) => {
  ctx.beginPath(); ctx.ellipse(42, 46, 27, 25, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(42, 46); ctx.lineTo(58, 28); ctx.stroke();
  ctx.beginPath(); ctx.arc(58, 28, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(50, 58); ctx.lineTo(84, 86); ctx.stroke();
  ctx.strokeRect(82, 84, 22, 16);
  for (const dy of [-14, 0, 14]) {
    ctx.beginPath(); ctx.moveTo(104, 92); ctx.lineTo(124, 92 + dy); ctx.stroke();
  }
};

// Pioneer: dish + whip antenna, truss down to the hexagonal bus.
const drawPioneer = (ctx) => {
  ctx.beginPath(); ctx.ellipse(44, 42, 25, 23, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(44, 42); ctx.lineTo(58, 26); ctx.stroke();
  ctx.beginPath(); ctx.arc(58, 26, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(28, 26); ctx.lineTo(14, 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(52, 55); ctx.lineTo(76, 78); ctx.stroke();
  hex(ctx, 84, 92, 17); ctx.stroke();
};

// New Horizons: small dish + rectangular bus + RTG fin.
const drawNewHorizons = (ctx) => {
  ctx.beginPath(); ctx.ellipse(40, 40, 18, 16, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(40, 40); ctx.lineTo(52, 26); ctx.stroke();
  ctx.beginPath(); ctx.arc(52, 26, 3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(48, 51); ctx.lineTo(68, 72); ctx.stroke();
  ctx.strokeRect(62, 72, 36, 17);
  ctx.strokeRect(98, 74, 10, 13);
};

// JWST: gold hexagonal mirror array over its diamond sunshield.
const drawJWST = (ctx) => {
  ctx.fillStyle = 'rgba(205,150,70,0.9)';
  ctx.beginPath();
  ctx.moveTo(28, 80); ctx.lineTo(100, 80); ctx.lineTo(64, 106);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e8b45a';
  ctx.strokeStyle = '#fff3d0';
  ctx.lineWidth = 3;
  const d = 22.5, r = 12;
  for (let k = 0; k < 7; k++) {
    const a = (Math.PI / 3) * (k - 1) - Math.PI / 2;
    const cx = 64 + (k ? d * Math.cos(a) : 0);
    const cy = 44 + (k ? d * Math.sin(a) : 0);
    hex(ctx, cx, cy, r); ctx.fill(); ctx.stroke();
  }
};

const ICONS = {
  'voyager-1': drawVoyager, 'voyager-2': drawVoyager,
  'pioneer-10': drawPioneer, 'pioneer-11': drawPioneer,
  'new-horizons': drawNewHorizons,
  jwst: drawJWST,
};

/** Build the probe layer: one group per probe (glow dot + spacecraft icon), positioned by updateProbes. */
export function buildProbes() {
  const group = new THREE.Group();
  group.name = 'probes';
  for (const p of PROBE_INFO) {
    const g = new THREE.Group();
    g.userData.body = p; // reticle picking (main.js) walks up to userData.body
    const dot = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(p.color), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: false,
    }));
    dot.scale.setScalar(0.014);
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: iconTexture(ICONS[p.id]), transparent: true, depthWrite: false, sizeAttenuation: false,
    }));
    icon.scale.setScalar(0.045); // fraction of screen height — legible at marker range
    g.add(dot, icon);
    group.add(g);
    p._node = g; // cached target for updateProbes
    p._dot = dot; p._icon = icon;
  }
  return group;
}

/** Reposition every probe. Call each frame after the body positions update (Earth first — JWST follows). */
export function updateProbes(tDays, earthPos) {
  const ik = 0.22 + 0.78 * SCALE_STATE.s;   // markers shrink toward true scale at s=0
  const dk = 0.3 + 0.7 * SCALE_STATE.s;
  for (const p of PROBE_INFO) {
    const pos = probePosition(p, tDays, earthPos);
    if (pos && p._node) p._node.position.copy(pos);
    if (p._icon) { p._dot.scale.setScalar(0.014 * dk); p._icon.scale.setScalar(0.045 * ik); }
  }
}