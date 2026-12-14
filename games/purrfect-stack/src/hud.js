// Purrfect Stack — HUD slice: binds the fixed DOM in index.html (ids binding).
// Presentation only; game logic lives in gameplay.js.
export function createHud() {
  const overlay = document.getElementById('overlay');
  const hud = document.getElementById('hud');
  const scoreEl = document.getElementById('hud-score-value');
  const pointsEl = document.getElementById('hud-points-value');
  const comboEl = document.getElementById('hud-combo');
  const comboValueEl = document.getElementById('hud-combo-value');
  const toastsEl = document.getElementById('hud-toasts');
  const muteBtn = document.getElementById('btn-mute');
  const muteIcon = document.getElementById('mute-icon');
  const menuBestEl = document.getElementById('menu-best');
  const goScoreEl = document.getElementById('go-score');
  const goPerfectsEl = document.getElementById('go-perfects');
  const goBestEl = document.getElementById('go-best');

  const TOAST_TTL = 1200;
  const TOAST_MAX = 3;

  function showScreen(name) {
    overlay.dataset.mode = name;
    const playing = name === 'play';
    hud.hidden = !playing;
    hud.setAttribute('aria-hidden', String(!playing));
    overlay.setAttribute('aria-hidden', String(playing));
  }

  function setCats(n) {
    scoreEl.textContent = String(n);
    goScoreEl.textContent = String(n); // gameover card mirrors the live count
  }

  function setPoints(n) {
    pointsEl.textContent = String(n);
  }

  function setBest(n) {
    menuBestEl.textContent = String(n);
    goBestEl.textContent = String(n);
  }

  function setCombo(n) {
    comboValueEl.textContent = String(n);
    comboEl.hidden = n < 2;
  }

  function setPerfects(n) {
    goPerfectsEl.textContent = String(n);
  }

  function toast(text, kind = 'info') {
    const el = document.createElement('div');
    el.className = kind === 'perfect' ? 'toast toast--perfect' : 'toast';
    el.textContent = text;
    toastsEl.appendChild(el);
    while (toastsEl.children.length > TOAST_MAX) toastsEl.firstChild.remove();
    setTimeout(() => el.remove(), TOAST_TTL);
  }

  function onStart(cb) {
    document.getElementById('btn-start').addEventListener('click', cb);
  }

  function onRestart(cb) {
    document.getElementById('btn-restart').addEventListener('click', cb);
  }

  function onMuteToggle(cb) {
    muteBtn.addEventListener('click', cb);
  }

  function setMutedIcon(isMuted) {
    muteIcon.textContent = isMuted ? '🔇' : '🔊';
    muteBtn.setAttribute('aria-label', isMuted ? 'Unmute sound' : 'Mute sound');
  }

  return {
    showScreen,
    setCats,
    setPoints,
    setBest,
    setCombo,
    setPerfects,
    toast,
    onStart,
    onRestart,
    onMuteToggle,
    setMutedIcon,
  };
}