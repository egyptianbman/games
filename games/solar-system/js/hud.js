// js/hud.js — pure DOM/CSS heads-up display overlay. No three.js.
// Builds all UI inside the root element passed by main.js (#hud).
// Own CSS is injected as a <style> block at init (self-sufficient slice); shared
// classes come from css/style.css: .crosshair, .readout(.readout-target),
// .nav-list(.open)(.nav-emoji)(.selected), .info-card(.show)(.fact-emoji)(.did-you-know).

import { BODIES, BODY_MAP } from './data/bodies.js';
import { PROBE_INFO, PROBE_MAP } from './probes.js';
import { exagAt } from './data/scale.js';

let handlers = null;
let els = null; // cached DOM nodes
let latest = { speed: 0, targetId: null, mode: 'FLIGHT', timeScale: 1, position: null };

// ---------------------------------------------------------------------------
// Body presentation data (emoji per id, kid-friendly type labels, grouping)

const EMOJI = {
  sun: '☀️', mercury: '⚫', venus: '🌕', earth: '🌍', mars: '🔴',
  jupiter: '🟠', saturn: '🪐', uranus: '🧊', neptune: '🔵',
  pluto: '❄️', ceres: '⚪',
  moon: '🌙', phobos: '🥔', deimos: '🥔', io: '🌋', europa: '🧊',
  ganymede: '🌑', callisto: '⚫', titan: '🟤', enceladus: '❄️', triton: '🔵',
  rhea: '⚪', mimas: '⚪', umbriel: '⚫',
  'comet-halley': '☄️', 'comet-67p': '☄️', 'comet-hale-bopp': '☄️',
  'voyager-1': '📡', 'voyager-2': '📡', 'pioneer-10': '📡',
  'pioneer-11': '📡', 'new-horizons': '🛰️', jwst: '🔭',
};

const TYPE_EMOJI = {
  star: '⭐', planet: '🪐', moon: '🌙', dwarf: '❄️', comet: '☄️', asteroid: '🪨', probe: '🛰️',
};

const TYPE_LABEL = {
  star: 'Star', planet: 'Planet', moon: 'Moon', dwarf: 'Dwarf planet',
  comet: 'Comet', asteroid: 'Asteroid', probe: 'Deep-space probe',
};

const MODE_LABEL = {
  FLIGHT: 'Flight', AUTOPILOT: 'Autopilot', APPROACH: 'Approach', LANDED: 'Landed',
};

const GROUPS = [
  { label: 'Sun', match: b => b.type === 'star' },
  { label: 'Planets', match: b => b.type === 'planet' },
  { label: 'Dwarf planets', match: b => b.type === 'dwarf' },
  { label: 'Comets', match: b => b.type === 'comet' },
];

const STAT_ROWS = [
  ['Diameter', 'diameterKm'],
  ['Mass', 'massEarths'],
  ['Day', 'dayLength'],
  ['Year', 'yearLength'],
  ['Temperature', 'tempC'],
  ['Moons', 'moonCount'],
  ['Distance', 'distanceAU'],
  ['Launched', 'launched'],
  ['Status', 'status'],
  ['Speed', 'speedAUyr'],
  ['Made of', 'composition'],
];

const HELP_KEYS = [
  ['W A S D', 'Fly'],
  ['Q / E', 'Up / down'],
  ['Mouse', 'Look around'],
  ['Shift', 'Boost (hold both = hyperdrive)'],
  ['X', 'Brake'],
  ['Space', 'Dead-stop'],
  ['Tab', 'Destination list'],
  ['Click', 'Pick body under crosshair'],
  ['Right-click', 'Close info / result card'],
  ['Hold RMB', 'Free-look on autopilot'],
  ['F', 'Info card for target'],
  ['V', 'View mode'],
  ['L', 'Land / take off'],
  ['R', 'Assist mode: autopilot / ring run'],
  ['Esc', 'Cancel / take off'],
  ['H', 'This help'],
];

const emojiFor = b => EMOJI[b.id] || TYPE_EMOJI[b.type] || '🪐';

// ---------------------------------------------------------------------------
// Style injection (HUD-specific bits not already covered by css/style.css)

const HUD_CSS = `
.hud-rightcol {
  position: fixed; top: 20px; right: 20px;
  display: flex; flex-direction: column; gap: 10px; align-items: flex-end;
}
.hud-panel {
  padding: 12px 16px;
  background: var(--panel-bg, rgba(10,14,28,.72));
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: var(--radius, 16px);
  box-shadow: var(--panel-glow, 0 0 24px rgba(90,130,255,.18));
  backdrop-filter: blur(8px);
  font-size: 14px; color: var(--text-dim, #9aa7c7);
  user-select: none;
}
.hud-panel label { display: block; margin-bottom: 6px; }
.hud-panel strong { color: var(--text-bright, #eef2ff); }
.hud-panel input[type=range] { width: 180px; accent-color: var(--accent, #7fb4ff); }

.hud-help {
  position: fixed; top: 50%; left: 50%;
  transform: translate(-50%, -50%) scale(.96);
  padding: 22px 28px;
  background: var(--panel-bg, rgba(10,14,28,.72));
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: var(--radius, 16px);
  box-shadow: var(--panel-glow, 0 0 24px rgba(90,130,255,.18));
  backdrop-filter: blur(10px);
  opacity: 0; pointer-events: none;
  transition: opacity .2s ease, transform .2s ease;
  user-select: none;
}
.hud-help.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.hud-help h2 { font-size: 22px; margin-bottom: 12px; }
.hud-help table { border-collapse: collapse; }
.hud-help td { padding: 5px 14px 5px 0; font-size: 16px; color: var(--text-dim, #9aa7c7); }
.hud-help td.k {
  color: var(--text-bright, #eef2ff); font-weight: 600; white-space: nowrap;
}
.hud-help .hud-help-hint { margin-top: 10px; font-size: 13px; color: var(--text-dim, #9aa7c7); }

.hud-hint {
  position: fixed; bottom: 30px; left: 50%;
  transform: translate(-50%, 10px);
  padding: 10px 22px;
  font-size: 14px; color: var(--text-bright, #eef2ff);
  background: var(--panel-bg, rgba(10,14,28,.72));
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: 999px;
  box-shadow: 0 0 24px rgba(90,130,255,.18);
  backdrop-filter: blur(8px);
  opacity: 0; pointer-events: none;
  transition: opacity 0.35s ease, transform 0.35s ease;
  user-select: none; white-space: nowrap;
}
.hud-hint.show { opacity: 1; transform: translate(-50%, 0); }

#hud .hud-help-chip {   /* id-level: #hud > * re-enables pointer-events on every child */
  position: fixed; right: 16px; bottom: 16px;
  padding: 7px 13px;
  font-size: 13px; color: var(--text-dim, #9aa7c7);
  background: var(--panel-bg, rgba(10,14,28,.72));
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: 999px;
  backdrop-filter: blur(8px);
  /* passive reminder only — H opens help; must never intercept a click */
  pointer-events: none;
  user-select: none;
}
body.touch .hud-help-chip { display: none; }  /* touch has the ❓ button */

#hud .hud-picklabel {
  position: fixed; top: calc(50% + 26px); left: 50%;
  transform: translateX(-50%);
  padding: 4px 12px;
  font-size: 13px; color: var(--text-dim, #9aa7c7);
  background: var(--panel-bg, rgba(10,14,28,.55));
  border-radius: 999px;
  pointer-events: none;   /* id-level: #hud > * re-enables on plain children */
  user-select: none; white-space: nowrap;
  opacity: 0; transition: opacity 0.2s ease;
}
#hud .hud-picklabel.show { opacity: 1; }
.nav-dist { color: var(--text-dim); font-size: 12px; margin-left: 6px; }

.takeoff-btn {
  display: none;
  margin-top: 8px;
  padding: 8px 14px;
  font: inherit; font-size: 15px;
  color: var(--text-bright, #eef2ff);
  background: rgba(127, 180, 255, 0.18);
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: 10px;
  cursor: pointer;
}
.takeoff-btn.show { display: inline-block; }
.takeoff-btn:hover { background: rgba(127, 180, 255, 0.3); }

.nav-group-label {
  margin: 10px 4px 4px;
  font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase;
  color: var(--accent, #7fb4ff);
  cursor: default;
}
.nav-group-label:first-child { margin-top: 0; }
.nav-list li.nav-moon { padding-left: 26px; font-size: 15px; }

.info-card .card-head { display: flex; align-items: center; gap: 12px; }
.info-card .card-emoji { font-size: 44px; line-height: 1; }
.info-card .card-type { font-size: 15px; color: var(--text-dim, #9aa7c7); }
.info-card .close-btn {
  position: absolute; top: 10px; right: 12px;
  padding: 4px 10px;
  font: inherit; font-size: 16px;
  color: var(--text-dim, #9aa7c7);
  background: none; border: none; cursor: pointer;
}
.info-card .close-btn:hover { color: var(--text-bright, #eef2ff); }
.info-card h3 {
  margin: 12px 0 6px;
  font-size: 16px; letter-spacing: 1px;
  color: var(--accent, #7fb4ff);
}
.info-card .stats-grid {
  display: grid; grid-template-columns: 1fr 1fr;
  gap: 4px 16px; font-size: 15px;
}
.info-card .stats-grid .stat-label { color: var(--text-dim, #9aa7c7); }
.info-card .stats-grid .stat-wide { grid-column: 1 / -1; }
.info-card .did-you-know {
  margin-top: 10px; padding: 8px 12px;
  border-left: 3px solid var(--accent-warm, #ffd27f);
  border-radius: 6px;
  background: rgba(255, 210, 127, 0.08);
}

/* Info-card facts: random subset + reshuffle */
.info-card .more-facts-btn {
  margin-top: 8px;
  padding: 6px 12px;
  font: inherit; font-size: 14px;
  color: var(--text-bright, #eef2ff);
  background: rgba(127, 180, 255, 0.14);
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: 10px;
  cursor: pointer;
}
.info-card .more-facts-btn:hover { background: rgba(127, 180, 255, 0.28); }
.facts-list.fact-swap { animation: fact-swap .35s ease; }
@keyframes fact-swap {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}

/* --- flight-assist pill (autopilot / ring-run toggle) --- */
.assist-pill {
  display: block; width: 100%;
  margin-top: 10px;
  padding: 6px 10px;
  font: inherit; font-size: 11px; font-weight: 700; letter-spacing: 2px;
  color: var(--accent, #7fb4ff);
  background: rgba(127, 180, 255, 0.12);
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: 999px;
  cursor: pointer;
  transition: color .2s, background .2s, border-color .2s;
}
.assist-pill:hover { background: rgba(127, 180, 255, 0.24); }
.assist-pill.rings {
  color: #6ffbe3;
  background: rgba(111, 251, 227, 0.12);
  border-color: rgba(111, 251, 227, 0.4);
}
.assist-pill.rings:hover { background: rgba(111, 251, 227, 0.24); }

/* --- ring-run strip (ring counter / score / streak, top-center) --- */
.hud-ringrun {
  position: fixed; top: 18px; left: 50%;
  transform: translateX(-50%);
  padding: 8px 20px;
  background: var(--panel-bg, rgba(10,14,28,.72));
  border: 1px solid var(--panel-border, rgba(140,170,255,.22));
  border-radius: 999px;
  box-shadow: var(--panel-glow, 0 0 24px rgba(90,130,255,.18));
  backdrop-filter: blur(8px);
  font-size: 14px; color: var(--text-dim, #9aa7c7);
  text-align: center;
  user-select: none;
  display: none;
}
.hud-ringrun.show { display: block; }
.hud-ringrun strong { color: var(--text-bright, #eef2ff); }
.hud-ringrun .rr-flash {
  display: block; min-height: 16px;
  font-size: 13px; font-weight: 700; letter-spacing: 2px;
  color: #6ffbe3;
}
.hud-ringrun .rr-flash.warn { color: var(--accent-warm, #ffd27f); }

/* --- ring-run result card (score card, centered) --- */
.ring-card {
  position: fixed; top: 50%; left: 50%;
  transform: translate(-50%, -50%) scale(.96);
  padding: 24px 32px;
  min-width: 320px;
  background: var(--panel-bg, rgba(10,14,28,.82));
  border: 1px solid rgba(111, 251, 227, 0.3);
  border-radius: var(--radius, 16px);
  box-shadow: var(--panel-glow, 0 0 24px rgba(90,130,255,.18));
  backdrop-filter: blur(10px);
  text-align: center;
  opacity: 0; pointer-events: none;
  transition: opacity .25s ease, transform .25s ease;
  user-select: none;
  z-index: 60;
}
.ring-card.show { opacity: 1; pointer-events: auto; transform: translate(-50%, -50%) scale(1); }
/* the hidden help overlay must not eat center-screen clicks (#hud > * wins pointer-events) */
#hud .hud-help:not(.show) { pointer-events: none; }
.ring-card h2 { font-size: 24px; margin-bottom: 4px; color: #6ffbe3; }
.ring-card .rr-rank { font-size: 18px; color: var(--accent-warm, #ffd27f); margin-bottom: 14px; }
.ring-card .rr-stats {
  display: grid; grid-template-columns: auto auto;
  gap: 6px 18px; margin: 0 auto 18px; text-align: left; font-size: 15px;
}
.ring-card .rr-stats .lbl { color: var(--text-dim, #9aa7c7); }
.ring-card .rr-stats .v { text-align: right; color: var(--text-bright, #eef2ff); font-weight: 600; }
.ring-card .rr-bonus { color: var(--accent-warm, #ffd27f); font-size: 14px; margin-bottom: 12px; }
.ring-card .rr-hint { color: var(--text-dim, #9aa7c7); font-size: 12px; margin-top: 10px; }
.ring-card .dismiss-btn {
  padding: 8px 18px;
  font: inherit; font-size: 15px;
  color: var(--text-bright, #eef2ff);
  background: rgba(111, 251, 227, 0.14);
  border: 1px solid rgba(111, 251, 227, 0.35);
  border-radius: 10px;
  cursor: pointer;
}
.ring-card .dismiss-btn:hover { background: rgba(111, 251, 227, 0.28); }
`;

// ---------------------------------------------------------------------------
// DOM construction

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function injectStyles(root) {
  if (document.getElementById('hud-js-styles')) return;
  const style = el('style');
  style.id = 'hud-js-styles';
  style.textContent = HUD_CSS;
  (root.ownerDocument || document).head.appendChild(style);
}

function buildCrosshair(root) {
  const crosshair = el('div', 'crosshair');
  root.appendChild(crosshair);
  return crosshair;
}

function buildReadout(root) {
  const readout = el('div', 'readout');
  const speedLine = el('div', null, 'Speed ');
  const speedVal = el('strong');
  speedLine.appendChild(speedVal);
  const modeLine = el('div', null, 'Mode: ');
  const modeVal = el('strong');
  modeLine.appendChild(modeVal);
  const targetLine = el('div', 'readout-target');
  const takeoff = el('button', 'takeoff-btn', '🚀 Take off (L)');
  takeoff.addEventListener('click', () => handlers.onTakeOff());
  readout.append(speedLine, modeLine, targetLine, takeoff);
  root.appendChild(readout);
  return { readout, speedVal, modeVal, targetLine, takeoff };
}

function buildTimeScale(root) {
  const panel = el('div', 'hud-panel hud-timescale');
  const label = el('label');
  label.append('Time: ');
  const val = el('strong', null, '0.10 hrs/s');
  label.append(val);
  // Two-band exponential slider: 0..50 → 0.1..24 hrs/sec; 50..100 → 1..30 days/sec.
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  slider.value = String(timeToSlider(0.1 / 24));
  slider.title = 'Orbit speed — how fast the planets move';
  slider.addEventListener('input', () => {
    const v = sliderToTime(Number(slider.value));
    val.textContent = formatTimeScale(v);
    handlers.onTimeScale(v);
  });
  const pill = el('button', 'assist-pill', 'AUTOPILOT');
  pill.title = 'Flight-assist mode (R)';
  pill.addEventListener('click', () => handlers.onAssistToggle());
  panel.append(label, slider, pill);
  root.appendChild(panel);
  return { panel, val, slider, pill };
}

const scaleLabel = (s) => {
  if (s <= 0) return 'Accurate';
  const m = exagAt(s);
  return `${m < 10 ? m.toFixed(1) : Math.round(m)}×`;
};

function buildScaleExaggeration(root) {
  const panel = el('div', 'hud-panel hud-scale');
  const label = el('label');
  label.append('Scale: ');
  const val = el('strong', null, 'Accurate');
  label.append(val);
  // p = 0 → true scale; p = 100 → MAX_EXAG up-scale, geometric (exagAt).
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '0.5';
  slider.value = '0';
  slider.title = '0 = true scale (smallest); higher = scaled up (log: equal travel per decade)';
  slider.addEventListener('input', () => {
    const s = Number(slider.value) / 100;
    val.textContent = scaleLabel(s);
    handlers.onExaggeration(s);
  });
  panel.append(label, slider);
  root.appendChild(panel);
  return { panel, val, slider };
}

function buildRingRunUI(root) {
  const strip = el('div', 'hud-ringrun');
  const line = el('div');
  const flashLine = el('span', 'rr-flash');
  strip.append(line, flashLine);
  root.appendChild(strip);
  const card = el('div', 'ring-card');
  card.setAttribute('role', 'dialog');
  root.appendChild(card);
  return { strip, line, flashLine, card };
}

function renderRingResult(card, r) {
  card.textContent = '';
  card.appendChild(el('h2', null, 'Ring Run Complete'));
  card.appendChild(el('div', 'rr-rank', r.rank));
  const stats = el('div', 'rr-stats');
  const rows = [
    ['Score', String(r.score)],
    ['Rings hit', `${r.hits} / ${r.total}`],
    ['Accuracy', `${Math.round(r.accuracy * 100)}%`],
    ['Perfects', String(r.perfects)],
    ['Best streak', `×${r.bestStreak}`],
  ];
  for (const [lbl, v] of rows) {
    stats.appendChild(el('span', 'lbl', lbl));
    stats.appendChild(el('span', 'v', v));
  }
  card.appendChild(stats);
  if (r.perfectRun) card.appendChild(el('div', 'rr-bonus', '🌟 Perfect run bonus +500'));
  const dismiss = el('button', 'dismiss-btn', 'Dismiss');
  dismiss.addEventListener('click', () => hideRingRunResult());
  card.appendChild(dismiss);
  card.appendChild(el('div', 'rr-hint', 'Right-click to dismiss'));
}

function buildNavList(root) {
  const nav = el('ul', 'nav-list');
  const items = new Map(); // bodyId -> li
  const addBody = (body, depth) => {
    const li = el('li');
    li.dataset.bodyId = body.id;
    li.appendChild(el('span', 'nav-emoji', emojiFor(body)));
    li.appendChild(el('span', 'nav-name', body.name));
    if (depth > 0) li.classList.add('nav-moon');   // indented sub-row of its parent
    li.appendChild(el('span', 'nav-dist'));
    li.addEventListener('click', () => handlers.onSelectBody(body.id));
    nav.appendChild(li);
    items.set(body.id, li);
    // moons nest directly beneath their parent's row
    for (const child of BODIES) {
      if (child.type === 'moon' && child.parent === body.id) addBody(child, depth + 1);
    }
  };
  for (const group of GROUPS) {
    const members = BODIES.filter(group.match);
    if (members.length === 0) continue;
    nav.appendChild(el('li', 'nav-group-label', group.label));
    for (const body of members) addBody(body, 0);
  }
  // Real deep-space probes (js/probes.js) — their own navigable section.
  nav.appendChild(el('li', 'nav-group-label', 'Deep Space Probes'));
  for (const probe of PROBE_INFO) {
    const li = el('li');
    li.dataset.bodyId = probe.id;
    li.appendChild(el('span', 'nav-emoji', emojiFor(probe)));
    li.appendChild(el('span', 'nav-name', probe.name));
    li.appendChild(el('span', 'nav-dist'));
    li.addEventListener('click', () => handlers.onSelectProbe(probe.id));
    nav.appendChild(li);
    items.set(probe.id, li);
  }
  root.appendChild(nav);
  return { nav, items };
}

function buildHelp(root) {
  const help = el('div', 'hud-help');
  help.appendChild(el('h2', null, 'Controls'));
  const table = el('table');
  for (const [key, desc] of HELP_KEYS) {
    const tr = el('tr');
    tr.appendChild(el('td', 'k', key));
    tr.appendChild(el('td', null, desc));
    table.appendChild(tr);
  }
  help.appendChild(table);
  help.appendChild(el('div', 'hud-help-hint', 'Press H to close'));
  // Touch cheat-sheet (CSS shows it only under body.touch; the H-key hint
  // above is hidden there — touch users close help with the ❓ button).
  const touch = el('div', 'help-touch');
  touch.appendChild(el('h3', null, 'Touch controls'));
  const ul = el('ul');
  for (const tip of [
    'Drag anywhere to look around',
    'Tap a planet or moon for its info card',
    'Hold ▲ to thrust, ■ to brake',
    '🧭 opens the destination list — tap a destination to fly there',
    '🛬 lands on the current target (or takes off)',
    'Tap ❓ to close this',
  ]) ul.appendChild(el('li', null, tip));
  touch.appendChild(ul);
  help.appendChild(touch);
  root.appendChild(help);
  return help;
}

// ---------------------------------------------------------------------------
// Touch controls (coarse-pointer devices: iPad & friends). Only interactions
// that are core to playing AND keyboard-only get a button here; anything the
// HUD already exposes as a tappable control (assist pill, takeoff, nav items,
// card close/more-facts) is deliberately NOT duplicated.
function buildTouchControls(root) {
  const cluster = el('div', 'touch-cluster');

  function touchBtn(icon, label, aria, onPress, onRelease) {
    const b = el('button', 'touch-btn');
    b.type = 'button';
    b.setAttribute('aria-label', aria);
    b.appendChild(el('span', 'tb-icon', icon));
    b.appendChild(el('span', 'tb-label', label));
    // hold-to-act: press engages, EVERY release path (up/cancel/leave —
    // a finger can slide off) disengages, so thrust/brake can never stick
    const down = (e) => { e.preventDefault(); b.classList.add('held'); onPress(); };
    const up = () => { b.classList.remove('held'); if (onRelease) onRelease(); };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    cluster.appendChild(b);
    return b;
  }

  touchBtn('🧭', 'Dest', 'Destination list', () => toggleNav());
  touchBtn('❓', 'Help', 'Help', () => els.help.classList.toggle('show'));
  touchBtn('🛬', 'Land', 'Land on target / take off', () => handlers.onLandOrTakeOff());
  touchBtn('■', 'Brake', 'Brake (hold)', () => handlers.onBrake(true), () => handlers.onBrake(false));
  touchBtn('▲', 'Thrust', 'Thrust (hold)', () => handlers.onThrust(true), () => handlers.onThrust(false));
  root.appendChild(cluster);
  return cluster;
}

function buildInfoCard(root) {
  const card = el('div', 'info-card');
  card.setAttribute('role', 'dialog');
  root.appendChild(card);
  return card;
}

// ---------------------------------------------------------------------------
// Time-scale slider: first band hours/sec (0.1–24), second band days/sec (1–30,
// week-to-month jumps for cross-system travel). Unit travels inside the label.

const timeToSlider = v => (v <= 1 / 24
  ? Math.round(50 * Math.log(v / (0.1 / 24)) / Math.log(240))
  : Math.round(50 + 50 * Math.log(v) / Math.log(30)));
const sliderToTime = x => (x <= 50
  ? Math.pow(240, x / 50) * (0.1 / 24)
  : Math.pow(30, (x - 50) / 50));
const formatTimeScale = v => (v < 1
  ? `${(v * 24 < 1 ? v * 24 : v * 24).toFixed(v * 24 < 1 ? 2 : 1)} hrs/s`
  : `${v < 10 ? v.toFixed(1) : Math.round(v)} d/s`);
const fmtEta = (s) => (s < 60 ? `${Math.ceil(s)}s`
  : s < 3600 ? `${Math.floor(s / 60)}m ${Math.ceil(s % 60)}s`
  : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`);

const FACTS_PER_CARD = 4;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------------------
// Info card rendering

function renderInfoCard(card, body) {
  card.textContent = '';

  const close = el('button', 'close-btn', '✕');
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => hideInfoCard());
  card.appendChild(close);

  const head = el('div', 'card-head');
  head.appendChild(el('span', 'card-emoji', emojiFor(body)));
  const title = el('div');
  title.appendChild(el('h2', null, body.name));
  title.appendChild(el('div', 'card-type', `${TYPE_LABEL[body.type] || body.type}`));
  head.appendChild(title);
  card.appendChild(head);

  const stats = el('div', 'stats-grid');
  for (const [label, key] of STAT_ROWS) {
    const value = body.stats[key];
    if (value === undefined || value === null || value === '—') continue;
    const wide = key === 'composition';
    if (wide) stats.appendChild(el('h3', null, label));
    else stats.appendChild(el('span', 'stat-label', `${label}: `));
    stats.appendChild(el(wide ? 'p' : 'span', wide ? 'stat-wide' : '', String(value)));
  }
  card.appendChild(stats);

  if (body.facts && body.facts.length > 0) {
    const facts = body.facts;
    card.appendChild(el('h3', null, 'Wow facts!'));
    const ul = el('ul', 'facts-list');
    let shown = null;
    const fill = animate => {
      // Random 4, no duplicates; on reshuffle, differ from the current set.
      let set;
      do { set = shuffle(facts).slice(0, Math.min(FACTS_PER_CARD, facts.length)); }
      while (shown && set.every(f => shown.includes(f)));
      shown = set;
      ul.textContent = '';
      for (const fact of set) {
        const li = el('li');
        li.appendChild(el('span', 'fact-emoji', '✨'));
        li.appendChild(document.createTextNode(fact));
        ul.appendChild(li);
      }
      if (animate) {
        ul.classList.remove('fact-swap');
        void ul.offsetWidth; // restart the CSS animation
        ul.classList.add('fact-swap');
      }
    };
    fill(false);
    card.appendChild(ul);
    if (facts.length > FACTS_PER_CARD) {
      const more = el('button', 'more-facts-btn', '🔄 More facts');
      more.addEventListener('click', () => fill(true));
      card.appendChild(more);
    }
  }

  if (body.didYouKnow) {
    card.appendChild(el('div', 'did-you-know', `💡 Did you know? ${body.didYouKnow}`));
  }
}


function updateRingStrip(line, flashLine, rr) {
  line.textContent = `Ring ${rr.ring}/${rr.total}  ·  `;
  line.appendChild(el('strong', null, String(rr.score)));
  line.appendChild(document.createTextNode(`  ·  streak ×${rr.streak}`));
  flashLine.textContent = rr.flash || '';
  flashLine.classList.toggle('warn', rr.flash === 'MISS');
}
// ---------------------------------------------------------------------------
// Key handling (Tab nav, H help, F info over target, Esc take off when landed)

// Tab nav toggle, shared by the Tab key and the touch 🧭 button. On pointer-
// lock desktops the list is mouse-driven: free the pointer when it opens
// (only if it was locked), and hand navigation mode back when it closes.
// On touch there is no lock, so this is a pure open/close.
function toggleNav() {
  const opening = !els.nav.classList.contains('open');
  if (opening) els.nav.dataset.lockedBefore = document.pointerLockElement ? '1' : '0';
  els.nav.classList.toggle('open');
  if (opening) {
    handlers.onNavOpen?.();
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (els.nav.dataset.lockedBefore === '1') {
    document.querySelector('canvas')?.requestPointerLock?.()?.catch?.(() => {});
  }
}

function onKeyDown(e) {
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  hideHint();   // any key = engaged; the hint has done its job
  switch (e.key) {
    case 'Tab': {
      e.preventDefault();
      toggleNav();
      break;
    }
    case 'h': case 'H':
      els.help.classList.toggle('show');
      break;
    case 'f': case 'F':
      if (latest.targetId && (BODY_MAP[latest.targetId] || PROBE_MAP[latest.targetId])) showInfoCard(latest.targetId);
      break;
    case 'r': case 'R':
      handlers.onAssistToggle();
      break;
    case 'Escape':
      if (latest.mode === 'LANDED') handlers.onTakeOff();
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Public API

export function initHUD(root, h) {
  handlers = h;
  injectStyles(root);

  buildCrosshair(root);
  const readout = buildReadout(root);
  const rightCol = el('div', 'hud-rightcol');
  root.appendChild(rightCol);
  const timeScale = buildTimeScale(rightCol);
  const scaleUI = buildScaleExaggeration(rightCol);
  const ringRunUI = buildRingRunUI(root);
  const nav = buildNavList(root);
  const help = buildHelp(root);
  root.appendChild(el('div', 'hud-help-chip', 'H · Controls'));
  const pickLabel = el('div', 'hud-picklabel');
  root.appendChild(pickLabel);
  pickLabelEl = pickLabel;
  const card = buildInfoCard(root);

  els = {
    speedVal: readout.speedVal,
    modeVal: readout.modeVal,
    targetLine: readout.targetLine,
    takeoff: readout.takeoff,
    tsVal: timeScale.val,
    tsSlider: timeScale.slider,
    scVal: scaleUI.val,
    scSlider: scaleUI.slider,
    nav: nav.nav,
    navItems: nav.items,
    help,
    card,
    assistPill: timeScale.pill,
    rrStrip: ringRunUI.strip,
    rrLine: ringRunUI.line,
    rrFlash: ringRunUI.flashLine,
    ringCard: ringRunUI.card,
  };

  window.addEventListener('keydown', onKeyDown);

  // Touch devices (coarse pointer): flag <body> so CSS reveals the touch
  // cluster + help cheat-sheet, and mount the on-screen control cluster.
  if (matchMedia('(pointer: coarse)').matches) {
    document.body.classList.add('touch');
    buildTouchControls(root);
  }

  // Right-click closes the info and ring-result cards (left-click stays reserved
  // for cycling facts / reticle picking); suppress the browser menu while locked.
  document.addEventListener('contextmenu', (e) => {
    if (document.pointerLockElement) e.preventDefault();
    if (els.card.classList.contains('show')) {
      e.preventDefault();
      hideInfoCard();
    }
    if (els.ringCard.classList.contains('show')) {
      e.preventDefault();
      hideRingRunResult();
    }
  });
  // Pointer-locked WebKit fires `click` (not contextmenu) for right-button —
  // close on press so the card can't get stuck open behind a facts refresh.
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 2) return;
    if (els.card.classList.contains('show')) hideInfoCard();
    if (els.ringCard.classList.contains('show')) hideRingRunResult();
  });
  return els;
}

export function updateHUD(state) {
  if (!els || !state) return;
  latest = { ...latest, ...state };

  const _au = latest.speed / 80; // 80 game units = 1 AU
  const _boost = latest.boost || 0;
  els.speedVal.textContent = (_au >= 0.01
    ? `${_au.toPrecision(2)} AU/s`
    : `${(_au * 1.496e8).toLocaleString('en-US', { maximumFractionDigits: 0 })} km/s`)
    + (_boost > 1.01 ? ` ⚡×${_boost < 10 ? Math.round(_boost * 10) / 10 : Math.round(_boost)}` : '');
  els.modeVal.textContent = MODE_LABEL[latest.mode] || latest.mode;

  const target = latest.explicitTarget ? (BODY_MAP[latest.explicitTarget] || PROBE_MAP[latest.explicitTarget]) : null;
  els.targetLine.textContent = target
    ? `Target: ${emojiFor(target)} ${target.name}`
    : (latest.sunAU != null
      ? `${latest.sunAU >= 0.01 ? `${latest.sunAU.toPrecision(2)} AU` : `${Math.round(latest.sunAU * 1.496e8).toLocaleString('en-US')} km`} from Sun`
      : '');
  if (latest.nearestDist != null) {
    const nd = latest.nearestDist;
    els.targetLine.textContent += nd / 80 >= 0.01 ? ` · ${(nd / 80).toPrecision(2)} AU` : ` · ${Math.round(nd * 1.87e6).toLocaleString('en-US')} km`;
  }
  if (latest.eta != null) els.targetLine.textContent += ` · ETA ${fmtEta(latest.eta)}`;
  els.takeoff.classList.toggle('show', latest.mode === 'LANDED');

  // Sync nav selection.
  for (const [id, li] of els.navItems) li.classList.toggle('selected', id === latest.targetId);

  // Flight-assist pill (AUTOPILOT / RING RUN) + ring-run strip.
  if (state.assist !== undefined) {
    const run = state.assist === 'RINGRUN';
    els.assistPill.textContent = run ? 'RING RUN' : 'AUTOPILOT';
    els.assistPill.classList.toggle('rings', run);
  }
  const rr = state.ringRun;
  els.rrStrip.classList.toggle('show', !!rr);
  if (rr) updateRingStrip(els.rrLine, els.rrFlash, rr);

  // Keep the slider in sync when timeScale changed elsewhere (programmatic
  // .value assignment does not fire 'input', so no feedback loop).
  if (state.timeScale !== undefined && state.timeScale !== null) {
    const v = state.timeScale;
    els.tsSlider.value = String(timeToSlider(v));
    els.tsVal.textContent = formatTimeScale(v);
  }

  // Sync the exaggeration slider when scale changed elsewhere (no feedback loop).
  if (state.exaggeration !== undefined && state.exaggeration !== null) {
    const s = Number(state.exaggeration);
    els.scSlider.value = String(s * 100);
    els.scVal.textContent = scaleLabel(s);
  }
}

export function showInfoCard(bodyId) {
  if (!els) return;
  const body = BODY_MAP[bodyId] || PROBE_MAP[bodyId];
  if (!body) return;
  renderInfoCard(els.card, body);
  els.card.classList.add('show');
}

export function hideInfoCard() {
  if (!els) return;
  els.card.classList.remove('show');
}

export function showRingRunResult(result) {
  if (!els) return;
  renderRingResult(els.ringCard, result);
  els.ringCard.classList.add('show');
}

export function hideRingRunResult() {
  if (!els) return;
  els.ringCard.classList.remove('show');
}

// ---------------------------------------------------------------------------
// Contextual hints: one brief line, bottom-center, auto-fading. Dismissed by
// any keydown (onKeyDown) or pointerdown — engagement ends the hint.
let hintEl = null, hintTimer = 0;
function hideHint() {
  clearTimeout(hintTimer);
  hintEl?.classList.remove('show');
}
export function showHint(text, ms = 6000) {
  if (!hintEl) {
    hintEl = el('div', 'hud-hint');
    document.body.appendChild(hintEl);
    document.addEventListener('pointerdown', hideHint, { passive: true });
  }
  hintEl.textContent = text;
  hintEl.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(hideHint, ms);
}

// Crosshair hover label: names the body under the reticle so click-to-pick is
// visible before the first click. No-op when the id is unchanged.
let pickLabelEl = null, pickLabelId = null;
export function setPickLabel(bodyId) {
  if (!pickLabelEl) return;
  if (bodyId === pickLabelId) return;
  pickLabelId = bodyId;
  const b = bodyId ? (BODY_MAP[bodyId] || PROBE_MAP[bodyId]) : null;
  if (!b) { pickLabelEl.classList.remove('show'); return; }
  pickLabelEl.textContent = `${emojiFor(b)} ${b.name} · click for info`;
  pickLabelEl.classList.add('show');
}

// Live distance column in the destination list (refreshed on open + while open).
export function updateNavDistances(camPos, posFn) {
  if (!els) return;
  for (const [id, li] of els.navItems) {
    const span = li.querySelector('.nav-dist');
    if (!span) continue;
    const p = posFn(id);
    if (!p) { span.textContent = ''; continue; }
    const d = p.distanceTo(camPos);
    span.textContent = d / 80 >= 0.01
      ? `· ${(d / 80).toPrecision(2)} AU`
      : `· ${Math.round(d * 1.87e6).toLocaleString('en-US')} km`;
  }
}