// SoundBlocks — pure live-recording quantization. No DOM, no timers, no
// globals: all functions take fabricated timestamps and are unit-testable.
// Model contract (model.js): a cell is { pitch, velocity, ramp?, extend? };
// extend 2 = tie (no new trigger; the previous note is held through the step).

/** Computer-keyboard piano: lowercase key char -> MIDI pitch (C4..F5). */
export const PC_KEYS = {
  a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67,
  y: 68, h: 69, u: 70, j: 71, k: 72, o: 73, l: 74, p: 75, ';': 76, "'": 77,
};

/**
 * Nearest grid step to an onset, clamped to [0, steps-1].
 * @returns {number} step index, or -1 when the onset lands at/past the
 *   segment end (nothing to write).
 */
export function quantizeStep(timeMs, originMs, stepSec, steps) {
  const n = Math.round((timeMs - originMs) / (stepSec * 1000));
  if (n >= steps) return -1; // past the end — drop the note
  return Math.max(0, n); // negative rel onsets clamp to step 0
}

/**
 * Cells for one held note: an anchor cell at the quantized onset plus
 * (lenSteps - 1) tie continuations { extend: 2 } up to steps-1.
 * @returns {Array<[index, cell]>} pairs — the index is the grid slot the
 *   caller writes with setCell. [] when the onset quantizes past the end.
 */
export function noteCells(onsetMs, offsetMs, originMs, stepSec, steps, pitch, velocity) {
  const anchor = quantizeStep(onsetMs, originMs, stepSec, steps);
  if (anchor === -1) return [];
  const lenSteps = Math.max(1, Math.round((offsetMs - onsetMs) / (stepSec * 1000)));
  const last = Math.min(anchor + lenSteps - 1, steps - 1); // clamp at segment end
  const cells = [];
  for (let i = anchor; i <= last; i += 1) {
    cells.push([i, i === anchor ? { pitch, velocity } : { pitch, velocity, extend: 2 }]);
  }
  return cells;
}
