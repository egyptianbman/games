// SoundBlocks — step-grid view. Renders ONLY the active segment's tracks.
// Emits intents:
//   cell-tap | cell-remove | cell-open | cell-pitch-preview | cell-pitch
//   play-from | rec-range | track-header | track-mute | track-solo | rec-target
// Pure helpers (noteName, scalePitches, dragPitchFrom, rowPitchOrigin) and the
// gesture engine are exported for headless tests; DOM wiring is a thin layer.

import { GM_PROGRAMS, DRUM_PIECES } from './gm-data.js';
import { rampLevelAt } from './model.js';

export const STEPS_PER_MEASURE = 8;
export const ZOOM_SIZES = [20, 32, 48]; // 0 small · 1 medium (big) · 2 big
const DRAG_PX = 8; // movement past this starts a stroke
const GRACE_MS = 300; // second tap within this window opens the popover
const LONG_PRESS_MS = 450; // hold still this long on ANY cell → popover
const HEAD_W = 176; // sticky row-header width (kept in sync with grid.css)
const PAD = 12;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isMelodic = (track) => track.sound.kind !== 'drum';

// ---------- pure helpers ----------

export function noteName(pitch) {
  return `${NOTE_NAMES[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12) - 1}`;
}

export function scalePitches(key, scaleName) {
  const steps = {
    major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
    pentatonic: [0, 2, 4, 7, 9], blues: [0, 3, 5, 6, 7, 10],
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  }[scaleName] || [0, 2, 4, 5, 7, 9, 11];
  const out = [];
  for (let p = 0; p <= 127; p += 1) {
    if (steps.includes(((p - key) % 12 + 12) % 12)) out.push(p);
  }
  return out;
}

export function nearestScalePitch(pitches, target) {
  let best = pitches[0];
  for (const p of pitches) {
    if (Math.abs(p - target) < Math.abs(best - target)) best = p;
  }
  return best;
}

// Pitch after dragging `dy` px vertically (up = pitch up) from `startPitch`.
// One scale step per `cellSize` px. Returns startPitch when no step crossed.
export function dragPitchFrom(startPitch, dy, { cellSize, scalePitches: sp }) {
  if (!sp.length || cellSize <= 0) return startPitch;
  let i = sp.indexOf(startPitch);
  if (i === -1) {
    i = sp.reduce((best, p, idx) =>
      (Math.abs(p - startPitch) < Math.abs(sp[best] - startPitch) ? idx : best), 0);
  }
  const steps = Math.floor(-dy / cellSize);
  return sp[clamp(i + steps, 0, sp.length - 1)];
}

// Pitch origin for a stroke starting at `index`: the NEAREST lit cell's pitch
// (walking outward from the origin — ties favor the nearer/left side), else
// `def`. Replaces the old model pitchCursor (v2 keeps no cursor).
export function rowPitchOrigin(clip, index, def) {
  for (let d = 0; d < clip.length; d += 1) {
    for (const j of d === 0 ? [index] : [index - d, index + d]) {
      if (j >= 0 && j < clip.length && clip[j]) return clip[j].pitch;
    }
  }
  return def;
}

// ---------- gesture engine (pure; timers injected for tests) ----------
// Pointer-level tap/drag/hold conflict resolution — AXIS-DETECTED stroke:
//  - tap empty cell  → cell-tap immediately (on pointerup); opens a short
//                      double-tap window during which a tap on the just-added
//                      (now lit) cell → cell-open instead of remove
//  - tap lit cell    → 300 ms grace → cell-remove; a second tap within the
//                      grace window → cell-open (canceling the remove)
//  - long-press ≥ LONG_PRESS_MS without movement on ANY cell → cell-open
//  - contextmenu (right-click) on any cell → cell-open
//  - click a measure-number header → play-from { segId, step }
//  - drag: the FIRST movement past DRAG_PX picks the axis and locks it:
//      · VERTICAL wins (|dy| > |dx|, melodic only) → PITCH stroke: re-pitch
//        (live label+shade via onPitchStep + cell-pitch-preview) whether the
//        block is lit (cell-pitch per step) or empty (cell-tap at the final
//        pitch on release). Shift never forces this.
//      · HORIZONTAL wins (or Shift, or a drum track) → PAINT: add from empty
//        (cell-tap per entered cell, foreign lit cells skipped), erase from
//        lit (cell-remove per entered cell).
//  - ramp-consumed cells (hit.consumed) are never ADD targets; erasing an
//    existing consumed cell stays allowed.
//  - a paint stroke cancels when the pointer leaves the grid: erase → any
//    exit; add → horizontal exit only (Y is free during a paint stroke).

export function createGestureEngine(opts) {
  const {
    cellSize = () => 32, scalePitches: sp = () => [],
    emit, setTimer, clearTimer, paintAt = () => null,
    onPitchStep = null,
  } = opts;
  let press = null;
  let grace = null; // { trackId, index, segId, timer } pending cell-remove
  let dbl = null; // { trackId, index, timer } cell just added; next tap → open
  function cancelGrace() {
    if (grace) { clearTimer(grace.timer); grace = null; }
  }
  function cancelDbl() {
    if (dbl) { clearTimer(dbl.timer); dbl = null; }
  }
  function clearLong(p = press) {
    if (p && p.longTimer != null) { clearTimer(p.longTimer); p.longTimer = null; }
  }

  return {
    pointerDown(e, { trackId, segId, index, cell, melodic, consumed, pitch }) {
      if (e.button != null && e.button !== 0) return; // right/middle → contextmenu
      press = {
        trackId, segId, index, cell, melodic,
        consumed: !!consumed, // origin consumed by a ramp → no re-pitch there
        x: e.clientX, y: e.clientY,
        moved: false, cancelled: false,
        shift: !!e.shiftKey,
        mode: null, // 'pitch' | 'add' | 'erase' — locked on first crossing
        painted: new Set(), // indices already emitted during this stroke
        startPitch: pitch != null ? pitch : 60,
        strokePitch: null,
        longFired: false, longTimer: null,
      };
      press.longTimer = setTimer(() => {
        if (!press) return;
        press.longFired = true;
        cancelGrace(); // holding beats a pending remove
        emit({ type: 'cell-open', trackId: press.trackId, segId: press.segId,
          index: press.index, x: press.x, y: press.y });
      }, LONG_PRESS_MS);
      const t = e.target;
      if (t && t.setPointerCapture && e.pointerId != null) {
        try { t.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
      }
    },
    pointerMove(e) {
      if (!press || press.cancelled) return;
      const dx = e.clientX - press.x;
      const dy = e.clientY - press.y;
      if (!press.mode && Math.abs(dx) < DRAG_PX && Math.abs(dy) < DRAG_PX) return;
      press.moved = true;
      clearLong(); // movement cancels the long-press hold
      if (!press.mode) {
        cancelGrace(); // a drag cancels any pending tap grace
        // axis lock: vertical wins → re-pitch (melodic only); otherwise paint
        if (press.shift) press.mode = 'erase';
        else if (press.melodic && Math.abs(dy) > Math.abs(dx)) press.mode = 'pitch';
        else press.mode = press.cell ? 'erase' : 'add';
      }
      if (press.mode === 'pitch') {
        // re-pitch stroke: lit origin commits cell-pitch per step; empty
        // origin only previews (committed as cell-tap on release)
        const next = dragPitchFrom(press.startPitch, dy, {
          cellSize: cellSize(), scalePitches: sp(),
        });
        if (next !== press.strokePitch) {
          const from = press.strokePitch;
          press.strokePitch = next;
          emit({ type: 'cell-pitch-preview', trackId: press.trackId, segId: press.segId,
            index: press.index, pitch: next });
          if (onPitchStep) onPitchStep(press.trackId, next, [press.index]);
          if (press.cell && !press.consumed) {
            emit({ type: 'cell-pitch', trackId: press.trackId, segId: press.segId,
              index: press.index, fromPitch: from ?? press.startPitch, toPitch: next });
          }
        }
        return;
      }
      const hit = paintAt(e.clientX, e.clientY, press.trackId, press.mode);
      if (!hit) { press.cancelled = true; return; } // left the grid → cancel stroke
      // entered cells: add strokes never touch pre-existing notes (foreign)
      // or ramp-consumed cells; erase strokes take everything they enter
      const entered = press.mode === 'add' && (hit.lit || hit.consumed) ? [] : [hit.index];
      for (const idx of [press.index, ...entered]) {
        if (!press.painted.has(idx)) {
          press.painted.add(idx);
          const it = { type: press.mode === 'add' ? 'cell-tap' : 'cell-remove',
            trackId: press.trackId, segId: press.segId, index: idx,
            x: e.clientX, y: e.clientY };
          emit(it);
        }
      }
    },
    pointerUp(e) {
      if (!press) return;
      const p = press;
      press = null;
      clearLong(p);
      if (p.mode === 'pitch') {
        // empty origin + a real pitch move → place the note at the final pitch
        if (!p.cell && p.strokePitch != null && p.strokePitch !== p.startPitch) {
          emit({ type: 'cell-tap', trackId: p.trackId, segId: p.segId, index: p.index,
            x: e.clientX, y: e.clientY, pitch: p.strokePitch });
        }
        return;
      }
      if (p.mode) return; // paint stroke already emitted everything live
      if (p.moved || p.longFired) return; // jitter or hold already opened
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (Math.abs(dx) >= DRAG_PX || Math.abs(dy) >= DRAG_PX) return;
      if (!p.cell) {
        const tap = { type: 'cell-tap', trackId: p.trackId, segId: p.segId, index: p.index, x: e.clientX, y: e.clientY };
        if (p.melodic) tap.pitch = p.startPitch;
        emit(tap);
        // double-tap window: cell-tap ADDS the cell; a quick second tap on it
        // should OPEN the popover, not arm the remove grace
        cancelDbl();
        dbl = {
          trackId: p.trackId, index: p.index,
          timer: setTimer(() => { dbl = null; }, GRACE_MS),
        };
        return;
      }
      // lit cell tap
      if (dbl && dbl.trackId === p.trackId && dbl.index === p.index) {
        cancelDbl();
        emit({ type: 'cell-open', trackId: p.trackId, segId: p.segId, index: p.index, x: e.clientX, y: e.clientY });
        return;
      }
      if (grace && grace.trackId === p.trackId && grace.index === p.index) {
        cancelGrace();
        emit({ type: 'cell-open', trackId: p.trackId, segId: p.segId, index: p.index, x: e.clientX, y: e.clientY });
        return;
      }
      cancelGrace();
      grace = {
        trackId: p.trackId, index: p.index, segId: p.segId,
        timer: setTimer(() => {
          grace = null;
          emit({ type: 'cell-remove', trackId: p.trackId, segId: p.segId, index: p.index, x: e.clientX, y: e.clientY });
        }, GRACE_MS),
      };
    },
    contextMenu(e, { trackId, segId, index }) {
      cancelGrace();
      emit({ type: 'cell-open', trackId, segId, index, x: e.clientX, y: e.clientY });
    },
    headerClick(segId, step, e = { clientX: 0, clientY: 0 }) {
      cancelGrace();
      emit({ type: 'play-from', segId, step, x: e.clientX, y: e.clientY });
    },
    pointerCancel() { const p = press; press = null; clearLong(p); },
    cancelGrace,
    cancelPending() { cancelGrace(); cancelDbl(); },
  };
}

// Per-note shade: cell lightness follows pitch within the track's hue
// (pitch 24..108 → lightness 22%..55%). Hex parsed once per color, memoized.
const hslCache = new Map();
function hexToHsl(hex) {
  let v = hslCache.get(hex);
  if (v) return v;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) { v = { h: 0, s: 0, l: 50 }; hslCache.set(hex, v); return v; }
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  v = { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  hslCache.set(hex, v);
  return v;
}
function pitchShade(track, pitch) {
  const { h, s } = hexToHsl(track.color);
  const t = clamp((pitch - 24) / (108 - 24), 0, 1);
  return `hsl(${h} ${s}% ${(22 + t * 33).toFixed(1)}%)`;
}

// Ramp shade: track hue with the ramp level as opacity over the cell —
// consumed window cells read as a fading ghost of the anchor's note.
function rampShade(track, level) {
  const { h, s } = hexToHsl(track.color);
  return `hsl(${h} ${s}% 45% / ${(0.12 + level * 0.55).toFixed(2)})`;
}

// Display label of a track's sound (GM program name / drum piece name).
function soundLabel(sound) {
  if (sound.kind === 'drum') {
    const piece = DRUM_PIECES.find((d) => d.gmKey === sound.gmKey);
    return piece ? piece.name : `Drum ${sound.gmKey}`;
  }
  const p = GM_PROGRAMS[clamp(Math.round(sound.program), 0, 127)];
  return p ? p.name : `Program ${sound.program}`;
}

// ---------- DOM view ----------

export function createGrid({ container, onIntent }) {
  let zoom = 1;
  let view = null; // { song, activeSegmentId, selection, playhead, recMode, recTargets, recPicking, recRange }
  let structKey = '';
  let scaleP = [];
  let gestures = null;
  let cellEls = []; // per track: array of cell elements
  let headEls = []; // per track: row-header element
  let rowEls = []; // per track: row element
  let headDragClick = false; // header drag just emitted rec-range — swallow its click

  function trackEmoji(sound) {
    if (sound.kind === 'drum') {
      const piece = DRUM_PIECES.find((d) => d.gmKey === sound.gmKey);
      return piece ? piece.emoji : '🥁';
    }
    const p = GM_PROGRAMS[clamp(Math.round(sound.program), 0, 127)];
    return p ? p.emoji : '🎵';
  }

  const activeSeg = (song) => song.segments.find((s) => s.id === view.activeSegmentId)
    || song.segments[0];

  function bindCellEvents(cellsEl, track, segId) {
    cellsEl.addEventListener('pointerdown', (e) => {
      const c = e.target.closest('.sb-cell');
      if (!c) return;
      e.preventDefault();
      const index = Number(c.dataset.i);
      const clip = track.clip || [];
      const melodic = isMelodic(track);
      gestures.pointerDown(e, {
        trackId: track.id, segId, index,
        cell: clip[index] || null,
        melodic,
        consumed: rampLevelAt(clip, index) != null,
        // stroke pitch origin: the nearest lit cell's pitch in the row (ties
        // favor the left side), else scale-snapped middle C; drums use gmKey
        pitch: melodic && scaleP.length
          ? nearestScalePitch(scaleP, rowPitchOrigin(clip, index, 60))
          : track.sound.kind === 'drum' ? track.sound.gmKey : 60,
      });
    });
    cellsEl.addEventListener('pointermove', (e) => gestures.pointerMove(e));
    cellsEl.addEventListener('pointerup', (e) => gestures.pointerUp(e));
    cellsEl.addEventListener('pointercancel', () => gestures.pointerCancel());
    cellsEl.addEventListener('contextmenu', (e) => {
      const c = e.target.closest('.sb-cell');
      if (!c) return;
      e.preventDefault();
      gestures.contextMenu(e, { trackId: track.id, segId, index: Number(c.dataset.i) });
    });
    // Wheel over a lit melodic note steps its pitch by one scale key per
    // notch (up = up the scale); consumed cells and drums are ignored.
    cellsEl.addEventListener('wheel', (e) => {
      const c = e.target.closest('.sb-cell');
      if (!c) return;
      const index = Number(c.dataset.i);
      const clip = track.clip || [];
      const cell = clip[index];
      if (!cell || !isMelodic(track) || rampLevelAt(clip, index) != null) return;
      e.preventDefault();
      const dir = e.deltaY > 0 ? -1 : 1;
      const cur = cell.pitch;
      let next;
      if (scaleP.length) {
        const sorted = [...scaleP].sort((a, b) => a - b);
        const i = sorted.indexOf(cur);
        const base = i === -1
          ? sorted.reduce((best, p) => (Math.abs(p - cur) < Math.abs(best - cur) ? p : best), sorted[0])
          : cur;
        next = sorted[clamp(sorted.indexOf(base) + dir, 0, sorted.length - 1)];
      } else {
        next = cur + dir;
      }
      if (next == null || next === cur) return;
      onIntent({ type: 'cell-pitch', trackId: track.id, segId, index, fromPitch: cur, toPitch: next });
    }, { passive: false });
  }

  function build() {
    const { song } = view;
    const seg = activeSeg(song);
    const steps = seg.measures * STEPS_PER_MEASURE;
    const size = ZOOM_SIZES[zoom];

    container.textContent = '';
    container.classList.add('sb-grid');
    container.style.setProperty('--cell-size', `${size}px`);
    container.style.setProperty('--head-w', `${HEAD_W}px`);

    const scroll = document.createElement('div');
    scroll.className = 'sb-scroll';

    // measure/beat header row (sticky top)
    const head = document.createElement('div');
    head.className = 'sb-headrow';
    const corner = document.createElement('div');
    corner.className = 'sb-headcorner';
    head.append(corner);
    for (let i = 0; i < steps; i += 1) {
      const c = document.createElement('div');
      c.className = 'sb-headcell';
      c.dataset.step = String(i);
      const step = i % STEPS_PER_MEASURE;
      if (step === 0) {
        c.classList.add('beat1');
        c.textContent = String(i / STEPS_PER_MEASURE + 1);
        c.title = 'Play from this measure';
        c.addEventListener('click', (ev) => {
          if (headDragClick) { headDragClick = false; return; } // drag consumed it
          if (gestures) gestures.headerClick(seg.id, i, ev);
        });
      } else if (step % 2 === 0) {
        c.classList.add('beat');
      }
      head.append(c);
    }

    // pick-mode drag across measure headers → rec-range (record-range pick).
    // Release on a DIFFERENT measure emits rec-range with measure-aligned
    // step bounds and suppresses the follow-up click (so a drag never also
    // fires play-from); same-measure release = plain click.
    head.addEventListener('pointerdown', (e) => {
      const c = e.target.closest && e.target.closest('.sb-headcell');
      if (!c || !view || !view.recPicking) return;
      e.preventDefault();
      const segId = seg.id;
      const a = Math.floor(Number(c.dataset.step) / STEPS_PER_MEASURE);
      const up = (ev) => {
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', cancel);
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const rel = el && el.closest ? el.closest('.sb-headcell') : null;
        const b = rel ? Math.floor(Number(rel.dataset.step) / STEPS_PER_MEASURE) : a;
        if (a === b) return; // same measure → plain click (play-from)
        headDragClick = true;
        // if the click lands on the row (mouse: common-ancestor targeting) no
        // headcell handler clears the flag — drop it on the next tick anyway
        setTimeout(() => { headDragClick = false; }, 0);
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        onIntent({ type: 'rec-range', segId,
          fromStep: lo * STEPS_PER_MEASURE, toStep: hi * STEPS_PER_MEASURE + STEPS_PER_MEASURE - 1 });
      };
      const cancel = () => {
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', cancel);
      };
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', cancel);
    });
    scroll.append(head);

    const body = document.createElement('div');
    body.className = 'sb-body';
    cellEls = [];
    headEls = [];
    rowEls = [];

    for (const track of seg.tracks) {
      const row = document.createElement('div');
      row.className = 'sb-row';
      // per-row note-pill color (grid.css codes against this)
      row.style.setProperty('--sb-track-color', track.color);

      const h = document.createElement('div');
      h.className = 'sb-rowhead';
      const dot = document.createElement('span');
      dot.className = 'sb-dot';
      dot.style.background = track.color;
      const name = document.createElement('span');
      name.className = 'sb-trackname';
      const label = `${trackEmoji(track.sound)} ${soundLabel(track.sound)}`;
      name.textContent = label;
      name.title = soundLabel(track.sound);
      const mute = document.createElement('button');
      mute.className = 'sb-mute';
      mute.type = 'button';
      mute.textContent = 'M';
      mute.setAttribute('aria-label', `Mute ${track.name}`);
      mute.title = `Mute ${track.name}`;
      const solo = document.createElement('button');
      solo.className = 'sb-solo';
      solo.type = 'button';
      solo.textContent = 'S';
      solo.setAttribute('aria-label', `Solo ${track.name}`);
      solo.title = `Solo ${track.name}`;
      mute.addEventListener('click', () => onIntent({ type: 'track-mute', trackId: track.id }));
      solo.addEventListener('click', () => onIntent({ type: 'track-solo', trackId: track.id }));
      h.append(dot, name, mute, solo);
      h.addEventListener('pointerdown', (e) => {
        // record pick/rec mode: the dot toggles this row as a record target
        if (e.target === dot && view && view.recMode) {
          e.stopPropagation();
          onIntent({ type: 'rec-target', trackId: track.id });
          return;
        }
        // taps on the name/dot select the row; buttons keep their own clicks
        if (e.target !== h && e.target !== name && e.target !== dot) return;
        onIntent({ type: 'track-header', trackId: track.id });
      });
      row.append(h);

      const cells = document.createElement('div');
      cells.className = 'sb-cells';
      cells.dataset.trackId = track.id;
      cells.style.width = `${steps * size}px`;
      const trackCells = [];
      for (let i = 0; i < steps; i += 1) {
        const c = document.createElement('button');
        c.type = 'button';
        c.className = 'sb-cell';
        c.dataset.i = String(i);
        if (i % STEPS_PER_MEASURE === 0) c.classList.add('beat1');
        if ((i + 1) % STEPS_PER_MEASURE === 0) c.classList.add('measure-end');
        c.setAttribute('aria-label', `${track.name}, step ${i + 1}`);
        c.title = `${track.name}, step ${i + 1} — drag sideways to paint or erase · drag up/down to change pitch · right-click to edit`;
        c.dataset.baseTitle = c.title;
        cells.append(c);
        trackCells.push(c);
      }
      bindCellEvents(cells, track, seg.id);
      row.append(cells);
      body.append(row);
      cellEls.push(trackCells);
      headEls.push(h);
      rowEls.push(row);
    }

    scroll.append(body);
    container.append(scroll);
    container._scroll = scroll;

    gestures = createGestureEngine({
      cellSize: () => ZOOM_SIZES[zoom],
      scalePitches: () => scaleP,
      emit: (intent) => onIntent(intent),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id),
      // paint-drag hit test. Erase: the cell under the pointer, same row only
      // — any exit cancels. Add: X is the step axis, so the hit clamps to the
      // stroke row (vertical travel is free); only a horizontal exit cancels.
      // `consumed` marks ramp-window cells: add strokes must not paint there.
      paintAt: (x, y, trackId, mode) => {
        const seg2 = view && activeSeg(view.song);
        if (!seg2) return null;
        const r = seg2.tracks.findIndex((t) => t.id === trackId);
        if (r === -1) return null;
        const clip = seg2.tracks[r].clip || [];
        if (mode === 'add') {
          const first = cellEls[r] && cellEls[r][0];
          if (!first) return null;
          const rect = first.parentElement.getBoundingClientRect();
          if (x < rect.left || x > rect.right) return null;
          const idx = Math.min(cellEls[r].length - 1, Math.max(0,
            Math.floor((x - rect.left) / ZOOM_SIZES[zoom])));
          const el = cellEls[r][idx];
          return {
            index: idx,
            lit: !!(el && el.classList.contains('lit')),
            consumed: rampLevelAt(clip, idx) != null,
          };
        }
        const el0 = document.elementFromPoint(x, y);
        const c = el0 && el0.closest ? el0.closest('.sb-cell') : null;
        if (!c) return null;
        const cellsEl = c.parentElement;
        if (!cellsEl || cellsEl.dataset.trackId !== trackId) return null;
        const idx = Number(c.dataset.i);
        return { index: idx, lit: c.classList.contains('lit'), consumed: rampLevelAt(clip, idx) != null };
      },
      // live label+shade updates while a pitch stroke steps (no re-render)
      onPitchStep: (trackId, pitch, indices) => {
        const v = view;
        if (!v) return;
        const seg2 = activeSeg(v.song);
        const r = seg2.tracks.findIndex((t) => t.id === trackId);
        const track = seg2.tracks[r];
        const cells = cellEls[r];
        if (!track || !cells) return;
        for (const idx of indices) {
          const el = cells[idx];
          if (!el) continue;
          el.classList.add('lit');
          el.style.background = pitchShade(track, pitch);
          if (isMelodic(track)) el.textContent = noteName(pitch);
        }
      },
    });

    // NOTE: must match the key render() computes — it uses seg.measures,
    // not steps. A mismatch made EVERY render() rebuild the whole grid,
    // which destroyed the pointer-captured cell mid-gesture during
    // playback (playheadTick renders every rAF) and swallowed taps.
    structKey = `${seg.tracks.map((t) => t.id).join(',')}|${seg.id}|${seg.measures}|${zoom}`;
    sync();
  }

  function sync() {
    if (!view || !gestures) return;
    const { song, activeSegmentId, selection, playhead } = view;
    const seg = activeSeg(song);
    const playIdx = playhead && playhead.segmentId === activeSegmentId ? playhead.index : -1;

    seg.tracks.forEach((track, r) => {
      const cells = cellEls[r];
      if (!cells) return;
      const clip = track.clip || [];
      const melodic = isMelodic(track);
      for (let i = 0; i < cells.length; i += 1) {
        const el = cells[i];
        const cell = clip[i] || null;
        const lit = !!cell;
        el.classList.toggle('lit', lit);
        el.classList.toggle('melodic', melodic && lit);
        el.classList.toggle('drum', !melodic && lit);
        // ramp window: consumed cells render shaded by ramp level (opacity
        // over the track hue) instead of the pitch shade
        // lit cells get their track-colored pill from CSS (.sb-cell.lit uses
        // --sb-track-color); only ramp-consumed cells keep an inline shade
        const lvl = rampLevelAt(clip, i);
        el.style.background = lvl != null ? rampShade(track, lvl) : '';
        el.classList.toggle('consumed', lvl != null);
        // extend markers: ⊘ break (own note, runs stop) · ⌒ tie (held, no trigger)
        const ext = cell && (cell.extend === 1 || cell.extend === 2) ? cell.extend : 0;
        el.classList.toggle('brk', ext === 1);
        el.classList.toggle('tie', ext === 2);
        if (el.dataset.extend !== String(ext)) {
          el.dataset.extend = String(ext);
          const base = el.dataset.baseTitle || '';
          el.title = ext === 1 ? `${base} — break (⊘): own note; runs stop here`
            : ext === 2 ? `${base} — tie (⌒): held through; no new trigger`
            : base;
        }
        if (melodic) {
          const label = lit ? noteName(cell.pitch) : '';
          if (el.textContent !== label) el.textContent = label;
        }
        const sel = !!selection && selection.trackId === track.id
          && (selection.index === i || selection.index == null);
        el.classList.toggle('selected', sel);
        const ph = i === playIdx;
        el.classList.toggle('playhead', ph);
        if (ph && lit) {
          // retrigger the flash even when the same cell is hit repeatedly
          el.classList.remove('hit');
          void el.offsetWidth;
          el.classList.add('hit');
        } else {
          el.classList.remove('hit');
        }
      }
      const head = headEls[r];
      if (head) {
        const m = head.querySelector('.sb-mute');
        const s = head.querySelector('.sb-solo');
        m.classList.toggle('on', track.mute);
        s.classList.toggle('on', track.solo);
        m.setAttribute('aria-pressed', String(track.mute));
        s.setAttribute('aria-pressed', String(track.solo));
        const nm = head.querySelector('.sb-trackname');
        if (nm) {
          const label = `${trackEmoji(track.sound)} ${soundLabel(track.sound)}`;
          if (nm.textContent !== label) nm.textContent = label;
        }
        // record pick/rec mode: faded = not a target, ringed = target
        const dot = head.querySelector('.sb-dot');
        if (dot) {
          const target = !!view.recMode && (view.recTargets || []).includes(track.id);
          dot.classList.toggle('sb-dot-dim', !!view.recMode && !target);
          dot.classList.toggle('sb-dot-sel', target);
        }
      }
    });

    // playhead column glow + record-range tint in the measure header
    const rr = view.recRange;
    container.querySelectorAll('.sb-headcell').forEach((c, i) => {
      c.classList.toggle('playhead', i === playIdx);
      c.classList.toggle('sb-headcell-recrange', !!rr && i >= rr.from && i <= rr.to);
    });
  }

  function render(next) {
    view = { ...view, ...next };
    const song = view.song;
    scaleP = scalePitches(song.key, song.scale);
    const seg = song.segments.find((s) => s.id === view.activeSegmentId) || song.segments[0];
    const key = `${seg.tracks.map((t) => t.id).join(',')}|${seg.id}|${seg.measures}|${zoom}`;
    if (key !== structKey) build(); else sync();
  }

  function setZoom(level) {
    const z = clamp(Math.round(Number(level)) || 0, 0, 2);
    zoom = z;
    if (view) render(view);
  }

  function scrollToIndex(i, { follow = false } = {}) {
    const scroll = container._scroll;
    if (!scroll || !view) return;
    const seg = view.song.segments.find((s) => s.id === view.activeSegmentId)
      || view.song.segments[0];
    const steps = seg.measures * STEPS_PER_MEASURE;
    const size = ZOOM_SIZES[zoom];
    const idx = clamp(i, 0, steps - 1);
    const x = HEAD_W + PAD + idx * size;
    const band = scroll.clientWidth - HEAD_W - PAD * 2;
    if (follow) {
      // only move when the playhead leaves the visible band — never fight
      // the user's manual scroll
      if (x < scroll.scrollLeft + HEAD_W
        || x + size > scroll.scrollLeft + scroll.clientWidth - PAD) {
        scroll.scrollLeft = Math.max(0, x - HEAD_W - band / 2);
      }
    } else {
      scroll.scrollLeft = Math.max(0, x - HEAD_W - PAD);
    }
  }

  function destroy() {
    if (gestures) { gestures.cancelPending(); gestures = null; }
    view = null;
    structKey = '';
    container.textContent = '';
  }

  return { render, setZoom, scrollToIndex, destroy };
}
