// SoundBlocks — lookahead transport: song → engine note events.
// 25 ms timer, 100 ms scheduling horizon. Sample-accurate delivery is the
// engine's job (SpessaSynth SynthMethodOptions.time); this file only decides
// WHICH events exist and WHEN (absolute engine.now()-timebase seconds).
//
// Step-cursor scheduling: each tick only enqueues steps whose start time
// lands inside the horizon, re-reading getSong() every tick, so mid-playback
// cell/track edits sound within ≤HORIZON. Tempo is still re-read at pass
// boundaries only (a step grid must not shift under an in-flight pass).
//
// Play scope: 'segment' (default) plays one segment honoring its repeat/loop
// then stops; 'song' walks every segment in order, then stops at the end.
// ponytail: getSong() may be swapped mid-play (undo/load). A different
// segment count makes the cursor run off the end, which stops playback
// cleanly; a full song swap under a running transport is main.js's problem
// (stop, swap, play).

import {
  STEPS_PER_MEASURE, runLengthAt, rampAnchorAt, RAMP_WINDOW, stepSeconds,
} from './model.js';
import { MIDI_DRUM_CHANNEL } from '../vendor/spessasynth/core/index.js';

export const TICK_MS = 25;      // timer interval
export const HORIZON_S = 0.1;   // schedule everything within this window

/** Dynamics ramps: velocity multipliers shaping the anchor note's own voice
 *  across its RAMP_WINDOW steps (round-7 semantics: window cells are
 *  consumed; the anchor sustains with these velocities, one per step). */
const RAMP_MULT = { 1: [0.25, 0.5, 0.75, 1], 2: [1, 0.75, 0.5, 0.25] };

const clamp127 = (v) => Math.min(127, Math.max(1, Math.round(v)));

/** Pure channel assignment: drums → 9; melodic → track index skipping 9. */
export function channelFor(index, track) {
  if (track.sound.kind === 'drum') return MIDI_DRUM_CHANNEL;
  return index < MIDI_DRUM_CHANNEL ? index : index + 1;
}

/**
 * @param {{ getSong: () => object, engine: object }} deps
 * @returns {{ play(from?: {segId?: string, step?: number,
 *                          scope?: 'segment'|'song'}): void,
 *             stop(): void, isPlaying: boolean,
 *             position(): null | { segmentId: string, index: number,
 *                                  passIndex: number, segmentCount: number },
 *             channelFor(index: number, track: object): number }}
 */
export function createTransport({ getSong, engine }) {
  let playing = false;
  let timer = null;
  let live = null;   // cursor: the pass currently sounding (drives position())
  let sched = null;  // cursor: next STEP to schedule (runs ahead by HORIZON)
  let scope = 'segment';

  /** Step clock frozen per pass: tempo is re-read at boundaries only, so a
   *  mid-pass tempo edit never shifts the in-flight step grid. */
  const stepDur = (seg) => stepSeconds(seg);

  function passDur(cur) {
    const seg = getSong().segments[cur.segIdx];
    return seg.measures * STEPS_PER_MEASURE * cur.sd;
  }

  /** Advance a cursor to the next pass; tempo re-read at every boundary.
   *  Sets cur.done when this scope has played out (segment: repeat done;
   *  song: past the last segment). Loop segments never finish. */
  function advance(cur) {
    cur.passStart += passDur(cur);
    cur.passIndex += 1;
    const song = getSong();
    const seg = song.segments[cur.segIdx];
    if (cur.passIndex >= (seg.loop ? Infinity : seg.repeat)) {
      cur.passIndex = 0;
      if (scope === 'song') {
        cur.segIdx += 1;
        if (cur.segIdx >= song.segments.length) { cur.done = true; return; }
      } else {
        cur.done = true; // single-segment scope: repeats exhausted
        return;
      }
    }
    cur.sd = stepDur(getSong().segments[cur.segIdx]);
    cur.runUntil = null; // legato runs never cross a pass boundary
  }

  function scheduleStep(cur) {
    const song = getSong();
    const seg = song.segments[cur.segIdx];
    const sd = cur.sd;
    // swing: odd (offbeat) eighth steps start late by swing×½×step (spec:
    // 0..0.7). Notes and the playhead (position() inverts this) share it.
    const swing = (seg.swing || 0) * 0.5;
    const startSec = cur.passStart + (cur.stepIndex + (cur.stepIndex % 2 === 1 ? swing : 0)) * sd;
    const anySolo = seg.tracks.some((t) => t.solo);
    seg.tracks.forEach((track, i) => {
      if (track.mute || (anySolo && !track.solo)) return;
      const sound = track.sound;
      const channel = channelFor(i, { sound });
      const melodic = sound.kind !== 'drum';
      if (melodic && cur.runUntil && cur.stepIndex < (cur.runUntil.get(channel) || 0)) return;
      // Program every melodic step: the engine dedupes per channel, so the
      // repeats are free and mid-pass instrument edits take effect within
      // the 100 ms horizon (play-from mid-pass gets its first-pass program).
      if (melodic) engine.scheduleNote({ channel, program: sound.program, bank: sound.bank, startSec });
      const clip = track.clip || [];
      const cell = clip[cur.stepIndex];
      if (!cell) return;
      if (rampAnchorAt(clip, cur.stepIndex) !== -1) return; // consumed by a ramp window
      if (cell.extend === 2) return; // tie: held by the previous note's lookahead
      // Ramped anchor: ONE voice sustaining across its RAMP_WINDOW steps,
      // one note per step at the ramp velocity (the painted window cells
      // above are consumed and stay silent).
      if (cell.ramp === 1 || cell.ramp === 2) {
        const mult = RAMP_MULT[cell.ramp];
        for (let k = 0; k < RAMP_WINDOW; k += 1) {
          engine.scheduleNote({
            channel, pitch: cell.pitch,
            velocity: clamp127(cell.velocity * mult[k]),
            startSec: startSec + k * sd, durationSec: sd,
          });
        }
        return;
      }
      // Legato: consecutive same-pitch cells merge into ONE note spanning
      // the run (playback only). Drums stay per-hit transients: a merged
      // drum "run" would lose every attack.
      const run = melodic ? runLengthAt(clip, cur.stepIndex) : 1;
      let durSteps = run; // ties after the run hold this note through them
      for (let t = cur.stepIndex + run; clip[t]?.extend === 2; t += 1) durSteps += 1;
      const durationSec = durSteps > 1 ? sd * durSteps : (melodic ? sd * 0.9 : sd);
      engine.scheduleNote({
        channel, pitch: cell.pitch, velocity: cell.velocity, startSec, durationSec,
      });
      if (melodic && durSteps > 1) (cur.runUntil ??= new Map()).set(channel, cur.stepIndex + durSteps);
    });
    return 1;
  }

  function advanceStep(cur) {
    cur.stepIndex += 1;
    let steps = getSong().segments[cur.segIdx].measures * STEPS_PER_MEASURE;
    while (cur.stepIndex >= steps) {
      cur.stepIndex -= steps;
      advance(cur); // pass boundary: loop/repeat + scope end + tempo re-read
      if (cur.done) return;
      steps = getSong().segments[cur.segIdx].measures * STEPS_PER_MEASURE;
    }
  }

  function tick() {
    if (!playing) return;
    const song = getSong();
    const now = engine.now();
    // Audible clock: audio scheduled at T reaches the speakers outputLatency
    // later, so the live cursor (what the user SEES) runs on now - latency.
    const heard = now - (engine.outputLatency ?? 0);
    if (live && live.segIdx < song.segments.length
        && heard >= live.passStart + passDur(live)) {
      advance(live);
    }
    if (live && (live.done || live.segIdx >= song.segments.length)) {
      stop(); // scope played out (or segment deleted under a running transport)
      return;
    }
    while (sched && !sched.done && sched.segIdx < song.segments.length) {
      const stepStart = sched.passStart + sched.stepIndex * sched.sd;
      if (stepStart >= now + HORIZON_S) break;
      scheduleStep(sched);
      advanceStep(sched);
    }
  }

  function stop() {
    // Instant silence: kill ringing voices and the (≤HORIZON) queued tail.
    engine.stopAll?.(); // main.js's boot-failure shim has no stopAll
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    playing = false;
    live = sched = null;
  }

  /** play({segId, step, scope}) — segId/step pick the start point (default:
   *  song beginning); scope: 'segment' (default) or 'song'. */
  function play(from) {
    if (playing) return;
    const song = getSong();
    if (!song.segments.length) return;
    let segIdx = 0;
    let stepIndex = 0;
    if (from && typeof from.segId === 'string') {
      const i = song.segments.findIndex((s) => s.id === from.segId);
      if (i !== -1) {
        segIdx = i;
        const steps = song.segments[i].measures * STEPS_PER_MEASURE;
        stepIndex = Math.min(steps - 1, Math.max(0, Math.round(Number(from.step)) || 0));
      }
    }
    scope = from?.scope === 'song' ? 'song' : 'segment';
    playing = true;
    const seg = song.segments[segIdx];
    const sd = stepDur(seg);
    // passStart back-dates so position() reports stepIndex at t=now.
    const passStart = engine.now() - stepIndex * sd;
    const cursor = () => ({ segIdx, passIndex: 0, stepIndex, passStart, sd, done: false, runUntil: null });
    live = cursor();
    sched = cursor();
    timer = setInterval(tick, TICK_MS);
    tick(); // schedule the first horizon window immediately
  }

  return {
    play,
    stop,
    get isPlaying() { return playing; },
    position() {
      if (!playing || !live) return null;
      const song = getSong();
      const seg = song.segments[live.segIdx];
      if (!seg) return null; // segment deleted under a running transport
      const steps = seg.measures * STEPS_PER_MEASURE;
      // same audible clock as tick(): the highlight matches the HEARD audio,
      // not the scheduling clock (fake engines without outputLatency → 0)
      const dt = (engine.now() - (engine.outputLatency ?? 0)) - live.passStart;
      // swing boundary check mirrors scheduleStep(): floor(dt/sd) is the
      // played step only once its (possibly delayed) start has passed
      const sw = (seg.swing || 0) * 0.5;
      let j = Math.floor(dt / live.sd);
      if (j % 2 === 1 && dt < (j + sw) * live.sd) j -= 1;
      const index = Math.min(steps - 1, Math.max(0, j));
      return { segmentId: seg.id, index, passIndex: live.passIndex, segmentCount: song.segments.length };
    },
    channelFor,
  };
}
