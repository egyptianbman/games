// SoundBlocks grid slice — headless tests (Bun, no framework).
// Pure helpers + gesture state machine. DOM rendering is verified
// separately in the eval browser (scratch page).

import { strict as assert } from 'node:assert';
import {
  noteName, scalePitches, nearestScalePitch, dragPitchFrom,
  createGestureEngine, ZOOM_SIZES, STEPS_PER_MEASURE,
} from '../src/grid.js';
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
    onPan: (dx, dy) => events.push({ type: 'pan', dx, dy }),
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
  assert.deepEqual(h.events, [{ type: 'cell-tap', trackId: 't1', segId: 's1', index: 4, x: 120, y: 240 }]);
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

// MOVEMENT cancels the long-press hold (drag/pan still work)
{
  const h = harness();
  h.engine.pointerDown(down(0, 0), { trackId: 't1', segId: 's1', index: 1, cell: null, melodic: true });
  h.engine.pointerMove(move(30, 0));
  assert.equal(h.pendingTimers(), 0); // long-press timer cleared
  h.engine.pointerUp(up(30, 0));
  assert.deepEqual(h.events.map((e) => e.type), ['pan']);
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

// vertical drag on lit melodic cell → pitch previews + ONE cell-pitch on release
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  const args = { trackId: 't1', segId: 's1', index: 2, cell, melodic: true };
  h.engine.pointerDown(down(10, 10), args);
  h.engine.pointerMove(move(10, 5)); // 5px — below threshold, no drag
  h.engine.pointerMove(move(10, 1)); // 9px — drag starts, no step crossed yet
  assert.deepEqual(h.events, []);
  h.engine.pointerMove(move(10, -22)); // 32px up → step to 62
  h.engine.pointerMove(move(10, -54)); // 64px up → step to 64 (E4)
  h.engine.pointerUp(up(10, -54));
  const previews = h.events.filter((e) => e.type === 'cell-pitch-preview');
  const commits = h.events.filter((e) => e.type === 'cell-pitch');
  assert.ok(previews.length >= 1);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].fromPitch, 60);
  assert.equal(commits[0].toPitch, previews[previews.length - 1].pitch);
  assert.equal(commits[0].x, 10); // pointer coords ride along for anchoring
  assert.equal(commits[0].y, -54);
  // no tap/remove side effects
  assert.ok(!h.events.some((e) => e.type === 'cell-tap' || e.type === 'cell-remove'));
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

// horizontal drag pans, emits nothing
{
  const h = harness();
  const cell = { pitch: 60, velocity: 100 };
  h.engine.pointerDown(down(), { trackId: 't1', segId: 's1', index: 2, cell, melodic: true });
  h.engine.pointerMove(move(30, 0));
  h.engine.pointerUp(up(30, 0));
  assert.deepEqual(h.events.map((e) => e.type), ['pan']);
}

// empty melodic track: drag on EMPTY cell does not pitch-drag (no cell)
{
  const h = harness();
  h.engine.pointerDown(down(0, 20), { trackId: 't1', segId: 's1', index: 2, cell: null, melodic: true });
  h.engine.pointerMove(move(0, 0));
  h.engine.pointerUp(up(0, 0));
  assert.ok(!h.events.some((e) => e.type === 'cell-pitch'));
}

// pointercancel drops the press (no intent on later up)
{
  const h = harness();
  h.engine.pointerDown(down(), { trackId: 't1', segId: 's1', index: 2, cell: null, melodic: true });
  h.engine.pointerCancel();
  h.engine.pointerUp(up());
  assert.deepEqual(h.events, []);
}

// ---------- fixtures sanity (model contract shape) ----------

{
  const song = melodicSong();
  assert.equal(song.segments.length, 1);
  const seg = song.segments[0];
  for (const t of song.tracks) {
    assert.equal(t.clips[seg.id].length, seg.measures * STEPS_PER_MEASURE);
  }
  const t0 = song.tracks[0];
  setCell(song, t0, seg.id, 9, 64, 110);
  assert.deepEqual(t0.clips[seg.id][9], { pitch: 64, velocity: 110 });
  setCell(song, t0, seg.id, 9, null);
  assert.equal(t0.clips[seg.id][9], null);
  const drum = drumSong();
  assert.equal(drum.tracks[0].sound.kind, 'drum');
  assert.equal(drum.tracks[0].pitchCursor, drum.tracks[0].sound.gmKey);
  const extra = addTrack(makeSong({}), { kind: 'gm', program: 0 });
  assert.ok(Object.keys(extra.clips).length >= 1); // clips keyed by segId
}

console.log('grid.test.js: all assertions passed');
