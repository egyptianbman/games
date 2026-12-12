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

  let lastNow = null;

  function onPointerMove(event) {
    // The canvas is inset:0 inside a fixed full-viewport #app, so viewport
    // size is the correct NDC denominator and avoids a layout read per move.
    pointerX = (event.clientX / window.innerWidth) * 2 - 1;
    pointerY = -((event.clientY / window.innerHeight) * 2 - 1);
    pointerInside = true;
    source = 'pointer';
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
    state.boost = boostDown;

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

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  function dispose() {
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);

    held.clear();
    presses.clear();
    state.steerX = 0;
    state.steerY = 0;
    state.boost = false;
    lastNow = null;
  }

  return { state, update, isDown, consumePress, dispose };
}
