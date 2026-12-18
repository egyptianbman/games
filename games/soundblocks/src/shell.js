// SoundBlocks — app shell: title screen, toolbar, toasts, loading screen,
// sparkle backdrop. Binds the ids in index.html; main.js wires callbacks.

import { KEY_NAMES } from './gm-data.js';

const SCALE_LABELS = {
  major: 'Major',
  minor: 'Minor',
  pentatonic: 'Penta',
  blues: 'Blues',
  chromatic: 'Chrom',
};

const TOAST_MS = 3000;
const MAX_PARTICLES = 60;

const el = (id) => document.getElementById(id);

function btn(label, ariaLabel, cls = 'sb-btn', onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = label;
  b.setAttribute('aria-label', ariaLabel);
  b.title = ariaLabel;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export function createShell({ root = document.body } = {}) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const titleScreen = el('title-screen');
  const toolbar = el('toolbar');
  const loadingScreen = el('loading-screen');
  const toastRoot = el('toast-root');
  const sparkleCanvas = el('sparkles');

  // ================= title screen =================

  titleScreen.textContent = '';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'sb-title';

  const wordmark = document.createElement('h1');
  wordmark.className = 'sb-wordmark';
  wordmark.textContent = 'SoundBlocks';
  titleWrap.appendChild(wordmark);

  const menu = document.createElement('div');
  menu.className = 'sb-title-menu';

  const cb = { new: null, continue: null, demos: null, import: null, slot: null };
  const newBtn = btn('🆕 New', 'New song', 'sb-btn primary', () => cb.new && cb.new());
  const contBtn = btn('▶️ Continue', 'Continue last song', 'sb-btn', () => cb.continue && cb.continue());
  const demosBtn = btn('🎧 Demos', 'Demo songs', 'sb-btn', () => {
    closeDemos();
    cb.demos && cb.demos();
  });
  const importBtn = btn('⤓ Import MIDI', 'Import MIDI file', 'sb-btn', () => cb.import && cb.import());
  const slotsBtn = btn('💾 Load slot', 'Load a save slot', 'sb-btn', () => {
    const open = !slotsPanel.classList.contains('open');
    slotsPanel.classList.toggle('open', open);
    slotsPanel.hidden = !open;
  });
  menu.append(newBtn, contBtn, demosBtn, importBtn, slotsBtn);
  titleWrap.appendChild(menu);

  // slots panel: 3 slots × save/load/delete, all routed through onSlot's cb
  const slotsPanel = document.createElement('div');
  slotsPanel.className = 'sb-panel sb-slots';
  slotsPanel.hidden = true;
  slotsPanel.setAttribute('aria-label', 'Save slots');
  let slotCb = null;
  for (let n = 1; n <= 3; n += 1) {
    const row = document.createElement('div');
    row.className = 'sb-slot-row';
    const label = document.createElement('span');
    label.className = 'sb-slot-label';
    label.textContent = `Slot ${n}`;
    row.appendChild(label);
    for (const [action, glyph, aria] of [
      ['save', '💾', `Save to slot ${n}`],
      ['load', '📂', `Load slot ${n}`],
      ['delete', '🗑', `Delete slot ${n}`],
    ]) {
      row.appendChild(btn(glyph, aria, 'sb-btn sb-slot-btn', () => {
        slotCb && slotCb(action, n);
      }));
    }
    slotsPanel.appendChild(row);
  }
  titleWrap.appendChild(slotsPanel);

  const credit = document.createElement('p');
  credit.className = 'sb-credit';
  credit.textContent = 'Made by Baba ♥';
  titleWrap.appendChild(credit);

  titleScreen.appendChild(titleWrap);

  function closeSlots() {
    slotsPanel.classList.remove('open');
    slotsPanel.hidden = true;
  }

  // ================= demos panel =================

  const demosPanelEl = document.createElement('div');
  demosPanelEl.className = 'sb-demos';
  demosPanelEl.hidden = true;
  document.body.appendChild(demosPanelEl);

  // getPlayingId(demoId)→bool-ish is optional: when given, each row's Play
  // button becomes a Play/Stop toggle reflecting which demo is previewing.
  function openDemos(demos, onPlay, onRemix, getPlayingId) {
    demosPanelEl.textContent = '';
    const h = document.createElement('h2');
    h.textContent = 'Demo songs';
    demosPanelEl.appendChild(h);
    const toggles = [];
    function refreshToggles() {
      const playingId = getPlayingId ? getPlayingId() : null;
      for (const { demo, b } of toggles) {
        const on = demo.id === playingId;
        b.textContent = on ? '⏹ Stop' : '▶ Play';
        const label = on ? `Stop ${demo.title}` : `Play ${demo.title}`;
        b.setAttribute('aria-label', label);
        b.title = label;
        b.classList.toggle('primary', !on);
      }
    }
    for (const demo of demos) {
      const row = document.createElement('div');
      row.className = 'sb-demo-row';
      const t = document.createElement('span');
      t.className = 'sb-demo-title';
      t.textContent = demo.title;
      row.appendChild(t);
      const playB = btn('▶ Play', `Play ${demo.title}`, 'sb-btn primary', () => {
        // onPlay may return a promise (audio boot); refresh labels when settled
        Promise.resolve(onPlay(demo.id)).then(refreshToggles);
      });
      toggles.push({ demo, b: playB });
      row.appendChild(playB);
      row.appendChild(btn('🎛 Remix', `Remix ${demo.title}`, 'sb-btn', () => onRemix(demo.id)));
      demosPanelEl.appendChild(row);
    }
    demosPanelEl.appendChild(btn('✕ Close', 'Close demos', 'sb-btn ghost', () => closeDemos()));
    refreshToggles();
    demosPanelEl.hidden = false;
  }

  function closeDemos() {
    demosPanelEl.hidden = true;
  }

  // ================= toolbar =================

  toolbar.textContent = '';

  const playBtn = btn('▶', 'Play', 'sb-btn sb-play', null);
  let playing = false;
  let togglePlayCb = null;
  playBtn.addEventListener('click', () => {
    togglePlayCb && togglePlayCb(!playing);
  });
  // record arm: click toggles recording (main.js owns the state machine)
  const recordBtn = btn('● Rec', 'Record — play a section and play notes', 'sb-btn sb-rec', null);
  let recordCb = null;
  recordBtn.addEventListener('click', () => recordCb && recordCb());


  // play-scope caret: 'section' (default — the ACTIVE segment) | 'song'.
  // Two-item menu; picking one updates main's state and the check mark.
  let playScope = 'section';
  let scopeCb = null;
  let scopeMenuEl = null;
  const scopeBtn = btn('▾', 'Play scope — this section or whole song', 'sb-btn sb-play-scope', () => {
    if (scopeMenuEl) return closeScopeMenu();
    scopeMenuEl = document.createElement('div');
    scopeMenuEl.className = 'sb-ctx-menu';
    scopeMenuEl.setAttribute('role', 'menu');
    for (const [scope, label] of [['section', 'This section'], ['song', 'Whole song']]) {
      const it = document.createElement('button');
      it.type = 'button';
      it.className = 'sb-ctx-item';
      it.textContent = `${playScope === scope ? '✓ ' : ''}${label}`;
      it.addEventListener('click', () => {
        playScope = scope;
        scopeCb && scopeCb(scope);
        closeScopeMenu();
      });
      scopeMenuEl.appendChild(it);
    }
    document.body.appendChild(scopeMenuEl);
    const r = scopeBtn.getBoundingClientRect();
    scopeMenuEl.style.left = `${Math.max(8, r.left)}px`;
    scopeMenuEl.style.top = `${r.bottom + 6}px`;
    document.addEventListener('pointerdown', onScopeOutside, true);
    document.addEventListener('keydown', onScopeEsc);
  });
  function closeScopeMenu() {
    if (!scopeMenuEl) return;
    scopeMenuEl.remove();
    scopeMenuEl = null;
    document.removeEventListener('pointerdown', onScopeOutside, true);
    document.removeEventListener('keydown', onScopeEsc);
  }
  function onScopeOutside(e) {
    if (scopeMenuEl && !scopeMenuEl.contains(e.target)) closeScopeMenu();
  }
  function onScopeEsc(e) { if (e.key === 'Escape') closeScopeMenu(); }
  function setPlayScope(s) { playScope = s === 'song' ? 'song' : 'section'; }

  // Repeat + Measures: one button each, opening a small modal (round 7 —
  // they replace the old 1x/2x/3x button row). Labels mirror the ACTIVE
  // segment; main feeds them via setSegment and owns the model writes.
  const repeatBtn = btn('↻×1', 'Repeat — how many times this section plays', 'sb-btn sb-seg-repeat', null);
  const measuresBtn = btn('2 bars', 'Measures per section', 'sb-btn sb-seg-measures', null);
  let repeatCb = null;
  let measuresCb = null;
  repeatBtn.addEventListener('click', () => repeatCb && repeatCb());
  measuresBtn.addEventListener('click', () => measuresCb && measuresCb());

  // Swing button: opens the swing modal for the ACTIVE section (label mirrors
  // its swing amount, fed by setSegment).
  const swingBtn = btn('⇢0%', 'Swing — delay the offbeat eighths of this section', 'sb-btn sb-seg-swing', null);
  let swingCb = null;
  swingBtn.addEventListener('click', () => swingCb && swingCb());

  // tiny modal over the palette backdrop styling (no new CSS)
  function smallModal(titleText) {
    const overlay = document.createElement('div');
    overlay.className = 'sb-pal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const card2 = document.createElement('div');
    card2.className = 'sb-pal-card';
    const h2 = document.createElement('h2');
    h2.textContent = titleText;
    card2.append(h2);
    overlay.append(card2);
    document.body.append(overlay);
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
    return { card: card2, close };
  }

  // Repeat modal: number input 1..8 + 'Loop infinitely' checkbox. Looping
  // disables the number input (the count is irrelevant when looped).
  // Applies live on change; Done closes.
  function openRepeatModal({ repeat, loop }, onSubmit) {
    const { card: c2, close } = smallModal('Repeat');
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;align-items:center;';
    const num = document.createElement('input');
    num.type = 'number';
    num.min = '1';
    num.max = '8';
    num.value = String(repeat);
    num.className = 'sb-pal-name';
    num.setAttribute('aria-label', 'Repeat count (1 to 8)');
    num.disabled = !!loop;
    const loopBox = document.createElement('input');
    loopBox.type = 'checkbox';
    loopBox.checked = !!loop;
    loopBox.setAttribute('aria-label', 'Loop infinitely');
    const loopLab = document.createElement('label');
    loopLab.className = 'sb-pal-scope';
    loopLab.append(loopBox, document.createTextNode(' Loop infinitely'));
    const apply = () => onSubmit({
      repeat: Math.min(8, Math.max(1, Math.round(Number(num.value)) || 1)),
      loop: loopBox.checked,
    });
    num.addEventListener('change', apply);
    loopBox.addEventListener('change', () => { num.disabled = loopBox.checked; apply(); });
    const done = btn('Done', 'Done', 'sb-btn primary', close);
    row.append(num, loopLab);
    c2.append(row, done);
  }

  // Measures modal: open-ended count (1-64) — applies live, Done closes.
  function openMeasuresModal(measures, onSubmit) {
    const { card: c2, close } = smallModal('Measures per section');
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;align-items:center;';
    const num = document.createElement('input');
    num.type = 'number';
    num.min = '1';
    num.max = '64';
    num.value = String(measures);
    num.className = 'sb-pal-name';
    num.setAttribute('aria-label', 'Measures per section (1 to 64)');
    const apply = () => onSubmit(Math.min(64, Math.max(1, Math.round(Number(num.value)) || 1)));
    num.addEventListener('change', apply);
    const done = btn('Done', 'Done', 'sb-btn primary', close);
    row.append(num);
    c2.append(row, done);
  }

  // Swing modal: slider 0–70 % (0 = straight) — applies live, Done closes.
  function openSwingModal(swing, onSubmit) {
    const { card: c2, close } = smallModal('Swing');
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;align-items:center;';
    const rng = document.createElement('input');
    rng.type = 'range';
    rng.min = '0';
    rng.max = '70';
    rng.value = String(Math.round(Math.min(0.7, Math.max(0, swing || 0)) * 100));
    rng.setAttribute('aria-label', 'Swing amount (0 to 70 percent)');
    const out = document.createElement('output');
    out.className = 'sb-tempo-out';
    out.textContent = `${rng.value}%`;
    rng.addEventListener('input', () => { out.textContent = `${rng.value}%`; });
    rng.addEventListener('change', () => onSubmit(Number(rng.value) / 100));
    const done = btn('Done', 'Done', 'sb-btn primary', close);
    row.append(rng, out);
    c2.append(row, done);
  }

  // Master FX modal: reverb send 0–100 % + compressor toggle. Applies live
  // to the engine (session-only — the song model doesn't store FX state).
  function openFxModal({ reverb, comp }, onSubmit) {
    const { card: c2, close } = smallModal('Master FX');
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;align-items:center;';
    const rng = document.createElement('input');
    rng.type = 'range';
    rng.min = '0';
    rng.max = '100';
    rng.value = String(Math.round((reverb || 0) * 100));
    rng.setAttribute('aria-label', 'Reverb send (0 to 100 percent)');
    const out = document.createElement('output');
    out.className = 'sb-tempo-out';
    out.textContent = `${rng.value}%`;
    rng.addEventListener('input', () => { out.textContent = `${rng.value}%`; });
    rng.addEventListener('change', () => onSubmit({ reverb: Number(rng.value) / 100 }));
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = comp !== false;
    box.setAttribute('aria-label', 'Compressor');
    const lab = document.createElement('label');
    lab.className = 'sb-pal-scope';
    lab.append(box, document.createTextNode(' Compressor'));
    box.addEventListener('change', () => onSubmit({ comp: box.checked }));
    const done = btn('Done', 'Done', 'sb-btn primary', close);
    row.append(rng, out, lab);
    c2.append(row, done);
  }

  const tempoWrap = document.createElement('label');
  tempoWrap.className = 'sb-tempo';
  const tempoInput = document.createElement('input');
  tempoInput.type = 'range';
  tempoInput.min = '60';
  tempoInput.max = '200';
  tempoInput.value = '120';
  tempoInput.setAttribute('aria-label', 'Tempo');
  const tempoOut = document.createElement('output');
  tempoOut.className = 'sb-tempo-out';
  tempoOut.textContent = '120 BPM';
  tempoWrap.append(tempoInput, tempoOut);
  let tempoCb = null;
  tempoInput.addEventListener('input', () => {
    tempoOut.textContent = `${tempoInput.value} BPM`;
  });
  tempoInput.addEventListener('change', () => {
    tempoCb && tempoCb(Number(tempoInput.value));
  });

  const keyScaleBtn = btn('C Major', 'Key and scale', 'sb-btn', null);
  let keyScaleCb = null;
  keyScaleBtn.addEventListener('click', () => keyScaleCb && keyScaleCb());

  const surpriseBtn = btn('🎲', 'Surprise me — generate a random segment', 'sb-btn', null);
  let surpriseCb = null;
  surpriseBtn.addEventListener('click', () => surpriseCb && surpriseCb());

  const humanizeBtn = btn('🎚', 'Humanize — jitter note velocities for some life', 'sb-btn', null);
  let humanizeCb = null;
  humanizeBtn.addEventListener('click', () => humanizeCb && humanizeCb());

  const undoBtn = btn('↩', 'Undo', 'sb-btn', null);
  const redoBtn = btn('↪', 'Redo', 'sb-btn', null);
  undoBtn.disabled = true;
  redoBtn.disabled = true;
  let undoCb = null;
  let redoCb = null;
  undoBtn.addEventListener('click', () => undoCb && undoCb());
  redoBtn.addEventListener('click', () => redoCb && redoCb());

  const addTrackBtn = btn('+', 'Add track', 'sb-btn', null);
  let addTrackCb = null;
  addTrackBtn.addEventListener('click', () => addTrackCb && addTrackCb());

  const exportBtn = btn('💾', 'Export MIDI', 'sb-btn', null);
  const importBtn2 = btn('⤓', 'Import MIDI', 'sb-btn', null);
  let exportCb = null;
  let importCb = null;

  const renderBtn = btn('⬇ WAV', 'Render song to WAV file', 'sb-btn', null);
  const shareBtn = btn('🔗', 'Share — copy a link that contains this song', 'sb-btn', null);
  let renderCb = null;
  let shareCb = null;
  renderBtn.addEventListener('click', () => renderCb && renderCb());
  shareBtn.addEventListener('click', () => shareCb && shareCb());
  const fxBtn = btn('FX', 'Master FX — reverb send and compressor', 'sb-btn', null);
  let fxCb = null;
  fxBtn.addEventListener('click', () => fxCb && fxCb());

  exportBtn.addEventListener('click', () => exportCb && exportCb());
  importBtn2.addEventListener('click', () => importCb && importCb());

  const zoomOutBtn = btn('-', 'Zoom out', 'sb-btn', null);
  const zoomInBtn = btn('+', 'Zoom in', 'sb-btn', null);
  let zoomCb = null;
  zoomOutBtn.addEventListener('click', () => zoomCb && zoomCb(-1));
  zoomInBtn.addEventListener('click', () => zoomCb && zoomCb(1));

  const homeBtn = btn('🏠', 'Home', 'sb-btn', null);
  let homeCb = null;
  homeBtn.addEventListener('click', () => homeCb && homeCb());

  toolbar.append(
    playBtn, recordBtn, scopeBtn, tempoWrap, keyScaleBtn, surpriseBtn, humanizeBtn,
    repeatBtn, measuresBtn, swingBtn, undoBtn, redoBtn,
    addTrackBtn, exportBtn, renderBtn, fxBtn, importBtn2, shareBtn, zoomOutBtn, zoomInBtn, homeBtn,
  );

  function setKeyScaleLabel({ key, scale }) {
    const k = KEY_NAMES[((key % 12) + 12) % 12] ?? '?';
    keyScaleBtn.textContent = `${k} ${SCALE_LABELS[scale] ?? scale}`;
  }

  // ================= toasts =================

  function toast(msg, kind = 'info') {
    const t = document.createElement('div');
    t.className = `sb-toast sb-toast-${kind}`;
    t.textContent = msg;
    toastRoot.appendChild(t);
    while (toastRoot.children.length > 3) toastRoot.firstChild.remove();
    setTimeout(() => t.remove(), TOAST_MS);
  }

  // ================= loading screen =================

  loadingScreen.textContent = '';
  const loadCard = document.createElement('div');
  loadCard.className = 'sb-load-card';
  const loadTitle = document.createElement('p');
  loadTitle.className = 'sb-load-title';
  loadTitle.textContent = 'Loading SoundBlocks…';
  const loadBar = document.createElement('div');
  loadBar.className = 'sb-load-bar';
  const loadFill = document.createElement('div');
  loadFill.className = 'sb-load-fill';
  loadBar.appendChild(loadFill);
  const loadPhase = document.createElement('p');
  loadPhase.className = 'sb-load-phase';
  loadCard.append(loadTitle, loadBar, loadPhase);
  loadingScreen.appendChild(loadCard);

  const loading = {
    show() { loadingScreen.hidden = false; },
    setProgress(frac, phase) {
      const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
      loadFill.style.width = `${pct}%`;
      loadBar.setAttribute('aria-valuenow', String(pct));
      if (phase) loadPhase.textContent = phase;
    },
    hide() { loadingScreen.hidden = true; },
  };
  loadBar.setAttribute('role', 'progressbar');
  loadBar.setAttribute('aria-valuemin', '0');
  loadBar.setAttribute('aria-valuemax', '100');
  loadBar.setAttribute('aria-label', 'Loading progress');

  // ================= sparkles =================

  const sparkles = createSparkles(sparkleCanvas, reducedMotion);

  // ================= public API =================

  function destroy() {
    sparkles.stop();
    closeDemos();
    closeSlots();
    closeScopeMenu();
    toastRoot.textContent = '';
  }

  return {
    showTitle() {
      closeSlots();
      titleScreen.hidden = false;
    },
    hideTitle() {
      titleScreen.hidden = true;
    },
    titleButtons: {
      onNew(f) { cb.new = f; },
      onContinue(f) { cb.continue = f; },
      onDemos(f) { cb.demos = f; },
      onImport(f) { cb.import = f; },
      // cb(action, slot) with action 'save' | 'load' | 'delete', slot 1..3
      onSlot(f) { slotCb = f; },
    },
    demosPanel: { open: openDemos, close: closeDemos },
    toolbar: {
      setPlaying(on) {
        playing = !!on;
        playBtn.textContent = on ? '■' : '▶';
        playBtn.setAttribute('aria-label', on ? 'Stop' : 'Play');
        playBtn.title = on ? 'Stop' : 'Play';
        playBtn.classList.toggle('primary', on);
      },
      setTempo(n) {
        tempoInput.value = String(n);
        tempoOut.textContent = `${n} BPM`;
      },
      onTempo(f) { tempoCb = f; },
      setPlayScope(s) { setPlayScope(s); },
      onPlayScope(f) { scopeCb = f; },
      setSegment({ repeat, loop, measures, swing }) {
        repeatBtn.textContent = loop ? '↻∞' : `↻×${repeat}`;
        measuresBtn.textContent = `${measures} bars`;
        swingBtn.textContent = `⇢${Math.round((swing || 0) * 100)}%`;
      },
      onRepeat(f) { repeatCb = f; },
      onMeasures(f) { measuresCb = f; },
      setKeyScale: setKeyScaleLabel,
      onKeyScale(f) { keyScaleCb = f; },
      onSurprise(f) { surpriseCb = f; },
      onHumanize(f) { humanizeCb = f; },
      onSwing(f) { swingCb = f; },
      onFx(f) { fxCb = f; },
      onUndo(f) { undoCb = f; },
      onRedo(f) { redoCb = f; },
      setUndoRedo({ canUndo, canRedo }) {
        undoBtn.disabled = !canUndo;
        redoBtn.disabled = !canRedo;
      },
      onAddTrack(f) { addTrackCb = f; },
      onRender(f) { renderCb = f; },
      onShare(f) { shareCb = f; },
      onExport(f) { exportCb = f; },
      onImport(f) { importCb = f; },
      onZoom(f) { zoomCb = f; },
      setZoom(level) {
        const pct = Math.round(Math.max(0.5, Math.min(2, level)) * 100);
        zoomOutBtn.textContent = `- ${pct}%`;
        zoomInBtn.textContent = `+ ${pct}%`;
      },
      onTogglePlay(f) { togglePlayCb = f; },
      onHome(f) { homeCb = f; },
      onRecord(f) { recordCb = f; },
      setRecording(on) {
        recordBtn.classList.toggle('primary', !!on);
        recordBtn.setAttribute('aria-label', on ? 'Stop recording' : 'Record — play a section and play notes');
        recordBtn.title = on ? 'Stop recording' : 'Record — play a section and play notes';
      },
    },
    openRepeatModal,
    openSwingModal,
    openMeasuresModal,
    openFxModal,
    toast,
    loading,
    sparkles,
    destroy,
  };
}

// ================= sparkle backdrop =================

function createSparkles(canvas, reducedMotion) {
  if (!canvas) return { start() {}, stop() {} };
  const ctx = canvas.getContext('2d');
  let raf = 0;
  let running = false;
  let particles = [];

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seed() {
    const n = Math.min(MAX_PARTICLES, Math.round(window.innerWidth / 20));
    particles = Array.from({ length: n }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 0.6 + Math.random() * 1.8,
      vx: (Math.random() - 0.5) * 0.15,
      vy: -0.05 - Math.random() * 0.15,
      hue: Math.random() < 0.6 ? 195 : 315, // cyan or magenta
      phase: Math.random() * Math.PI * 2,
      tw: 0.5 + Math.random() * 1.5,
    }));
  }

  function draw(t) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(p.phase + t * 0.001 * p.tw));
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.hue}, 100%, 75%, ${a.toFixed(3)})`;
      ctx.fill();
    }
  }

  function frame(t) {
    if (!running) return;
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.y < -4) { p.y = window.innerHeight + 4; p.x = Math.random() * window.innerWidth; }
      if (p.x < -4) p.x = window.innerWidth + 4;
      else if (p.x > window.innerWidth + 4) p.x = -4;
    }
    draw(t);
    raf = requestAnimationFrame(frame);
  }

  function onVisibility() {
    if (document.hidden) stop();
    else start();
  }

  function start() {
    if (running || reducedMotion || disposed) return;
    running = true;
    raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', onVisibility);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVisibility);
  }

  let disposed = false;

  resize();
  seed();
  window.addEventListener('resize', () => { resize(); seed(); if (reducedMotion) draw(0); });

  // reduced motion: one static frame, no loop (index.html contract)
  if (reducedMotion) {
    draw(0);
    return {
      start() {},
      stop() { disposed = true; },
    };
  }

  return {
    start,
    stop() {
      stop();
    },
  };
}
