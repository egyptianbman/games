// SoundBlocks grid slice — headless tests (Bun, no framework).
// Pure helpers + gesture state machine. DOM rendering is verified
// separately in the eval browser (scratch page).

import { strict as assert } from 'node:assert';
import {
  noteName, scalePitches, nearestScalePitch, dragPitchFrom, rowPitchOrigin,
  createGestureEngine, ZOOM_SIZES, STEPS_PER_MEASURE,
} from '../src/grid.js';
import { createPopover } from '../src/editor.js';
import { makeSong, addTrack, setCell, melodicSong, drumSong } from './fixtures.js';

// ---------- note names ----------

assert.equal(noteName(60), 'C4');
assert.equal(noteName(69), 'A4');
assert.equal(noteName(0), 'C-1');
assert.equal(noteName(21), 'A0');
assert.equal(noteName(61), 'C#4');
assert.equal(noteName(127), 'G9');

// ---------- zoom ----------

assert.deepEqual(ZOOM_SIZES, [20, 32, 48]);
assert.equal(STEPS_PER_MEASURE, 8);

// ---------- scale pitches ----------

const major = scalePitches(0, 'major');
assert.deepEqual(major.slice(0, 8), [0, 2, 4, 5, 7, 9, 11, 12]);
assert.ok(major.every((p) => [0, 2, 4, 5, 7, 9, 11].includes(p % 12)));
const minorA = scalePitches(9, 'minor');
assert.ok(minorA.includes(9)); // A minor contains A
assert.ok(!major.includes(126)); // 126 = F#9, not in C major
assert.ok(major.includes(127)); // 127 = G9, is in C major
assert.equal(nearestScalePitch(major, 3), 2);
assert.equal(nearestScalePitch([60, 64], 200), 64);

// ---------- drag pitch ----------

const sp = scalePitches(0, 'major');
assert.equal(dragPitchFrom(60, -32, { cellSize: 32, scalePitches: sp }), 62); // 1 step up
assert.equal(dragPitchFrom(60, 32, { cellSize: 32, scalePitches: sp }), 59); // 1 step down (B3)
assert.equal(dragPitchFrom(60, -10, { cellSize: 32, scalePitches: sp }), 60); // sub-step
assert.equal(dragPitchFrom(60, -64, { cellSize: 32, scalePitches: sp }), 64); // 2 steps up (E4)
// clamps at both ends
assert.equal(dragPitchFrom(127, 1e6, { cellSize: 32, scalePitches: sp }), sp[0]);
assert.equal(dragPitchFrom(0, -1e6, { cellSize: 32, scalePitches: sp }), sp[sp.length - 1]);
// off-scale start snaps to nearest, then steps
assert.equal(dragPitchFrom(61, -32, { cellSize: 32, scalePitches: sp }), 62);

// ---------- gesture engine (pure, fake timers) ----------

function harness(over = {}) {
  const events = [];
  const timers = new Map();
  const cleared = [];
  let tid = 0;
  const engine = createGestureEngine({
    cellSize: () => 32,
    scalePitches: () => sp,
    emit: (e) => events.push(e),
    setTimer: (fn, ms) => { const id = (tid += 1); timers.set(id, { fn, ms }); return id; },
    clearTimer: (id) => { cleared.push(id); timers.delete(id); },
    ...over,
  });
  return {
    engine, events, cleared, timers,
    fire(id) { const t = timers.get(id); if (t) { timers.delete(id); t.fn(); } },
    pendingTimers: () => timers.size,
  };
}

const down = (x = 0, y = 0) => ({ clientX: x, clientY: y, target: {}, pointerId: 1 });
const up = (x = 0, y = 0) => ({ clientX: x, clientY: y });
const move = (x, y) => ({ clientX: x, clientY: y });

// tap on EMPTY cell → cell-tap immediately; arms the double-tap-open window
{
  const h = harness();
  h.engine.pointerDown(down(120, 240), { trackId: 't1', segId: 's1', index: 4, cell: null, melodic: true });
  h.engine.pointerUp(up(120, 240));
  assert.deepEqual(h.events, [{ type: 'cell-tap', trackId: 't1', segId: 's1', index: 4, x: 120, y: 240, pitch: 60 }]);
  assert.equal(h.pendingTimers(), 1); // double-tap window (long-press timer cleared on up)
  for (const [, t] of h.timers) assert.equal(t.ms, 300);
  const [id] = [...h.timers.keys()];
  h.fire(id); // window expires → nothing emitted
  assert.equal(h.events.length, 1);
  assert.equal(h.pendingTimers(), 0);
}

// tap on LIT cell → nothing yet; grace fires cell-remove at 300 ms
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(200, 100), { trackId: 't1', segId: 's1', index: 2, cell, melodic: true });
  h.engine.pointerUp(up(200, 100));
  assert.deepEqual(h.events, []);
  assert.equal(h.pendingTimers(), 1);
  for (const [, t] of h.timers) assert.equal(t.ms, 300);
  const [id] = [...h.timers.keys()];
  h.fire(id);
  assert.deepEqual(h.events, [{ type: 'cell-remove', trackId: 't1', segId: 's1', index: 2, x: 200, y: 100 }]);
}

// SECOND tap within grace → cell-open, remove canceled
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  const args = { trackId: 't1', segId: 's1', index: 2, cell, melodic: true };
  h.engine.pointerDown(down(50, 60), args); h.engine.pointerUp(up(50, 60));
  h.engine.pointerDown(down(50, 60), args); h.engine.pointerUp(up(50, 60));
  assert.deepEqual(h.events, [{ type: 'cell-open', trackId: 't1', segId: 's1', index: 2, x: 50, y: 60 }]);
  assert.equal(h.pendingTimers(), 0); // grace canceled
}

// tap on DIFFERENT cell → old grace still pending (not canceled by other cell)
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(), { trackId: 't1', segId: 's1', index: 2, cell, melodic: true });
  h.engine.pointerUp(up());
  h.engine.pointerDown(down(), { trackId: 't1', segId: 's1', index: 5, cell: null, melodic: true });
  h.engine.pointerUp(up());
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].type, 'cell-tap');
  assert.equal(h.pendingTimers(), 2); // old remove-grace + new double-tap window
}

// DOUBLE-TAP on empty cell: tap adds (cell-tap), quick second tap on the now
// lit cell OPENS the popover instead of arming remove
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(10, 10), { trackId: 't1', segId: 's1', index: 3, cell: null, melodic: true });
  h.engine.pointerUp(up(10, 10));
  assert.equal(h.events[0].type, 'cell-tap');
  // second tap: cell is now lit (model updated by the consumer)
  h.engine.pointerDown(down(10, 10), { trackId: 't1', segId: 's1', index: 3, cell, melodic: true });
  h.engine.pointerUp(up(10, 10));
  assert.deepEqual(h.events.map((e) => e.type), ['cell-tap', 'cell-open']);
  assert.equal(h.pendingTimers(), 0); // no remove grace armed
}

// LONG-PRESS (≥450 ms, no movement) on ANY cell → cell-open, no tap side effects
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(30, 30), { trackId: 't1', segId: 's1', index: 6, cell, melodic: true });
  assert.equal(h.pendingTimers(), 1);
  const [id, t] = [...h.timers.entries()][0];
  assert.equal(t.ms, 450);
  h.fire(id);
  assert.deepEqual(h.events, [{ type: 'cell-open', trackId: 't1', segId: 's1', index: 6, x: 30, y: 30 }]);
  h.engine.pointerUp(up(30, 30)); // release after the hold: no tap, no remove
  assert.equal(h.events.length, 1);
}

// long-press on EMPTY cell also opens (consumer adds the cell on apply)
{
  const h = harness();
  h.engine.pointerDown(down(), { trackId: 't1', segId: 's1', index: 1, cell: null, melodic: true });
  const [id] = [...h.timers.keys()];
  h.fire(id);
  assert.deepEqual(h.events.map((e) => e.type), ['cell-open']);
}

// MOVEMENT cancels the long-press hold; a drag on EMPTY starts an add stroke
// (the default paintAt misses → pointer left the grid → stroke cancels, no tap)
{
  const h = harness();
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 1, cell: null, melodic: true });
  h.engine.pointerMove(move(30, 0));
  assert.equal(h.pendingTimers(), 0); // long-press timer cleared
  h.engine.pointerUp(up(30, 0));
  assert.deepEqual(h.events, []); // cancelled stroke emits nothing, no phantom tap
}

// long-press BEATS a pending remove grace (hold on lit cell cancels remove)
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  const args = { trackId: 't1', segId: 's1', index: 2, cell, melodic: true };
  h.engine.pointerDown(down(), args); h.engine.pointerUp(up()); // grace armed
  assert.equal(h.pendingTimers(), 1);
  h.engine.pointerDown(down(5, 5), args); // hold again (long-press timer armed)
  assert.equal(h.pendingTimers(), 2); // grace + long-press
  const id = [...h.timers.entries()].find(([, t]) => t.ms === 450)[0];
  h.fire(id); // long-press fires → cancelGrace + cell-open
  assert.equal(h.pendingTimers(), 0);
  assert.deepEqual(h.events.map((e) => e.type), ['cell-open']);
}

// RIGHT-CLICK (contextmenu) on any cell → cell-open; cancels pending remove
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  const args = { trackId: 't1', segId: 's1', index: 2, cell, melodic: true };
  h.engine.pointerDown(down(), args); h.engine.pointerUp(up()); // grace armed
  h.engine.contextMenu({ clientX: 7, clientY: 9 }, { trackId: 't1', segId: 's1', index: 2 });
  assert.equal(h.pendingTimers(), 0);
  assert.deepEqual(h.events, [{ type: 'cell-open', trackId: 't1', segId: 's1', index: 2, x: 7, y: 9 }]);
}

// right/middle BUTTON pointerdown is ignored (contextmenu owns it; no phantom tap)
{
  const h = harness();
  h.engine.pointerDown({ ...down(), button: 2 }, { trackId: 't1', segId: 's1', index: 2, cell: null, melodic: true });
  h.engine.pointerUp(up());
  assert.deepEqual(h.events, []);
  assert.equal(h.pendingTimers(), 0);
}

// drag on a LIT cell (any direction) → erase paint: cell-remove per entered
// cell. Pitch slide is gone — pitch editing lives in the popover.
{
  const h = harness({ paintAt: () => ({ index: 5 }) });
  const cell = { pitch: 60, velocity: 100 };
  const args = { trackId: 't1', segId: 's1', index: 2, cell, melodic: true };
  h.engine.pointerDown(down(10, 10), args);
  h.engine.pointerMove(move(42, 10)); // 32px right — past the drag threshold
  assert.deepEqual(h.events.map((e) => [e.type, e.index]),
    [['cell-remove', 2], ['cell-remove', 5]]);
  h.engine.pointerMove(move(74, 10)); // deeper — already-painted cells dedupe
  h.engine.pointerUp(up(74, 10));
  assert.equal(h.events.length, 2); // stroke emitted everything live
  assert.ok(!h.events.some((e) => e.type === 'cell-tap' || e.type === 'cell-pitch'));
}

// drag CANCELS a pending tap grace
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  const args = { trackId: 't1', segId: 's1', index: 2, cell, melodic: true };
  h.engine.pointerDown(down(), args); h.engine.pointerUp(up()); // grace starts
  assert.equal(h.pendingTimers(), 1);
  h.engine.pointerDown(down(0, 20), args);
  h.engine.pointerMove(move(0, 0)); // 20px up → drag, cancels grace
  h.engine.pointerUp(up(0, 0));
  assert.equal(h.pendingTimers(), 0);
  assert.ok(h.cleared.length >= 1);
  assert.ok(!h.events.some((e) => e.type === 'cell-remove'));
}

// drag on EMPTY cells → add paint: cell-tap per entered cell (deduped on
// backtrack); melodic taps carry the stroke pitch
{
  const h = harness({ paintAt: (x) => ({ index: Math.round(x / 32) }) });
  h.engine.pointerDown(down(0, 20), { trackId: 't1', segId: 's1', index: 0, cell: null, melodic: true, pitch: 60 });
  h.engine.pointerMove(move(32, 20)); // enters cell 1
  h.engine.pointerMove(move(64, 20)); // enters cell 2
  h.engine.pointerMove(move(32, 20)); // backtrack — no duplicates
  h.engine.pointerUp(up(32, 20));
  assert.deepEqual(h.events.map((e) => [e.type, e.index]),
    [['cell-tap', 0], ['cell-tap', 1], ['cell-tap', 2]]); // add taps carry no pitch field
}

// VERTICAL-first drag on an EMPTY melodic cell → pitch stroke: live preview
// blips + onPitchStep label/shade per step; release places the note at the
// FINAL stroke pitch (cell-tap carries it).
{
  const hooks = [];
  const h = harness({ onPitchStep: (trackId, pitch, indices) => hooks.push([trackId, pitch, indices]) });
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 0, cell: null, melodic: true, pitch: 60 });
  h.engine.pointerMove(move(0, -32)); // vertical wins → stroke pitch 62
  h.engine.pointerMove(move(0, -64)); // stroke pitch 64
  h.engine.pointerUp(up(0, -64));
  assert.ok(h.events.some((e) => e.type === 'cell-pitch-preview'));
  assert.deepEqual(hooks, [['t1', 62, [0]], ['t1', 64, [0]]]);
  const tap = h.events.find((e) => e.type === 'cell-tap');
  assert.deepEqual([tap.index, tap.pitch], [0, 64]);
  assert.ok(!h.events.some((e) => e.type === 'cell-pitch')); // nothing lit to commit
}

// VERTICAL-first drag on a LIT melodic cell → re-pitch: cell-pitch commits
// per step (the user complaint: dragging notes on active blocks); no tap.
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 2, cell, melodic: true, pitch: 60 });
  h.engine.pointerMove(move(0, -32));
  h.engine.pointerMove(move(0, -64));
  h.engine.pointerUp(up(0, -64));
  const pp = h.events.filter((e) => e.type === 'cell-pitch');
  assert.deepEqual(pp.map((e) => [e.index, e.toPitch]), [[2, 62], [2, 64]]);
  assert.ok(!h.events.some((e) => e.type === 'cell-tap' || e.type === 'cell-remove'));
}

// A ramp-consumed origin never re-pitches (no cell-pitch emitted)
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 2, cell, melodic: true, consumed: true, pitch: 60 });
  h.engine.pointerMove(move(0, -32));
  h.engine.pointerUp(up(0, -32));
  assert.ok(!h.events.some((e) => e.type === 'cell-pitch'));
  assert.ok(h.events.some((e) => e.type === 'cell-pitch-preview')); // preview still live
}

// add strokes never touch notes that were ALREADY lit (foreign): entered
// foreign cells are not tapped and never join the stroke's painted set
{
  const h = harness({ paintAt: (x) => ({ index: Math.round(x / 32), lit: Math.round(x / 32) >= 2 }) });
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 0, cell: null, melodic: true, pitch: 60 });
  h.engine.pointerMove(move(32, 0)); // cells 0,1 empty → both tapped
  h.engine.pointerMove(move(64, 0)); // cell 2 pre-lit → foreign, skipped
  h.engine.pointerMove(move(96, 0)); // cell 3 pre-lit → skipped
  h.engine.pointerUp(up(96, 0));
  assert.deepEqual(h.events.map((e) => [e.type, e.index]), [['cell-tap', 0], ['cell-tap', 1]]);
}

// pointercancel drops the press (no intent on later up)
{
  const h = harness();
  h.engine.pointerDown(down(), { trackId: 't1', segId: 's1', index: 2, cell: null, melodic: true });
  h.engine.pointerCancel();
  h.engine.pointerUp(up());
  assert.deepEqual(h.events, []);
}

// Shift+drag on an EMPTY cell → erase paint (not add)
{
  const h = harness({ paintAt: () => ({ index: 3 }) });
  h.engine.pointerDown({ ...down(0, 0), shiftKey: true }, { trackId: 't1', segId: 's1', index: 1, cell: null, melodic: true });
  h.engine.pointerMove(move(32, 0));
  assert.deepEqual(h.events.map((e) => [e.type, e.index]), [['cell-remove', 1], ['cell-remove', 3]]);
  h.engine.pointerUp(up(32, 0));
}

// paint is terminal when the pointer leaves the grid — no further emissions,
// no tap on release
{
  const h = harness({ paintAt: (x) => (x < 100 ? { index: Math.round(x / 32) } : null) });
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 0, cell: null, melodic: true });
  h.engine.pointerMove(move(32, 0)); // add cells 0,1
  h.engine.pointerMove(move(200, 0)); // left the grid → cancel
  assert.deepEqual(h.events.map((e) => e.index), [0, 1]);
  h.engine.pointerMove(move(232, 0)); // still cancelled
  h.engine.pointerUp(up(232, 0));
  assert.equal(h.events.length, 2);
}

// the engine passes the paint mode to paintAt: add strokes clamp to the row;
// erase stays strict (any exit cancels). A VERTICAL drag never calls paintAt.
{
  const modes = [];
  const h = harness({ paintAt: (x, y, t, mode) => { modes.push(mode); return { index: 1 }; } });
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 0, cell: null, melodic: true, pitch: 60 });
  h.engine.pointerMove(move(32, 0));
  h.engine.pointerUp(up(32, 0));
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 0, cell: { pitch: 60, velocity: 100 }, melodic: true });
  h.engine.pointerMove(move(32, 10)); // horizontal wins → erase paint
  h.engine.pointerUp(up(32, 10));
  assert.deepEqual(modes, ['add', 'erase']);
}

// add strokes never paint onto ramp-CONSUMED cells (hit.consumed skips them)
{
  const h = harness({ paintAt: (x) => ({ index: Math.round(x / 32), consumed: Math.round(x / 32) >= 2 }) });
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 0, cell: null, melodic: true, pitch: 60 });
  h.engine.pointerMove(move(32, 0)); // cells 0,1 empty → tapped
  h.engine.pointerMove(move(64, 0)); // cell 2 consumed → skipped
  h.engine.pointerMove(move(96, 0)); // cell 3 consumed → skipped
  h.engine.pointerUp(up(96, 0));
  assert.deepEqual(h.events.map((e) => [e.type, e.index]), [['cell-tap', 0], ['cell-tap', 1]]);
}

// drum add-paint: no pitch field on taps, no paint-pitch for vertical travel
{
  const h = harness({ paintAt: () => ({ index: 2 }) });
  h.engine.pointerDown(down(0, 0), { trackId: 'd1', segId: 's1', index: 0, cell: null, melodic: false, pitch: 36 });
  h.engine.pointerMove(move(0, -32));
  h.engine.pointerUp(up(0, -32));
  assert.deepEqual(h.events.map((e) => [e.type, e.index]), [['cell-tap', 0], ['cell-tap', 2]]);
  assert.ok(!h.events.some((e) => e.type === 'paint-pitch' || 'pitch' in e));
}

// measure header click → play-from
{
  const h = harness();
  h.engine.headerClick('s1', 16, { clientX: 5, clientY: 9 });
  assert.deepEqual(h.events, [{ type: 'play-from', segId: 's1', step: 16, x: 5, y: 9 }]);
}

// ---------- rowPitchOrigin (v2 pitch-cursor replacement) ----------

{
  const clip = new Array(8).fill(null);
  assert.equal(rowPitchOrigin(clip, 3, 60), 60, 'empty row → default');
  clip[1] = { pitch: 64, velocity: 100 };
  clip[5] = { pitch: 67, velocity: 100 };
  assert.equal(rowPitchOrigin(clip, 3, 60), 64, 'nearest lit wins (left, d=2 vs d=2 → left)');
  assert.equal(rowPitchOrigin(clip, 4, 60), 67, 'right side closer');
  assert.equal(rowPitchOrigin(clip, 0, 60), 64);
}

// ---------- fixtures sanity (model v2 contract shape) ----------

{
  const song = melodicSong();
  assert.equal(song.version, 2);
  assert.equal(song.segments.length, 1);
  const seg = song.segments[0];
  for (const t of seg.tracks) {
    assert.equal(t.clip.length, seg.measures * STEPS_PER_MEASURE);
  }
  const t0 = seg.tracks[0];
  setCell(song, t0, seg.id, 9, 64, 110);
  assert.deepEqual(t0.clip[9], { pitch: 64, velocity: 110 });
  setCell(song, t0, seg.id, 9, null);
  assert.equal(t0.clip[9], null);
  const drum = drumSong();
  assert.equal(drum.segments[0].tracks[0].sound.kind, 'drum');
  const extra = addTrack(makeSong({}), { kind: 'gm', program: 0 });
  assert.equal(extra.clip.length, 32, '4-measure fixture segment → 32 cells');
}

// ---------- popover (stub DOM): slider/ramp payloads + centered picker ----------

function stubEl(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [], style: {}, dataset: {}, _attrs: {}, _handlers: {},
    _classes: new Set(),
    textContent: '', value: '', hidden: false, title: '', type: '',
    min: '', max: '',
    offsetWidth: 120, offsetHeight: 80, offsetLeft: 40, clientWidth: 200, scrollLeft: 0,
    classList: {
      add: (c) => el._classes.add(c),
      remove: (c) => el._classes.delete(c),
      contains: (c) => el._classes.has(c),
      toggle: (c, on) => {
        const want = on === undefined ? !el._classes.has(c) : !!on;
        if (want) el._classes.add(c); else el._classes.delete(c);
      },
    },
    setAttribute: (k, v) => { el._attrs[k] = String(v); },
    getAttribute: (k) => el._attrs[k],
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    removeEventListener: () => {},
    append: (...kids) => { for (const k of kids) { el.children.push(k); k.parentElement = el; } },
    remove: () => {},
    contains: (n) => { for (let x = n; x; x = x.parentElement) if (x === el) return true; return false; },
    querySelectorAll: (sel) => {
      const cls = sel.replace(/^\./, '');
      const out = [];
      const walk = (n) => { for (const c of n.children) { if (c._classes.has(cls)) out.push(c); walk(c); } };
      walk(el);
      return out;
    },
    querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
    fire: (t, ev = {}) => { for (const fn of (el._handlers[t] || []).slice()) fn({ target: el, ...ev }); },
  };
  let tc = '';
  Object.defineProperty(el, 'textContent', {
    get: () => tc,
    set: (v) => { tc = String(v); if (tc === '') el.children.length = 0; },
  });
  Object.defineProperty(el, 'className', {
    get: () => [...el._classes].join(' '),
    set: (v) => { el._classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
  });
  return el;
}

{
  const realDoc = globalThis.document;
  const realWin = globalThis.window;
  globalThis.document = {
    createElement: (t) => stubEl(t),
    addEventListener: () => {}, removeEventListener: () => {},
  };
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const host = stubEl();
    const pop = createPopover({ container: host });
    const popEl = host.children[0];
    const applied = [];
    pop.onApply((p) => applied.push(p));
    const pitches = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24]; // C major, 2 octaves
    pop.open({ x: 100, y: 200, kind: 'melodic', pitches, pitch: 12, velocity: 100 });
    assert.equal(popEl.hidden, false);

    // velocity slider: `input` only moves state/label; the apply fires ONCE on
    // release (`change`) with close:false — the card stays open (reported bug)
    const vel = popEl.querySelector('.sb-pop-vel');
    vel.value = '80';
    vel.fire('input');
    assert.equal(applied.length, 0);
    assert.equal(popEl.hidden, false);
    vel.fire('change');
    assert.deepEqual(applied[0], { pitch: 12, velocity: 80, ramp: 0, extend: 0, close: false });
    assert.equal(popEl.hidden, false);

    // segmented controls: 3 ramp + 3 extend buttons; both apply live (close:false)
    const segBtns = popEl.querySelectorAll('.sb-pop-ramp-btn');
    assert.equal(segBtns.length, 6);
    const rampBtns = segBtns.slice(0, 3);
    rampBtns[1].fire('click');
    assert.deepEqual(applied[1], { pitch: 12, velocity: 80, ramp: 1, extend: 0, close: false });
    assert.equal(popEl.hidden, false);

    // extend: off / break ⊘ / tie ⌒ — tie applies live and stays highlighted
    const extBtns = segBtns.slice(3);
    extBtns[2].fire('click');
    assert.deepEqual(applied[2], { pitch: 12, velocity: 80, ramp: 1, extend: 2, close: false });
    assert.equal(popEl.hidden, false);
    assert.ok(extBtns[2]._classes.has('on'));

    // extend round-trips on reopen
    pop.open({ x: 100, y: 200, kind: 'melodic', pitches, pitch: 12, velocity: 100, extend: 1 });
    assert.ok(popEl.querySelectorAll('.sb-pop-ramp-btn').slice(3)[1]._classes.has('on')); // break

    // scale keys: wrap-around window centered on the current pitch
    const keys = popEl.querySelectorAll('.sb-pop-key');
    assert.equal(keys.length, 13); // ~2 octaves, capped at 13
    const onKeys = keys.filter((k) => k._classes.has('on'));
    assert.equal(onKeys.length, 1);
    assert.equal(onKeys[0].textContent, noteName(12));

    // octave edge: pitch 0 (first list entry) still gets a full window, wrapped
    pop.open({ x: 100, y: 200, kind: 'melodic', pitches, pitch: 0, velocity: 100 });
    const keys2 = popEl.querySelectorAll('.sb-pop-key');
    assert.equal(keys2.length, 13);
    assert.ok(keys2.some((k) => k.textContent === noteName(0)));

    // off-scale pitch (key changed under an open cell): the NEAREST on-scale
    // key lights so the strip always shows where the note sits
    pop.open({ x: 100, y: 200, kind: 'melodic', pitches, pitch: 13, velocity: 100 }); // C#, off C major
    const onOff = popEl.querySelectorAll('.sb-pop-key').filter((k) => k._classes.has('on'));
    assert.equal(onOff.length, 1);
    assert.equal(onOff[0].textContent, noteName(12)); // nearest: C4 (tie → lower)


    // pitch keys: single click AUDITIONS only (previewCb, no applyCb);
    // double click commits (applyCb with the current payload)
    const previewed = [];
    pop.onPreview((p) => previewed.push(p));
    const k = popEl.querySelectorAll('.sb-pop-key')[0];
    k.fire('click');
    assert.equal(previewed.length, 1);
    const before = applied.length;
    assert.equal(before, 3, 'a single click wrote nothing to the model');
    k.fire('dblclick');
    assert.equal(applied.length, before + 1, 'double click commits');
    // trash deletes and closes
    popEl.querySelector('.sb-pop-trash').fire('click');
    assert.equal(popEl.hidden, true);
  } finally {
    globalThis.document = realDoc;
    globalThis.window = realWin;
  }
}

console.log('grid.test.js: all assertions passed');
