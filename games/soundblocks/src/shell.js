// SoundBlocks — app shell: title screen, one top bar, right drawer, song
// library menus, hint pill, styled tooltips, toasts, loading screen, sparkle
// backdrop. Binds the ids in index.html; main.js wires callbacks.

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

// ---------- inline SVG icon language (stroke, 24 viewBox, currentColor) ----------
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  share: '<circle cx="6" cy="12" r="3" fill="currentColor" stroke="none"/><circle cx="18" cy="6" r="3" fill="currentColor" stroke="none"/><circle cx="18" cy="18" r="3" fill="currentColor" stroke="none"/><line x1="8.7" y1="10.6" x2="15.3" y2="7.4"/><line x1="8.7" y1="13.4" x2="15.3" y2="16.6"/>',
  note: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/>',
  library: '<rect x="3" y="4" width="4" height="16" rx="1"/><rect x="9" y="4" width="4" height="16" rx="1"/><path d="m16 5 4 15"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
  load: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  wav: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9.5 9.5 0 0 1 0 13"/>',
};

function icon(name, size = 22) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
}

function btn(label, ariaLabel, cls = 'sb-btn', onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = label;
  b.setAttribute('aria-label', ariaLabel);
  b.dataset.tip = ariaLabel;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function iconBtn(iconName, ariaLabel, cls = 'sb-btn', onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.appendChild(icon(iconName));
  b.setAttribute('aria-label', ariaLabel);
  b.dataset.tip = ariaLabel;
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
  const floatRoot = el('popover-root');

  // ================= styled tooltips =================
  // One bubble; bindTip(el) reads el.dataset.tip. Mouse: 350 ms hover.
  // Touch: 400 ms hold without >8 px movement. Hides on leave/up/scroll/
  // outside pointerdown. Native title stays removed on bound buttons.
  let tipEl = null;
  let tipOwner = null;
  let tipTimer = 0;

  function hideTip() {
    clearTimeout(tipTimer);
    tipTimer = 0;
    if (tipEl) tipEl.hidden = true;
    tipOwner = null;
  }

  function showTip(b) {
    const text = b.dataset && b.dataset.tip;
    if (!text) return;
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'sb-tip';
      tipEl.setAttribute('role', 'tooltip');
      floatRoot.appendChild(tipEl);
    }
    tipEl.textContent = text;
    tipEl.hidden = false;
    const r = b.getBoundingClientRect();
    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2;
    x = Math.max(8, Math.min(window.innerWidth - tw - 8, x));
    let y = r.top - th - 8;
    if (y < 8) y = r.bottom + 8; // top bar: flip below
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${y}px`;
    tipOwner = b;
  }

  function bindTip(b) {
    if (!b.dataset.tip) b.dataset.tip = b.getAttribute('aria-label') || '';
    if (!b.dataset.tip) return;
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => showTip(b), 350);
    });
    b.addEventListener('pointerleave', hideTip);
    b.addEventListener('pointerdown', (e) => {
      clearTimeout(tipTimer);
      hideTip();
      if (e.pointerType === 'mouse' || e.button > 0) return;
      const sx = e.clientX;
      const sy = e.clientY;
      const move = (ev) => {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) cleanup();
      };
      const cleanup = () => {
        clearTimeout(tipTimer);
        b.removeEventListener('pointermove', move);
      };
      b.addEventListener('pointermove', move);
      tipTimer = setTimeout(() => { cleanup(); showTip(b); }, 400);
    });
    b.addEventListener('pointerup', hideTip);
    b.addEventListener('pointercancel', hideTip);
    b.addEventListener('blur', hideTip);
  }

  document.addEventListener('pointerdown', (e) => {
    if (tipOwner && !tipOwner.contains(e.target)) hideTip();
  }, true);
  document.addEventListener('scroll', hideTip, true);

  function tipify(b) {
    bindTip(b);
    return b;
  }

  // ================= title screen =================

  titleScreen.textContent = '';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'sb-title';

  const wordmark = document.createElement('h1');
  wordmark.className = 'sb-wordmark';
  wordmark.textContent = 'SoundBlocks';
  titleWrap.appendChild(wordmark);

  const tagline = document.createElement('p');
  tagline.className = 'sb-tagline';
  tagline.textContent = 'Stack note blocks to build your beat.';
  titleWrap.appendChild(tagline);

  const menu = document.createElement('div');
  menu.className = 'sb-title-menu';

  const cb = { new: null, continue: null, demos: null, import: null };
  const newBtn = btn('🆕 New', 'New song', 'sb-btn primary', () => cb.new && cb.new());
  const contBtn = btn('▶️ Continue', 'Continue last song', 'sb-btn', () => cb.continue && cb.continue());
  const demosBtn = btn('🎧 Demos', 'Demo songs', 'sb-btn', () => {
    closeDemos();
    cb.demos && cb.demos();
  });
  const importBtn = btn('⤓ Import MIDI', 'Import MIDI file', 'sb-btn', () => cb.import && cb.import());

  // song chip: same control family as the bar's ♪ button — opens the ONE
  // song dropdown (new / library rows / manage) via openSongMenu.
  const songChip = document.createElement('button');
  songChip.type = 'button';
  songChip.className = 'sb-btn sb-songchip';
  songChip.appendChild(icon('note', 20));
  const chipLabel = document.createElement('span');
  chipLabel.className = 'sb-songchip-label';
  chipLabel.textContent = 'My songs';
  songChip.appendChild(chipLabel);
  songChip.addEventListener('click', () => openCtx(songChip, buildSongMenu));
  tipify(songChip);

  menu.append(newBtn, contBtn, songChip, demosBtn, importBtn);
  titleWrap.appendChild(menu);

  const credit = document.createElement('p');
  credit.className = 'sb-credit';
  credit.textContent = 'Made by Baba ♥';
  titleWrap.appendChild(credit);

  titleScreen.appendChild(titleWrap);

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
      playB.removeAttribute('data-tip');
      toggles.push({ demo, b: playB });
      row.appendChild(playB);
      const remixB = btn('Remix', `Remix ${demo.title}`, 'sb-btn', () => onRemix(demo.id));
      remixB.removeAttribute('data-tip');
      row.appendChild(remixB);
      demosPanelEl.appendChild(row);
    }
    const closeB = btn('✕ Close', 'Close demos', 'sb-btn ghost', () => closeDemos());
    closeB.removeAttribute('data-tip');
    demosPanelEl.appendChild(closeB);
    refreshToggles();
    demosPanelEl.hidden = false;
  }

  function closeDemos() {
    demosPanelEl.hidden = true;
  }

  // ================= context menus (scope / files / songs) =================
  // One anchored popover used by the play caret, the ⋮ files button and the
  // ♪ song chip (bar AND title screen share buildSongMenu).
  let ctxEl = null;
  let ctxAnchor = null;

  function closeCtx() {
    if (!ctxEl) return;
    ctxEl.remove();
    ctxEl = null;
    ctxAnchor = null;
    document.removeEventListener('pointerdown', onCtxOutside, true);
    document.removeEventListener('keydown', onCtxEsc);
  }
  function onCtxOutside(e) {
    if (!ctxEl) return;
    if (ctxEl.contains(e.target)) return;
    if (ctxAnchor && ctxAnchor.contains(e.target)) return; // anchor click toggles
    closeCtx();
  }
  function onCtxEsc(e) { if (e.key === 'Escape') closeCtx(); }

  function openCtx(anchor, build) {
    if (ctxEl && ctxAnchor === anchor) return closeCtx();
    closeCtx();
    ctxEl = document.createElement('div');
    ctxEl.className = 'sb-ctx-menu';
    ctxEl.setAttribute('role', 'menu');
    build(ctxEl);
    document.body.appendChild(ctxEl);
    ctxAnchor = anchor;
    const r = anchor.getBoundingClientRect();
    const w = ctxEl.offsetWidth || 220;
    ctxEl.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
    ctxEl.style.top = `${r.bottom + 6}px`;
    document.addEventListener('pointerdown', onCtxOutside, true);
    document.addEventListener('keydown', onCtxEsc);
  }

  function ctxItem(host, { icon: ic = null, label, sub = null, onClick }) {
    const it = document.createElement('button');
    it.type = 'button';
    it.className = 'sb-ctx-item';
    if (ic) it.appendChild(icon(ic, 18));
    const l = document.createElement('span');
    l.className = 'sb-ctx-label';
    l.textContent = label;
    it.appendChild(l);
    if (sub) {
      const s = document.createElement('span');
      s.className = 'sb-ctx-sub';
      s.textContent = sub;
      it.appendChild(s);
    }
    it.dataset.tip = label;
    tipify(it);
    it.addEventListener('click', onClick);
    host.appendChild(it);
    return it;
  }

  // ================= song library (chip menu + manage modal) =================
  let songEntries = []; // [{id, name, savedAt}] — main.js feeds via setSongs
  let newSongCb = null;
  let saveSongCb = null;
  let selectSongCb = null;
  let renameSongCb = null;
  let deleteSongCb = null;
  let addTrackCb = null; // set via onAddTrack(); declared before the API return (TDZ)

  const fmtDate = (ms) => {
    try {
      return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };

  function buildSongMenu(host) {
    ctxItem(host, { icon: 'plus', label: 'New song', onClick: () => { closeCtx(); newSongCb && newSongCb(); } });
    ctxItem(host, { icon: 'save', label: 'Save current song', onClick: () => { closeCtx(); saveSongCb && saveSongCb(); } });
    if (!songEntries.length) {
      const p = document.createElement('div');
      p.className = 'sb-ctx-empty';
      p.textContent = 'No saved songs yet';
      host.appendChild(p);
    }
    for (const e of songEntries) {
      ctxItem(host, {
        label: e.name,
        sub: fmtDate(e.savedAt),
        onClick: () => { closeCtx(); selectSongCb && selectSongCb(e.id); },
      });
    }
    ctxItem(host, { icon: 'gear', label: 'Manage songs…', onClick: () => { closeCtx(); openManage(); } });
  }

  // manage modal: rename inputs + two-step delete; ONE component shared by
  // the bar's ♪ menu and the title-screen chip.
  let manageListEl = null;
  let manageClose = null;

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

  function renderManageRows() {
    if (!manageListEl) return;
    manageListEl.textContent = '';
    if (!songEntries.length) {
      const p = document.createElement('div');
      p.className = 'sb-ctx-empty';
      p.textContent = 'No saved songs yet — press “Save current song” first.';
      manageListEl.appendChild(p);
      return;
    }
    for (const e of songEntries) {
      const row = document.createElement('div');
      row.className = 'sb-manage-row';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'sb-pal-name';
      input.value = e.name;
      input.setAttribute('aria-label', `Name of ${e.name}`);
      input.addEventListener('change', () => {
        const name = input.value.trim();
        if (name && name !== e.name) renameSongCb && renameSongCb(e.id, name);
        else input.value = e.name;
      });
      const date = document.createElement('span');
      date.className = 'sb-manage-date';
      date.textContent = fmtDate(e.savedAt);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'sb-btn sb-manage-del';
      del.appendChild(icon('trash', 18));
      del.setAttribute('aria-label', `Delete ${e.name}`);
      let armed = false;
      let armTimer = 0;
      const reset = () => {
        armed = false;
        clearTimeout(armTimer);
        del.classList.remove('armed');
        del.textContent = '';
        del.appendChild(icon('trash', 18));
      };
      del.addEventListener('click', () => {
        if (!armed) {
          armed = true;
          del.classList.add('armed');
          del.textContent = 'Sure?';
          armTimer = setTimeout(reset, 3000);
          return;
        }
        clearTimeout(armTimer);
        deleteSongCb && deleteSongCb(e.id);
      });
      row.append(input, date, del);
      manageListEl.appendChild(row);
    }
  }

  function openManage() {
    if (manageClose) manageClose();
    const { card, close } = smallModal('My songs');
    manageClose = close;
    manageListEl = document.createElement('div');
    manageListEl.className = 'sb-manage-list';
    card.appendChild(manageListEl);
    renderManageRows();
    const newB = document.createElement('button');
    newB.type = 'button';
    newB.className = 'sb-btn primary';
    newB.appendChild(icon('plus', 18));
    newB.appendChild(document.createTextNode(' New song'));
    newB.dataset.tip = 'Start a new song';
    tipify(newB);
    newB.addEventListener('click', () => { close(); newSongCb && newSongCb(); });
    card.appendChild(newB);
  }

  function closeManage() {
    if (manageClose) {
      manageClose();
      manageClose = null;
      manageListEl = null;
    }
  }

  // ================= toolbar =================

  toolbar.textContent = '';

  const sep = () => {
    const s = document.createElement('span');
    s.className = 'sb-sep';
    return s;
  };

  // split play button: ▶ fused with a 20px caret that opens the scope menu
  const playBtn = btn('▶', 'Play', 'sb-btn sb-play', null);
  let playing = false;
  let togglePlayCb = null;
  playBtn.addEventListener('click', () => {
    togglePlayCb && togglePlayCb(!playing);
  });

  // play-scope caret: 'section' (default — the ACTIVE segment) | 'song'.
  // Two-item menu; picking one updates main's state and the check mark.
  let playScope = 'section';
  let scopeCb = null;
  const caretBtn = btn('▾', 'Play scope — this section or whole song', 'sb-btn sb-play-caret', () => {
    openCtx(caretBtn, (host) => {
      for (const [scope, label] of [['section', 'This section'], ['song', 'Whole song']]) {
        ctxItem(host, {
          label: `${playScope === scope ? '✓ ' : ''}${label}`,
          onClick: () => {
            playScope = scope;
            scopeCb && scopeCb(scope);
            closeCtx();
          },
        });
      }
    });
  });
  const playWrap = document.createElement('div');
  playWrap.className = 'sb-playwrap';
  playWrap.append(playBtn, caretBtn);
  tipify(playBtn);
  tipify(caretBtn);

  // record arm: glyph-only ●; the words live in the tooltip + aria-label.
  const recordBtn = btn('●', 'Record — play a section and play notes', 'sb-btn sb-rec', null);
  let recordCb = null;
  recordBtn.addEventListener('click', () => recordCb && recordCb());
  tipify(recordBtn);

  const undoBtn = btn('↩', 'Undo', 'sb-btn', null);
  const redoBtn = btn('↪', 'Redo', 'sb-btn', null);
  undoBtn.disabled = true;
  redoBtn.disabled = true;
  let undoCb = null;
  let redoCb = null;
  undoBtn.addEventListener('click', () => undoCb && undoCb());
  redoBtn.addEventListener('click', () => redoCb && redoCb());
  tipify(undoBtn);
  tipify(redoBtn);

  const homeBtn = iconBtn('home', 'Home', 'sb-btn', null);
  let homeCb = null;
  homeBtn.addEventListener('click', () => homeCb && homeCb());
  tipify(homeBtn);

  // share: conventional two-node icon, click = copy link immediately
  const shareBtn = iconBtn('share', 'Share — copy a link that contains this song', 'sb-btn', null);
  let shareCb = null;
  shareBtn.addEventListener('click', () => shareCb && shareCb());
  tipify(shareBtn);

  // ♪ "My songs": the ONE song dropdown (new / save / library rows / manage)
  const songMenuBtn = iconBtn('library', 'My songs', 'sb-btn', null);
  songMenuBtn.addEventListener('click', () => openCtx(songMenuBtn, buildSongMenu));
  tipify(songMenuBtn);

  // ⋮ files menu: save / load / render, wired to the existing handlers
  const filesBtn = btn('⋮', 'Files — save, load, render', 'sb-btn sb-files', null);
  let exportCb = null;
  let importCb = null;
  let renderCb = null;
  filesBtn.addEventListener('click', () => openCtx(filesBtn, (host) => {
    ctxItem(host, { icon: 'save', label: 'Save file', onClick: () => { closeCtx(); exportCb && exportCb(); } });
    ctxItem(host, { icon: 'load', label: 'Load file', onClick: () => { closeCtx(); importCb && importCb(); } });
    ctxItem(host, { icon: 'wav', label: 'Download WAV', onClick: () => { closeCtx(); renderCb && renderCb(); } });
  }));
  tipify(filesBtn);

  // ---------- right drawer (Feel / Song) ----------
  // Non-modal side sheet: reparented existing controls (tempo, key/scale,
  // surprise, humanize) + new swing/reverb/compressor/repeat/measures rows.
  const drawer = document.createElement('div');
  drawer.className = 'sb-drawer';
  drawer.setAttribute('aria-label', 'Section and feel settings');

  const drawerClose = btn('✕', 'Close panel', 'sb-btn sb-drawer-close', closeDrawer);
  tipify(drawerClose);
  drawer.appendChild(drawerClose);

  const drawerSection = (title) => {
    const sec = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = title;
    sec.appendChild(h);
    drawer.appendChild(sec);
    return sec;
  };
  const drawerRow = (sec, labelText, tip) => {
    const row = document.createElement('div');
    row.className = 'sb-drawer-row';
    const lab = document.createElement('span');
    lab.className = 'sb-drawer-label';
    lab.textContent = labelText;
    if (tip) {
      lab.dataset.tip = tip;
      tipify(lab);
    }
    const ctl = document.createElement('div');
    ctl.className = 'sb-drawer-ctl';
    row.append(lab, ctl);
    sec.appendChild(row);
    return ctl;
  };

  const feelSec = drawerSection('Feel');
  const songSec = drawerSection('Section');

  // tempo (existing node, reparented)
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
  drawerRow(feelSec, 'Tempo').appendChild(tempoWrap);

  // key + scale (existing button, reparented)
  const keyScaleBtn = btn('C Major', 'Key and scale', 'sb-btn', null);
  let keyScaleCb = null;
  keyScaleBtn.addEventListener('click', () => keyScaleCb && keyScaleCb());
  drawerRow(feelSec, 'Key & scale').appendChild(keyScaleBtn);

  // swing slider 0–70 % (new row; fires swingCb with 0..1)
  let swingCb = null;
  const swingCtl = drawerRow(feelSec, 'Swing', 'bounces the off-beats so it feels less robotic');
  const swingInput = document.createElement('input');
  swingInput.type = 'range';
  swingInput.min = '0';
  swingInput.max = '70';
  swingInput.value = '0';
  swingInput.setAttribute('aria-label', 'Swing amount (0 to 70 percent)');
  const swingOut = document.createElement('output');
  swingOut.className = 'sb-tempo-out';
  swingOut.textContent = '0%';
  swingInput.addEventListener('input', () => {
    swingOut.textContent = `${swingInput.value}%`;
  });
  swingInput.addEventListener('change', () => swingCb && swingCb(Number(swingInput.value) / 100));
  swingCtl.append(swingInput, swingOut);

  // surprise + humanize (existing action buttons, reparented, de-emoji'd)
  const surpriseBtn = btn('Surprise', 'Surprise me — generate a random segment', 'sb-btn', null);
  let surpriseCb = null;
  surpriseBtn.addEventListener('click', () => surpriseCb && surpriseCb());
  const humanizeBtn = btn('Humanize', 'Humanize — jitter note velocities for some life', 'sb-btn', null);
  let humanizeCb = null;
  humanizeBtn.addEventListener('click', () => humanizeCb && humanizeCb());
  const actionRow = drawerRow(feelSec, 'Actions');
  actionRow.append(surpriseBtn, humanizeBtn);

  // reverb send 0–100 % + compressor (session-only engine FX; fxCb patch)
  let fxCb = null;
  const reverbCtl = drawerRow(feelSec, 'Reverb', 'room echo — higher = bigger room');
  const reverbInput = document.createElement('input');
  reverbInput.type = 'range';
  reverbInput.min = '0';
  reverbInput.max = '100';
  reverbInput.value = '0';
  reverbInput.setAttribute('aria-label', 'Reverb send (0 to 100 percent)');
  const reverbOut = document.createElement('output');
  reverbOut.className = 'sb-tempo-out';
  reverbOut.textContent = '0%';
  reverbInput.addEventListener('input', () => {
    reverbOut.textContent = `${reverbInput.value}%`;
  });
  reverbInput.addEventListener('change', () => fxCb && fxCb({ reverb: Number(reverbInput.value) / 100 }));
  reverbCtl.append(reverbInput, reverbOut);

  const compCtl = drawerRow(feelSec, 'Compressor', 'evens out loud and soft notes');
  const compBox = document.createElement('input');
  compBox.type = 'checkbox';
  compBox.checked = true;
  compBox.setAttribute('aria-label', 'Compressor — evens out loud and soft notes');
  compBox.addEventListener('change', () => fxCb && fxCb({ comp: compBox.checked }));
  const compLab = document.createElement('label');
  compLab.className = 'sb-drawer-check';
  compLab.append(compBox, document.createTextNode(' Even out loud and soft notes'));
  compCtl.appendChild(compLab);

  // repeat stepper [− count +] + loop checkbox (fires repeatCb(value, loop))
  let repeatCb = null;
  let measuresCb = null;
  const repeatState = { repeat: 1, loop: false };
  const repeatCtl = drawerRow(songSec, 'Repeat');
  const repeatCount = document.createElement('span');
  repeatCount.className = 'sb-count';
  repeatCount.textContent = '1';
  const loopBox = document.createElement('input');
  loopBox.type = 'checkbox';
  loopBox.checked = false;
  loopBox.setAttribute('aria-label', 'Loop the section infinitely');
  loopBox.addEventListener('change', () => {
    repeatState.loop = loopBox.checked;
    syncRepeatDisplay();
    repeatCb && repeatCb(repeatState.repeat, repeatState.loop);
  });
  const loopLab = document.createElement('label');
  loopLab.className = 'sb-drawer-check';
  loopLab.append(loopBox, document.createTextNode(' Loop'));
  function syncRepeatDisplay() {
    repeatCount.textContent = repeatState.loop ? '∞' : String(repeatState.repeat);
  }
  const stepBtn = (glyph, tip, fn) => {
    const b = btn(glyph, tip, 'sb-btn sb-step', fn);
    return b;
  };
  repeatCtl.append(
    stepBtn('−', 'Fewer repeats', () => {
      repeatState.repeat = Math.max(1, repeatState.repeat - 1);
      syncRepeatDisplay();
      repeatCb && repeatCb(repeatState.repeat, repeatState.loop);
    }),
    repeatCount,
    stepBtn('+', 'More repeats', () => {
      repeatState.repeat = Math.min(8, repeatState.repeat + 1);
      syncRepeatDisplay();
      repeatCb && repeatCb(repeatState.repeat, repeatState.loop);
    }),
    loopLab,
  );

  // bars stepper [− count +] (fires measuresCb(value), 1..64)
  const measuresState = { measures: 2 };
  const measuresCtl = drawerRow(songSec, 'Bars');
  const measuresCount = document.createElement('span');
  measuresCount.className = 'sb-count';
  measuresCount.textContent = '2';
  function setMeasures(v) {
    measuresState.measures = Math.min(64, Math.max(1, v));
    measuresCount.textContent = String(measuresState.measures);
    measuresCb && measuresCb(measuresState.measures);
  }
  measuresCtl.append(
    stepBtn('−', 'Fewer bars', () => setMeasures(measuresState.measures - 1)),
    measuresCount,
    stepBtn('+', 'More bars', () => setMeasures(measuresState.measures + 1)),
  );

  document.body.appendChild(drawer);

  function openDrawer() {
    drawer.classList.add('open');
  }
  function closeDrawer() {
    drawer.classList.remove('open');
  }
  function toggleDrawer() {
    if (drawer.classList.contains('open')) closeDrawer();
    else openDrawer();
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.classList.contains('open')) closeDrawer();
  });

  const feelBtn = iconBtn('music', 'Section & feel — tempo, key, swing, repeat, bars, FX', 'sb-btn', toggleDrawer);
  tipify(feelBtn);
  const addTrackBtn = btn('+', 'Add track', 'sb-btn sb-btn-add', () => addTrackCb && addTrackCb());
  tipify(addTrackBtn);

  const zoomOutBtn = btn('−', 'Zoom out', 'sb-btn', null);
  const zoomInBtn = btn('+', 'Zoom in', 'sb-btn', null);
  let zoomCb = null;
  zoomOutBtn.addEventListener('click', () => zoomCb && zoomCb(-1));
  zoomInBtn.addEventListener('click', () => zoomCb && zoomCb(1));
  tipify(zoomOutBtn);
  tipify(zoomInBtn);

  const zoomReadout = document.createElement('span');
  zoomReadout.className = 'sb-zoom';
  zoomReadout.textContent = '100%';


  toolbar.append(
    playWrap, recordBtn, undoBtn, redoBtn, sep(),
    addTrackBtn, feelBtn, sep(), homeBtn, shareBtn, songMenuBtn, filesBtn, sep(),
    zoomOutBtn, zoomReadout, zoomInBtn,
  );

  function setKeyScaleLabel({ key, scale }) {
    const k = KEY_NAMES[((key % 12) + 12) % 12] ?? '?';
    keyScaleBtn.textContent = `${k} ${SCALE_LABELS[scale] ?? scale}`;
  }

  // ================= hint pill =================
  const hintPill = document.createElement('div');
  hintPill.className = 'sb-hint';
  hintPill.hidden = true;
  floatRoot.appendChild(hintPill);

  function setHint(text) {
    hintPill.textContent = text || '';
    hintPill.hidden = !text;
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
    closeCtx();
    closeManage();
    closeDrawer();
    hideTip();
    toastRoot.textContent = '';
  }

  return {
    showTitle() {
      closeDemos();
      titleScreen.hidden = false;
    },
    hideTitle() {
      titleScreen.hidden = true;
    },
    setHint,
    titleButtons: {
      onNew(f) { cb.new = f; },
      onContinue(f) { cb.continue = f; },
      onDemos(f) { cb.demos = f; },
      onImport(f) { cb.import = f; },
    },
    demosPanel: { open: openDemos, close: closeDemos },
    toolbar: {
      setPlaying(on) {
        playing = !!on;
        playBtn.textContent = on ? '■' : '▶';
        const label = on ? 'Stop' : 'Play';
        playBtn.setAttribute('aria-label', label);
        playBtn.dataset.tip = label;
        playBtn.classList.toggle('primary', on);
      },
      setTempo(n) {
        tempoInput.value = String(n);
        tempoOut.textContent = `${n} BPM`;
      },
      onTempo(f) { tempoCb = f; },
      setPlayScope(s) { playScope = s === 'song' ? 'song' : 'section'; },
      onPlayScope(f) { scopeCb = f; },
      // drawer repeat/bars/swing rows mirror the ACTIVE segment
      setSegment({ repeat, loop, measures, swing }) {
        repeatState.repeat = Math.min(8, Math.max(1, Math.round(repeat) || 1));
        repeatState.loop = !!loop;
        loopBox.checked = repeatState.loop;
        syncRepeatDisplay();
        measuresState.measures = Math.min(64, Math.max(1, Math.round(measures) || 1));
        measuresCount.textContent = String(measuresState.measures);
        const pct = Math.round(Math.min(0.7, Math.max(0, swing || 0)) * 100);
        swingInput.value = String(pct);
        swingOut.textContent = `${pct}%`;
      },
      onRepeat(f) { repeatCb = f; },
      onMeasures(f) { measuresCb = f; },
      onSwing(f) { swingCb = f; },
      onFx(f) { fxCb = f; },
      setKeyScale: setKeyScaleLabel,
      onKeyScale(f) { keyScaleCb = f; },
      onSurprise(f) { surpriseCb = f; },
      onHumanize(f) { humanizeCb = f; },
      onUndo(f) { undoCb = f; },
      onRedo(f) { redoCb = f; },
      setUndoRedo({ canUndo, canRedo, undoLabel, redoLabel }) {
        undoBtn.disabled = !canUndo;
        redoBtn.disabled = !canRedo;
        if (undoLabel) {
          undoBtn.setAttribute('aria-label', undoLabel);
          undoBtn.dataset.tip = undoLabel;
        }
        if (redoLabel) {
          redoBtn.setAttribute('aria-label', redoLabel);
          redoBtn.dataset.tip = redoLabel;
        }
      },
      onAddTrack(f) { addTrackCb = f; },
      onRender(f) { renderCb = f; },
      onShare(f) { shareCb = f; },
      onExport(f) { exportCb = f; },
      onImport(f) { importCb = f; },
      onZoom(f) { zoomCb = f; },
      setZoom(level) {
        const pct = Math.round(Math.max(0.5, Math.min(2, level)) * 100);
        zoomReadout.textContent = `${pct}%`;
      },
      onTogglePlay(f) { togglePlayCb = f; },
      onHome(f) { homeCb = f; },
      onRecord(f) { recordCb = f; },
      setRecording(on) {
        recordBtn.classList.toggle('primary', !!on);
        const label = on
          ? 'Stop recording'
          : 'Record — play a section and play notes';
        recordBtn.setAttribute('aria-label', label);
        recordBtn.dataset.tip = label;
      },
      // song library: chip label + dropdown rows + manage-modal callbacks
      setSongs(entries) {
        songEntries = Array.isArray(entries) ? entries : [];
        renderManageRows(); // no-op when the modal is closed
      },
      setSongTitle(title) {
        chipLabel.textContent = title || 'My songs';
      },
      onNewSong(f) { newSongCb = f; },
      onSaveSong(f) { saveSongCb = f; },
      onSelectSong(f) { selectSongCb = f; },
      onRenameSong(f) { renameSongCb = f; },
      onDeleteSong(f) { deleteSongCb = f; },
    },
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
      if (p.x > window.innerWidth + 4) p.x = 0;
      else if (p.x < -4) p.x = window.innerWidth + 4;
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