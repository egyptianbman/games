// SIGN CONVENTION (binding for everything downstream):
//   state.steerX > 0 = turn RIGHT.
//   state.steerY > 0 = turn UP.
// Screen-space pointer Y grows downward, so the pointer's NDC Y is negated
// here. Callers must NOT flip it again.
//
// MOUSE vs KEYS — LAST SOURCE WINS: whichever input moved most recently owns
// the deflection, so a pointer parked off-centre never fights the keyboard and
// a key tap is never drowned out by a resting mouse. The losing source's target
// is dropped for the frame; the smoothed value still ramps through the switch.
// Leaving the canvas keeps the pointer in charge but aims it at 0, so the ship
// flies straight instead of snapping.
//
// TOUCH: finger position maps through the exact same absolute NDC path as the
// mouse (reusing the smoothing/assist pipeline), only the FIRST active touch
// steers. On release the finger is gone, so the pointer drops to its "fly
// straight" aim-at-zero state rather than sticking at the last deflection.
// Virtual boost (on-screen button) ORs with the Shift keys; pause is fed
// through the same presses set as the P/Esc key.
import { CONFIG } from '../config.js';

const MAX_DT = 1 / 20;

// Steer deflection per key, as [x, y] in the sign convention above.
const KEY_STEER = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

// Contract actions for isDown()/consumePress().
const ACTIONS = {
  boost: ['ShiftLeft', 'ShiftRight'],
  pause: ['KeyP', 'Escape'],
  restart: ['KeyR'],
  mute: ['KeyM'],
};

// Flattened so the per-frame and per-key paths never allocate an iterator.
const KEY_CODES = Object.keys(KEY_STEER);
const ACTION_ENTRIES = Object.keys(ACTIONS).map((action) => [action, ACTIONS[action]]);

const PREVENT_DEFAULT = new Set([
  ...Object.keys(KEY_STEER),
  ...ACTIONS.boost,
  'Space',
]);

function clampUnit(v) {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

export function createInput(canvas) {
  const state = { steerX: 0, steerY: 0, boost: false };

  const held = new Set();
  const presses = new Set();

  let pointerInside = false;
  let pointerX = 0;
  let pointerY = 0;
  // Start on the keyboard: before the pointer has ever moved it must not zero
  // out WASD, and the pointer's initial target is dead centre anyway.
  let source = 'keys';
  let touchId = null;        // pointerId of the steering finger, or null
  let boostVirtual = false;  // held state of the on-screen boost button

  let lastNow = null;

  function trackPointer(event) {
    // The canvas is inset:0 inside a fixed full-viewport #app, so viewport
    // size is the correct NDC denominator and avoids a layout read per move.
    pointerX = (event.clientX / window.innerWidth) * 2 - 1;
    pointerY = -((event.clientY / window.innerHeight) * 2 - 1);
    pointerInside = true;
    source = 'pointer';
  }

  function onPointerDown(event) {
    // Touch only: a finger must land before it can steer. Mouse click does
    // nothing here, so desktop behaviour is untouched.
    if (event.pointerType !== 'touch') return;
    if (touchId !== null) return; // only the first active finger steers
    touchId = event.pointerId;
    trackPointer(event);
  }

  function onPointerMove(event) {
    if (event.pointerType === 'touch' && event.pointerId !== touchId) return;
    trackPointer(event);
  }

  function onPointerEnd(event) {
    if (event.pointerType !== 'touch' || event.pointerId !== touchId) return;
    touchId = null;
    // The finger is gone. Drop to aim-at-zero (same fallback as pointerleave)
    // so steering eases back and the ship flies straight instead of sticking
    // at the last deflection. source stays 'pointer': a stray compat mouse
    // event must not resurrect the stale position either.
    pointerInside = false;
  }

  function onPointerLeave() {
    pointerInside = false;
  }

  function onKeyDown(event) {
    if (PREVENT_DEFAULT.has(event.code)) event.preventDefault();

    held.add(event.code);
    if (KEY_STEER[event.code] || ACTIONS.boost.includes(event.code)) source = 'keys';

    if (event.repeat) return;
    for (let i = 0; i < ACTION_ENTRIES.length; i++) {
      const [action, codes] = ACTION_ENTRIES[i];
      if (codes.includes(event.code)) presses.add(action);
    }
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  // Alt-tab / window switch eats the keyup, which would otherwise stick boost
  // or a steer key on for the rest of the run.
  function onBlur() {
    held.clear();
    pointerInside = false;
    touchId = null;
  }

  function update() {
    const now = performance.now();
    const dt = lastNow === null ? 0 : Math.min((now - lastNow) / 1000, MAX_DT);
    lastNow = now;

    let boostDown = false;
    const boostCodes = ACTIONS.boost;
    for (let i = 0; i < boostCodes.length; i++) {
      if (held.has(boostCodes[i])) { boostDown = true; break; }
    }
    // OR, not override: keyboard and the virtual button are independent
    // sources of the same intent, and either one holding must engage boost.
    state.boost = boostDown || boostVirtual;

    let targetX = 0;
    let targetY = 0;

    if (source === 'pointer') {
      if (pointerInside) {
        targetX = pointerX * CONFIG.ship.mouseSensitivity;
        targetY = pointerY * CONFIG.ship.mouseSensitivity;
      }
    } else {
      const gain = CONFIG.ship.keySensitivity;
      for (let i = 0; i < KEY_CODES.length; i++) {
        const code = KEY_CODES[i];
        if (!held.has(code)) continue;
        const axis = KEY_STEER[code];
        targetX += axis[0] * gain;
        targetY += axis[1] * gain;
      }
      targetX = clampUnit(targetX);
      targetY = clampUnit(targetY);
    }

    targetX = clampUnit(targetX);
    targetY = clampUnit(targetY);

    // Exponential approach: frame-rate independent, so a key tap ramps at the
    // same rate at 30fps and 144fps.
    const k = 1 - Math.exp(-CONFIG.ship.steerResponse * dt);
    state.steerX += (targetX - state.steerX) * k;
    state.steerY += (targetY - state.steerY) * k;

    const dz = CONFIG.ship.steerDeadZone;
    if (state.steerX > -dz && state.steerX < dz) state.steerX = 0;
    if (state.steerY > -dz && state.steerY < dz) state.steerY = 0;
  }

  function isDown(action) {
    const codes = ACTIONS[action];
    if (!codes) return false;
    for (let i = 0; i < codes.length; i++) {
      if (held.has(codes[i])) return true;
    }
    return false;
  }

  function consumePress(action) {
    if (!presses.has(action)) return false;
    presses.delete(action);
    return true;
  }

  // On-screen controls fold into the existing sources rather than adding new
  // ones: boost ORs with the Shift keys, and pressPause feeds the same set
  // consumePress('pause') drains.
  function setBoostVirtual(on) {
    boostVirtual = !!on;
  }

  function pressPause() {
    presses.add('pause');
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  function dispose() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerEnd);
    canvas.removeEventListener('pointercancel', onPointerEnd);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);

    held.clear();
    presses.clear();
    state.steerX = 0;
    state.steerY = 0;
    state.boost = false;
    touchId = null;
    boostVirtual = false;
    lastNow = null;
  }

  const api = { state, update, isDown, consumePress, setBoostVirtual, pressPause, dispose };

  // Coarse pointer (iPad/touch): mount the on-screen controls. Desktop never
  // sees any of this — the gate keeps desktop byte-comparable.
  if (typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches) {
    mountTouchControls(api);
  }

  return api;
}

// ---------------------------------------------------------------- touch UI
// Runtime-injected cluster (no index.html edits): a hold-to-boost button and
// a pause button, styled by styles/touch.css which is ALSO injected here —
// a <link> is preferred over an inline <style> so the rules live in their own
// stylesheet instead of being duplicated as a string.
function mountTouchControls(api) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = './styles/touch.css';
  document.head.appendChild(link);

  document.body.classList.add('touch');

  const cluster = document.createElement('div');
  cluster.className = 'touch-controls';

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'touch-btn touch-btn--pause';
  pauseBtn.setAttribute('aria-label', 'Pause');
  pauseBtn.textContent = '⏸';

  const boostBtn = document.createElement('button');
  boostBtn.type = 'button';
  boostBtn.className = 'touch-btn touch-btn--boost';
  boostBtn.setAttribute('aria-label', 'Boost');
  boostBtn.textContent = '🚀';

  cluster.append(pauseBtn, boostBtn);
  document.body.appendChild(cluster);

  // Hold-to-boost: engage on pointerdown, disengage on EVERY release path
  // (up / cancel / leave) so thrust can never stick when the finger slides
  // off the button, the OS cancels the touch, or a hover-capable pointer
  // leaves. No setPointerCapture: losing the button IS the release signal.
  const releaseBoost = () => {
    boostBtn.classList.remove('held');
    api.setBoostVirtual(false);
  };
  boostBtn.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    boostBtn.classList.add('held');
    api.setBoostVirtual(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    boostBtn.addEventListener(type, releaseBoost);
  }
  boostBtn.addEventListener('contextmenu', (event) => event.preventDefault());

  pauseBtn.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    pauseBtn.classList.add('held');
    api.pressPause();
  });
  const releasePause = () => pauseBtn.classList.remove('held');
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    pauseBtn.addEventListener(type, releasePause);
  }
  pauseBtn.addEventListener('contextmenu', (event) => event.preventDefault());

  // The menu's .controls list documents keyboard/mouse only; rewrite the
  // relevant rows for touch instead of appending contradictory duplicates.
  const list = document.querySelector('dl.controls');
  if (list) {
    const hints = { Steer: 'Drag anywhere', Boost: 'Hold 🚀', Pause: 'Tap ⏸' };
    for (const row of list.children) {
      const term = row.querySelector('dt');
      const detail = term && row.querySelector('dd');
      const hint = detail && hints[term.textContent];
      if (hint) detail.textContent = hint;
    }
  }
}
