// DOM HUD, overlays, touch joystick / pedals and keyboard-friendly action
// button. main.js drives everything through the small API returned here.

import { FOOD_BY_ID } from './orders.js';

const $ = (id) => document.getElementById(id);
const HEART_GLYPH = '♥';
const HEART_MAX = 3;

export function createHUD(cb = {}) {
  const call = (name, ...args) => {
    const fn = cb[name];
    if (typeof fn === 'function') fn(...args);
  };

  const els = {
    hud: $('hud'),
    ticket: $('ticket'),
    orderNum: $('order-num'),
    streakNum: $('streak-num'),
    ticketItems: $('ticket-items'),
    steps: $('steps'),
    stepEls: Array.from(document.querySelectorAll('.step')),
    btnReset: $('btn-reset'),
    btnMute: $('btn-mute'),
    muteIcon: $('mute-icon'),
    btnPause: $('btn-pause'),
    driveHud: $('drive-hud'),
    hearts: $('hearts'),
    destIcon: $('dest-icon'),
    destLabel: $('dest-label'),
    destDist: $('dest-dist'),
    speedo: $('speedo'),
    speedValue: $('speed-value'),
    toast: $('toast'),
    hint: $('hint'),
    hintIcon: $('hint-icon'),
    hintText: $('hint-text'),
    actionBtn: $('action-btn'),
    actionIcon: $('action-icon'),
    actionLabel: $('action-label'),
    actionKey: $('action-key'),
    driveKeys: $('drive-keys'),
    touchPack: $('touch-pack'),
    joystick: $('joystick'),
    joystickKnob: $('joystick-knob'),
    touchDrive: $('touch-drive'),
    tLeft: $('t-left'),
    tRight: $('t-right'),
    tBrake: $('t-brake'),
    tGas: $('t-gas'),
    overlay: $('overlay'),
    panels: {
      menu: document.querySelector('[data-panel="menu"]'),
      paused: document.querySelector('[data-panel="paused"]'),
      delivered: document.querySelector('[data-panel="delivered"]'),
      failed: document.querySelector('[data-panel="failed"]'),
    },
    btnPlay: $('btn-play'),
    btnResume: $('btn-resume'),
    btnRestart: $('btn-restart'),
    btnMenu: $('btn-menu'),
    btnNext: $('btn-next'),
    btnDeliveredMenu: $('btn-delivered-menu'),
    btnRetry: $('btn-retry'),
    btnFailedMenu: $('btn-failed-menu'),
    menuBest: $('menu-best'),
    deliveredStars: $('delivered-stars'),
    deliveredNote: $('delivered-note'),
    deliveredStreak: $('delivered-streak'),
    deliveredHearts: $('delivered-hearts'),
    deliveredBest: $('delivered-best'),
    failedOrder: $('failed-order'),
    failedBest: $('failed-best'),
    hurtFlash: $('hurt-flash'),
    fade: $('fade'),
  };

  /* ------------------------------------------------------------
     State
     ------------------------------------------------------------ */
  let phase = 'menu';
  let overlayScreen = 'menu';
  let touchMode = false;
  let orderIds = [];
  let chips = [];
  let heartsCount = null;
  let lastDist = null;
  let lastSpeed = null;
  let lastHintKey = '';
  let drivingActive = true;
  let toastTimer = 0;
  let hintAnimTimer = 0;
  let keysDimTimer = 0;

  const joystick = { x: 0, y: 0, active: false };
  const touchState = { gas: false, brake: false, left: false, right: false };

  /* ------------------------------------------------------------
     Touch-mode detection
     ------------------------------------------------------------ */
  function setTouchMode(value) {
    const v = !!value;
    if (v === touchMode) return;
    touchMode = v;
    document.documentElement.classList.toggle('is-touch', touchMode);
    refreshTouchControls();
  }
  function detectTouch() {
    if (touchMode) return;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
    const touchPoints = navigator.maxTouchPoints || 0;
    if (coarse || (touchPoints > 0 && !fine)) setTouchMode(true);
  }
  detectTouch();
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') setTouchMode(true);
  }, { capture: true, passive: true });
  window.addEventListener('touchstart', () => setTouchMode(true), { capture: true, passive: true });

  /* ------------------------------------------------------------
     Touch controls: joystick
     ------------------------------------------------------------ */
  const JOY_MAX = 42;
  function setJoystickFromEvent(e) {
    const rect = els.joystick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    const max = Math.min(JOY_MAX, rect.width * 0.34);
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    els.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    joystick.x = dx / max;
    joystick.y = dy / max;
  }
  function releaseJoystick() {
    joystick.active = false;
    joystick.x = 0;
    joystick.y = 0;
    els.joystickKnob.style.transform = 'translate(0px, 0px)';
  }
  els.joystick.addEventListener('pointerdown', (e) => {
    if (joystick.active) return;
    e.preventDefault();
    joystick.active = true;
    try { els.joystick.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    setJoystickFromEvent(e);
  });
  els.joystick.addEventListener('pointermove', (e) => {
    if (!joystick.active) return;
    e.preventDefault();
    setJoystickFromEvent(e);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    els.joystick.addEventListener(ev, () => {
      if (joystick.active) releaseJoystick();
    });
  }
  els.joystick.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ------------------------------------------------------------
     Touch controls: hold buttons (gas, brake, steer)
     ------------------------------------------------------------ */
  function bindHold(el, key) {
    const down = (e) => {
      e.preventDefault();
      touchState[key] = true;
      el.classList.add('is-down');
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const up = () => {
      if (!touchState[key]) return;
      touchState[key] = false;
      el.classList.remove('is-down');
    };
    el.addEventListener('pointerdown', down);
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(ev, up);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindHold(els.tGas, 'gas');
  bindHold(els.tBrake, 'brake');
  bindHold(els.tLeft, 'left');
  bindHold(els.tRight, 'right');

  function releaseTouchState() {
    touchState.gas = touchState.brake = touchState.left = touchState.right = false;
    for (const el of [els.tGas, els.tBrake, els.tLeft, els.tRight]) el.classList.remove('is-down');
    if (joystick.active) releaseJoystick();
  }

  /* ------------------------------------------------------------
     Overlays and phases
     ------------------------------------------------------------ */
  function showOverlay(name) {
    overlayScreen = name || null;
    if (!name) {
      els.overlay.hidden = true;
      releaseTouchState();
      refreshTouchControls();
      return;
    }
    els.overlay.hidden = false;
    els.overlay.dataset.screen = name;
    for (const [key, panel] of Object.entries(els.panels)) {
      panel.hidden = key !== name;
    }
    els.overlay.scrollTop = 0;
    releaseTouchState();
    refreshTouchControls();
  }

  function setPhase(next) {
    phase = next;
    document.body.dataset.phase = next;
    const inPlay = next === 'pack' || next === 'drive';
    els.hud.hidden = next === 'menu';
    const driving = next === 'drive';
    if (driving) drivingActive = true;
    els.ticket.hidden = driving;
    els.driveHud.hidden = !driving;
    els.speedo.hidden = !driving;
    els.btnReset.hidden = !(driving && drivingActive);
    els.driveKeys.hidden = !driving;
    if (driving) {
      els.driveKeys.classList.remove('is-dim');
      window.clearTimeout(keysDimTimer);
      keysDimTimer = window.setTimeout(() => els.driveKeys.classList.add('is-dim'), 9000);
    }
    if (!inPlay) {
      hideAction();
      hideHint();
      releaseTouchState();
    }
    refreshTouchControls();
  }

  function refreshTouchControls() {
    const inOverlay = overlayScreen !== null;
    const showPack = touchMode && phase === 'pack' && !inOverlay;
    const showDrive = touchMode && phase === 'drive' && !inOverlay && drivingActive;
    els.touchPack.hidden = !showPack;
    els.touchDrive.hidden = !showDrive;
    els.btnReset.hidden = !(phase === 'drive' && drivingActive);
    if (!showPack) {
      if (joystick.active) releaseJoystick();
    }
    if (!showDrive) {
      touchState.gas = touchState.brake = touchState.left = touchState.right = false;
      for (const el of [els.tGas, els.tBrake, els.tLeft, els.tRight]) el.classList.remove('is-down');
    }
    // The action button is shown/hidden by game logic, but overlays and the
    // drive phase should always hide it.
    if (inOverlay || phase === 'drive') els.actionBtn.hidden = true;
  }
  refreshTouchControls();

  function setDrivingActive(active) {
    drivingActive = !!active;
    if (!drivingActive) releaseTouchState();
    refreshTouchControls();
  }

  /* ------------------------------------------------------------
     Order ticket
     ------------------------------------------------------------ */
  function setOrder(ids, orderNumber, streak = 0) {
    orderIds = ids.slice();
    els.orderNum.textContent = `#${orderNumber}`;
    els.streakNum.textContent = String(streak);
    els.ticketItems.textContent = '';
    chips = orderIds.map((id) => {
      const f = FOOD_BY_ID[id] || { emoji: '🍽️', name: id };
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.dataset.food = id;
      const emoji = document.createElement('span');
      emoji.className = 'chip-emoji';
      emoji.textContent = f.emoji;
      const name = document.createElement('span');
      name.className = 'chip-name';
      name.textContent = f.name;
      const tick = document.createElement('span');
      tick.className = 'chip-tick';
      tick.textContent = '✓';
      chip.append(emoji, name, tick);
      els.ticketItems.appendChild(chip);
      return chip;
    });
    updateChips([], null);
  }

  function updateChips(packedIds = [], carryingId = null) {
    const packed = new Set(packedIds);
    for (let i = 0; i < chips.length; i++) {
      const id = orderIds[i];
      const done = packed.has(id);
      chips[i].classList.toggle('is-done', done);
      chips[i].classList.toggle('is-picked', !done && carryingId === id);
    }
  }

  function setStreak(n) {
    els.streakNum.textContent = String(n);
  }

  /* ------------------------------------------------------------
     Steps
     ------------------------------------------------------------ */
  function setStep(step) {
    const order = ['pack', 'load', 'drive'];
    const cur = Math.max(0, order.indexOf(step));
    for (let i = 0; i < els.stepEls.length; i++) {
      const el = els.stepEls[i];
      const name = el.dataset.step;
      const idx = order.indexOf(name);
      el.classList.toggle('is-active', idx === cur);
      el.classList.toggle('is-done', idx < cur);
    }
  }

  /* ------------------------------------------------------------
     Hearts, distance, speed
     ------------------------------------------------------------ */
  function buildHearts() {
    els.hearts.textContent = '';
    for (let i = 0; i < HEART_MAX; i++) {
      const h = document.createElement('span');
      h.className = 'heart';
      h.textContent = HEART_GLYPH;
      els.hearts.appendChild(h);
    }
  }
  buildHearts();

  function setHearts(n) {
    const val = Math.max(0, Math.min(HEART_MAX, n));
    const prev = heartsCount;
    heartsCount = val;
    const hearts = els.hearts.children;
    for (let i = 0; i < hearts.length; i++) {
      const el = hearts[i];
      const full = i < val;
      el.classList.toggle('is-empty', !full);
      el.classList.remove('is-lost', 'is-gain');
      if (prev !== null && prev !== val) {
        if (val < prev && i === val) {
          void el.offsetWidth;
          el.classList.add('is-lost');
          window.setTimeout(() => el.classList.remove('is-lost'), 620);
        } else if (val > prev && i === val - 1) {
          void el.offsetWidth;
          el.classList.add('is-gain');
          window.setTimeout(() => el.classList.remove('is-gain'), 520);
        }
      }
    }
    els.hearts.setAttribute('aria-label', `${val} of ${HEART_MAX} hearts remaining`);
  }

  function setDistance(meters) {
    const v = Math.max(0, Math.round(meters));
    if (v === lastDist) return;
    lastDist = v;
    els.destDist.textContent = String(v);
  }

  function setDestination(dest = {}) {
    if (dest.name && els.destLabel) els.destLabel.textContent = dest.name;
    if (dest.icon && els.destIcon) els.destIcon.textContent = dest.icon;
    lastDist = null;
  }

  function setSpeed(kmh) {
    const v = Math.max(0, Math.round(kmh));
    if (v === lastSpeed) return;
    lastSpeed = v;
    els.speedValue.textContent = String(v);
  }

  /* ------------------------------------------------------------
     Toast, hint, action
     ------------------------------------------------------------ */
  function toast(text, kind = '', duration = 1900) {
    window.clearTimeout(toastTimer);
    els.toast.className = 'toast' + (kind ? ` toast--${kind}` : '');
    els.toast.textContent = text;
    void els.toast.offsetWidth;
    els.toast.classList.add('is-show');
    toastTimer = window.setTimeout(() => {
      els.toast.classList.remove('is-show');
    }, duration);
  }

  function hideToast() {
    window.clearTimeout(toastTimer);
    els.toast.classList.remove('is-show');
  }

  function setHint(icon, text) {
    if (!text) {
      hideHint();
      return;
    }
    const key = `${icon}|${text}`;
    els.hint.hidden = false;
    if (key === lastHintKey) return;
    lastHintKey = key;
    els.hintIcon.textContent = icon || '💡';
    els.hintText.textContent = text;
    els.hint.classList.remove('is-new');
    void els.hint.offsetWidth;
    els.hint.classList.add('is-new');
    window.clearTimeout(hintAnimTimer);
    hintAnimTimer = window.setTimeout(() => els.hint.classList.remove('is-new'), 360);
  }

  function hideHint() {
    lastHintKey = '';
    els.hint.hidden = true;
  }

  let actionShown = null;
  function showAction({ icon = '✋', label = 'Do it', key = 'E' } = {}) {
    if (phase === 'drive' || overlayScreen !== null) return;
    const sig = `${icon}|${label}|${key}`;
    els.actionBtn.hidden = false;
    if (sig === actionShown) return;
    actionShown = sig;
    els.actionIcon.textContent = icon;
    els.actionLabel.textContent = label;
    els.actionKey.textContent = key;
  }

  function hideAction() {
    actionShown = null;
    els.actionBtn.hidden = true;
  }

  /* ------------------------------------------------------------
     Misc feedback
     ------------------------------------------------------------ */
  function setMuted(muted) {
    els.muteIcon.textContent = muted ? '🔇' : '🔊';
    els.btnMute.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    els.btnMute.title = muted ? 'Unmute (M)' : 'Mute (M)';
  }

  function flashHurt() {
    els.hurtFlash.classList.remove('is-on');
    void els.hurtFlash.offsetWidth;
    els.hurtFlash.classList.add('is-on');
  }

  function setFade(on) {
    els.fade.classList.toggle('is-on', !!on);
  }

  function setBest(n) {
    const v = Math.max(0, n | 0);
    els.menuBest.textContent = String(v);
    els.deliveredBest.textContent = String(v);
    els.failedBest.textContent = String(v);
  }

  function showDelivered({ stars = 3, streak = 1, hearts = 3, best = 1, note = '' } = {}) {
    const starEls = els.deliveredStars.children;
    for (let i = 0; i < starEls.length; i++) {
      starEls[i].classList.remove('is-on');
    }
    void els.deliveredStars.offsetWidth;
    for (let i = 0; i < starEls.length; i++) {
      if (i < stars) starEls[i].classList.add('is-on');
    }
    els.deliveredStreak.textContent = String(streak);
    els.deliveredBest.textContent = String(best);
    els.deliveredHearts.textContent = HEART_GLYPH.repeat(Math.max(0, hearts)) + '♡'.repeat(Math.max(0, HEART_MAX - hearts));
    if (note) els.deliveredNote.textContent = note;
    showOverlay('delivered');
  }

  function showFailed({ order = 1, best = 0 } = {}) {
    els.failedOrder.textContent = String(order);
    els.failedBest.textContent = String(best);
    showOverlay('failed');
  }

  /* ------------------------------------------------------------
     Wire up buttons
     ------------------------------------------------------------ */
  function wire(el, name) {
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.preventDefault();
      call(name);
    });
  }
  wire(els.btnPlay, 'onPlay');
  wire(els.btnResume, 'onResume');
  wire(els.btnRestart, 'onRestart');
  wire(els.btnMenu, 'onMenu');
  wire(els.btnNext, 'onNext');
  wire(els.btnDeliveredMenu, 'onMenu');
  wire(els.btnRetry, 'onRetry');
  wire(els.btnFailedMenu, 'onMenu');
  wire(els.btnPause, 'onPause');
  wire(els.btnMute, 'onMute');
  wire(els.btnReset, 'onReset');
  wire(els.actionBtn, 'onAction');

  function bindAction(el, name) {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      call(name);
    });
  }

  return {
    els,
    joystick,
    touchState,
    touchPackEl: els.touchPack,
    isTouch() { return touchMode; },
    setTouchMode,
    setOrder,
    updateChips,
    setStreak,
    setStep,
    setPhase,
    setDrivingActive,
    setHearts,
    setDestination,
    setDistance,
    setSpeed,
    toast,
    hideToast,
    setHint,
    hideHint,
    showAction,
    hideAction,
    setMuted,
    flashHurt,
    setFade,
    setBest,
    showOverlay,
    showDelivered,
    showFailed,
    releaseTouchState,
    bindAction,
  };
}
