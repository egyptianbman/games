// SoundBlocks recorder tests — plain script, throws on failure.
// 120 bpm → step = 60/120/2 = 0.25 s = 250 ms.

import { strict as assert } from 'node:assert';
import { PC_KEYS, quantizeStep, noteCells } from '../src/recorder.js';

const STEP_MS = 250;
const STEPS = 16; // 2 measures

// ── PC_KEYS ──────────────────────────────────────────────────────────────
assert.equal(PC_KEYS.a, 60);
assert.equal(PC_KEYS.k, 72);
assert.equal(PC_KEYS["'"], 77);
assert.equal(Object.keys(PC_KEYS).every((k) => k === k.toLowerCase()), true);

// ── quantizeStep: nearest step, clamps, past-end ─────────────────────────
assert.equal(quantizeStep(0, 0, 0.25, STEPS), 0); // exact onset
assert.equal(quantizeStep(100, 0, 0.25, STEPS), 0); // 0.4 step → rounds to 0
assert.equal(quantizeStep(130, 0, 0.25, STEPS), 1); // 0.52 step → rounds to 1
assert.equal(quantizeStep(1000, 0, 0.25, STEPS), 4); // exact 4 steps later
assert.equal(quantizeStep(-100, 0, 0.25, STEPS), 0); // before start clamps to 0
assert.equal(quantizeStep(370, 0, 0.25, STEPS), 1); // 1.48 steps → rounds to 1
assert.equal(quantizeStep(0, 5000, 0.25, STEPS), 0); // nonzero origin

// past the end: index >= steps → -1
assert.equal(quantizeStep(4000, 0, 0.25, STEPS), -1); // step 16 of 16
assert.equal(quantizeStep(3880, 0, 0.25, STEPS), -1); // 15.52 rounds to 16 → -1
assert.equal(quantizeStep(3750, 0, 0.25, STEPS), 15); // 15.0 rounds to 15 → last step

// ── noteCells: zero-length note = single anchor ─────────────────────────
{
  const cells = noteCells(0, 0, 0, 0.25, STEPS, 60, 100);
  assert.deepEqual(cells, [[0, { pitch: 60, velocity: 100 }]]);
}

// ── noteCells: one step held → anchor only (lenSteps = 1) ───────────────
{
  const cells = noteCells(0, 200, 0, 0.25, STEPS, 62, 90); // 0.8 step
  assert.deepEqual(cells, [[0, { pitch: 62, velocity: 90 }]]);
}

// ── noteCells: 3 steps held → anchor + 2 ties ───────────────────────────
{
  const cells = noteCells(0, 750, 0, 0.25, STEPS, 64, 110); // 3 steps exactly
  assert.equal(cells.length, 3);
  assert.deepEqual(cells[0], [0, { pitch: 64, velocity: 110 }]);
  assert.deepEqual(cells[1], [1, { pitch: 64, velocity: 110, extend: 2 }]);
  assert.deepEqual(cells[2], [2, { pitch: 64, velocity: 110, extend: 2 }]);
}

// ── noteCells: quantized onset anchors, not raw time ────────────────────
{
  // onset 130 ms → step 1; held 620 ms → lenSteps = round(2.48) = 2
  const cells = noteCells(130, 750, 0, 0.25, STEPS, 65, 100);
  assert.deepEqual(cells.map(([i]) => i), [1, 2]);
  assert.equal(cells[0][1].extend, undefined); // anchor has no extend
  assert.equal(cells[1][1].extend, 2);
}

// ── noteCells: tie chain clamps at segment end ──────────────────────────
{
  // onset step 14, held 8 steps → would run past step 15; clamp to last step
  const cells = noteCells(14 * 250, 22 * 250, 0, 0.25, STEPS, 67, 100);
  assert.deepEqual(cells.map(([i]) => i), [14, 15]);
  assert.equal(cells[1][1].extend, 2);
}

// ── noteCells: onset past the end → [] ──────────────────────────────────
{
  assert.deepEqual(noteCells(16 * 250, 18 * 250, 0, 0.25, STEPS, 60, 100), []);
}

console.log('recorder.test.js: all assertions passed');
