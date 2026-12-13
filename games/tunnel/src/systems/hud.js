import { CONFIG } from '../config.js';
import { formatScore } from './scoring.js';
import { insertScore, sanitizeName, saveBoard, saveName } from './leaderboard.js';

const BUTTONS = {
  start: 'btn-start',
  resume: 'btn-resume',
  restart: 'btn-restart',
  menu: 'btn-menu',
  quit: 'btn-quit',
};

// Screen-edge "next ring" indicator tunables. SHOW_DEG keeps the arrow away
// while the ring is still near the travel axis; FULL_DEG is where it reaches
// full opacity. EDGE_MARGIN keeps it inside the viewport chrome.
const SHOW_DEG = 14;
const FULL_DEG = 32;
const EDGE_MARGIN = 52;
const ARROW_HALF = 17; // half the chevron box, for centering

const RAD_TO_DEG = 180 / Math.PI;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function createHud() {
  const hudRoot = document.getElementById('hud');
  const overlay = document.getElementById('overlay');
  const flashEl = document.getElementById('flash');
  const scoreEl = document.getElementById('hud-score-value');
  const comboStat = document.querySelector('.hud-stat--combo');
  const comboEl = document.getElementById('hud-combo-value');
  const shieldsEl = document.getElementById('hud-shields');
  const speedFill = document.getElementById('hud-speed-fill');
  const speedEl = document.getElementById('hud-speed-value');
  const ringEl = document.getElementById('hud-ring-value');
  const bestEl = document.getElementById('hud-best-value');
  const menuBestEl = document.getElementById('menu-best');
  const popupEl = document.getElementById('hud-popup');
  const toastEl = document.getElementById('hud-toast');

  // Screen-edge chevron pointing at the next ring when it drifts off the
  // travel axis. Lives inside #hud so the existing data-visible rule hides it
  // along with everything else outside 'running'.
  const arrowEl = document.createElement('div');
  arrowEl.id = 'hud-next-arrow';
  arrowEl.setAttribute('aria-hidden', 'true');
  // Points +x by default; update() rotates by -screenAngle (CSS y is down).
  arrowEl.innerHTML =
    '<svg width="34" height="34" viewBox="0 0 34 34">' +
    '<path d="M8 4 L28 17 L8 30 L14 17 Z" fill="#ffb347"/></svg>';
  hudRoot.appendChild(arrowEl);

  // Last written values, so we only touch the DOM when something changed.
  let arrowX = -1;
  let arrowY = -1;
  let arrowRot = -999;
  let arrowOpacity = -1;
  const results = {
    score: document.getElementById('go-score'),
    rings: document.getElementById('go-rings'),
    perfect: document.getElementById('go-perfect'),
    combo: document.getElementById('go-combo'),
    best: document.getElementById('go-best'),
  };

  // ---- gameover leaderboard ----
  const boardEl = document.getElementById('go-board');
  const nameForm = document.getElementById('go-name-form');
  const nameInput = document.getElementById('go-name');
  const saveBtn = document.getElementById('go-save');
  let boardEntries = [];
  let boardScore = 0;        // score of the run that just ended, for insertScore
  let savedMark = null;      // {name, score} of the entry just saved, for highlight
  let savedTimer = 0;

  function renderBoard() {
    boardEl.textContent = '';
    for (const entry of boardEntries) {
      const li = document.createElement('li');
      // Names go in via textContent only — never innerHTML from storage.
      if (savedMark && entry.name === savedMark.name && entry.score === savedMark.score) {
        li.dataset.saved = 'true';
      }
      const nameSpan = document.createElement('span');
      nameSpan.className = 'board-name';
      nameSpan.textContent = entry.name;
      const scoreSpan = document.createElement('span');
      scoreSpan.className = 'board-score';
      scoreSpan.textContent = formatScore(entry.score);
      li.append(nameSpan, scoreSpan);
      boardEl.appendChild(li);
    }
  }

  nameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = sanitizeName(nameInput.value);
    saveName(name);
    boardEntries = insertScore(boardEntries, { name, score: boardScore });
    saveBoard(boardEntries);
    savedMark = { name, score: boardScore };
    renderBoard();
    // Brief 'Saved ✓' acknowledgement, then collapse the form.
    saveBtn.textContent = 'Saved \u2713';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      savedTimer = 0;
      saveBtn.textContent = 'Save score';
      nameForm.hidden = true;
    }, 900);
  });

  const pips = [];
  const wired = [];

  let hot = false;
  let hotHold = 0;
  let boosting = false;
  let speedMax = CONFIG.ship.maxSpeed;
  let shownSpeed = 0;    // smoothed raw speed, drives the bar width
  let targetSpeed = 0;   // true raw speed, drives the readout
  let shownPct = -1;
  let shownSpeedText = -1;
  let toastTimer = 0;
  let flashFrame = 0;

  function writeText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function setHot(on) {
    if (on === hot) return;
    hot = on;
    comboStat.dataset.hot = on ? 'true' : 'false';
  }

  function buildPips(max) {
    shieldsEl.textContent = '';
    pips.length = 0;
    for (let i = 0; i < max; i++) {
      const pip = document.createElement('span');
      pip.className = 'hud-shield';
      pip.dataset.on = 'true';
      shieldsEl.appendChild(pip);
      pips.push(pip);
    }
  }

  function paintSpeed() {
    const pct = Math.round(clamp01(shownSpeed / speedMax) * 100);
    if (pct !== shownPct) {
      shownPct = pct;
      speedFill.style.width = pct + '%';
    }
    const shown = Math.round(targetSpeed);
    if (shown !== shownSpeedText) {
      shownSpeedText = shown;
      speedEl.textContent = String(shown);
    }
  }

  // Scalar scratch values for the indicator math (no per-frame allocation).
  function updateNextArrow(state) {
    const next = state.rings.next;
    const running = state.mode === 'running' && next;
    let opacity = 0;
    let x = 0;
    let y = 0;
    let rot = 0;

    if (running) {
      const ship = state.ship;
      const nextPos = next.position;
      // Vector from ship to ring, dotted against the ship basis in scalars.
      const dx = nextPos.x - ship.position.x;
      const dy = nextPos.y - ship.position.y;
      const dz = nextPos.z - ship.position.z;
      const fwd = dx * ship.forward.x + dy * ship.forward.y + dz * ship.forward.z;
      const lat = dx * ship.right.x + dy * ship.right.y + dz * ship.right.z;
      const ver = dx * ship.up.x + dy * ship.up.y + dz * ship.up.z;

      if (fwd > 0) {
        const offAxisDeg = Math.atan2(Math.hypot(lat, ver), fwd) * RAD_TO_DEG;
        if (offAxisDeg >= SHOW_DEG) {
          opacity = clamp01((offAxisDeg - SHOW_DEG) / (FULL_DEG - SHOW_DEG));
          const screenAngle = Math.atan2(ver, lat);
          // Ray from screen centre toward the ring direction; distance to the
          // nearest (margin-clamped) viewport edge along that ray.
          const cos = Math.cos(screenAngle);
          const sin = Math.sin(screenAngle);
          const cx = window.innerWidth * 0.5;
          const cy = window.innerHeight * 0.5;
          const rayToEdge = Math.min(
            cos !== 0 ? (cx - EDGE_MARGIN) / Math.abs(cos) : Infinity,
            sin !== 0 ? (cy - EDGE_MARGIN) / Math.abs(sin) : Infinity,
          );
          // +lat is screen right, +ver is screen up, but CSS y grows down.
          x = cx + cos * rayToEdge - ARROW_HALF;
          y = cy - sin * rayToEdge - ARROW_HALF;
          rot = -screenAngle * RAD_TO_DEG;
        }
      }
    }

    // Quantise and compare so idle frames never touch the DOM.
    const qx = Math.round(x);
    const qy = Math.round(y);
    const qrot = Math.round(rot);
    const qop = Math.round(opacity * 50) / 50;
    if (qx !== arrowX || qy !== arrowY) {
      arrowEl.style.transform = 'translate(' + qx + 'px, ' + qy + 'px) rotate(' + qrot + 'deg)';
      arrowX = qx;
      arrowY = qy;
      arrowRot = qrot;
    } else if (qrot !== arrowRot) {
      arrowEl.style.transform = 'translate(' + qx + 'px, ' + qy + 'px) rotate(' + qrot + 'deg)';
      arrowRot = qrot;
    }
    if (qop !== arrowOpacity) {
      arrowEl.style.opacity = String(qop);
      arrowOpacity = qop;
    }
  }

  return {
    setScore(n) {
      writeText(scoreEl, formatScore(n));
    },

    setBest(n) {
      const text = formatScore(n);
      writeText(bestEl, text);
      writeText(menuBestEl, text);
    },

    setCombo(multiplier, _streak) {
      writeText(comboEl, multiplier.toFixed(1) + '\u00d7');
      const on = multiplier >= CONFIG.hud.comboHotMin;
      hotHold = on ? CONFIG.hud.comboHotHold : 0;
      setHot(on);
    },

    setShields(current, max) {
      if (pips.length !== max) buildPips(max);
      for (let i = 0; i < pips.length; i++) {
        pips[i].dataset.on = i < current ? 'true' : 'false';
      }
    },

    // Direct set: main.js only calls this when the ring index changes, so the
    // bar is smoothed per frame in update() instead.
    setSpeed(current, max) {
      speedMax = max > 0 ? max : 1;
      targetSpeed = current;
      shownSpeed = current;
      paintSpeed();
    },

    setRing(n) {
      writeText(ringEl, String(n));
    },

    popup(text, opts) {
      popupEl.textContent = text;
      popupEl.dataset.tier = opts.tier;
      // The animation only replays if the element is seen without data-show,
      // hence the forced reflow between the two attribute writes.
      popupEl.dataset.show = 'false';
      void popupEl.offsetWidth;
      popupEl.dataset.show = 'true';
    },

    toast(text) {
      clearTimeout(toastTimer);
      toastEl.textContent = text;
      toastEl.dataset.show = 'true';
      toastTimer = setTimeout(() => {
        toastTimer = 0;
        toastEl.dataset.show = 'false';
      }, CONFIG.hud.toastDuration * 1000);
    },

    flash(color, opacity) {
      cancelAnimationFrame(flashFrame);
      flashEl.style.background = color;
      flashEl.style.opacity = String(opacity);
      // Drop it next frame so the tint is painted at full strength first.
      flashFrame = requestAnimationFrame(() => {
        flashFrame = 0;
        flashEl.style.opacity = '0';
      });
    },

    setMode(mode) {
      overlay.dataset.mode = mode;
      hudRoot.dataset.visible = mode === 'running' ? 'true' : 'false';
    },

    setResults(r) {
      writeText(results.score, formatScore(r.score));
      writeText(results.rings, String(r.rings));
      writeText(results.perfect, String(r.perfects));
      writeText(results.combo, String(r.bestCombo));
      writeText(results.best, formatScore(r.best));

      // Fresh run's results: drop any previous save state, show the board
      // whether or not this run qualified, and pre-fill the pilot name.
      clearTimeout(savedTimer);
      savedTimer = 0;
      saveBtn.textContent = 'Save score';
      savedMark = null;
      boardEntries = r.board || [];
      boardScore = r.score;
      renderBoard();
      nameInput.value = r.pilotName || '';
      nameForm.hidden = !r.qualified;
    },

    bind(action, handler) {
      const id = BUTTONS[action];
      if (!id) return;
      const el = document.getElementById(id);
      el.addEventListener('click', handler);
      wired.push([el, handler]);
    },

    update(dt, state) {
      targetSpeed = state.ship.speed;
      shownSpeed += (targetSpeed - shownSpeed) * (1 - Math.exp(-CONFIG.hud.speedBarLerp * dt));
      paintSpeed();

      const boost = state.input.boost === true;
      if (boost !== boosting) {
        boosting = boost;
        speedFill.dataset.boost = boost ? 'true' : 'false';
      }

      if (hotHold > 0) {
        hotHold -= dt;
        if (hotHold <= 0) setHot(false);
      }

      updateNextArrow(state);
    },

    dispose() {
      arrowEl.remove();
      for (let i = 0; i < wired.length; i++) {
        wired[i][0].removeEventListener('click', wired[i][1]);
      }
      wired.length = 0;
      clearTimeout(toastTimer);
      clearTimeout(savedTimer);
      savedTimer = 0;
      cancelAnimationFrame(flashFrame);
      toastTimer = 0;
      flashFrame = 0;
      shieldsEl.textContent = '';
      pips.length = 0;
    },
  };
}
