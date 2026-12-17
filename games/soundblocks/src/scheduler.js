// SoundBlocks — lookahead transport: song → engine note events.
// 25 ms timer, 100 ms scheduling horizon. Sample-accurate delivery is the
// engine's job (SpessaSynth SynthMethodOptions.time); this file only decides
// WHICH events exist and WHEN (absolute engine.now()-timebase seconds).
//
// Step-cursor scheduling: each tick only enqueues steps whose start time
// lands inside the horizon, re-reading getSong() every tick, so mid-playback
// cell/track edits sound within ≤HORIZON. Tempo is still re-read at pass
// boundaries only (a step grid must not shift under an in-flight pass).
// ponytail: getSong() may be swapped mid-play (undo/load). A shorter segment
// list makes the cursor run off the end, which stops playback cleanly; a full
// song swap under a running transport is main.js's problem (stop, swap, play).

import { STEPS_PER_MEASURE, runLengthAt, effSound } from './model.js';
import { MIDI_DRUM_CHANNEL } from '../vendor/spessasynth/core/index.js';

export const TICK_MS = 25;      // timer interval
export const HORIZON_S = 0.1;   // schedule everything within this window

/** Dynamics ramps: velocity multipliers for the 4-note window that starts
 *  on a ramped note (the ramped note + the next 3 notes of that channel). */
const RAMP_MULT = { 1: [0.25, 0.5, 0.75, 1], 2: [1, 0.75, 0.5, 0.25] };

const clamp127 = (v) => Math.min(127, Math.max(1, Math.round(v)));

/** Per-section tempo override; undefined/0/non-positive → song.tempo. */
const segTempo = (song, seg) => (seg && seg.tempo > 0 ? seg.tempo : song.tempo);

/** Pure channel assignment: drums → 9; melodic → track index skipping 9. */
export function channelFor(index, track) {
  if (track.sound.kind === 'drum') return MIDI_DRUM_CHANNEL;
  return index < MIDI_DRUM_CHANNEL ? index : index + 1;
}

/**
 * @param {{ getSong: () => object, engine: object }} deps
 * @returns {{ play(from?: {segId: string, step: number}): void,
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
  const rampWindow = new Map(); // channel → {kind: 1|2, n} — open 4-note dynamics ramp
  let lastSong = null; // song identity: undo/swap clears ramp windows

  const stepDur = (tempo) => 60 / tempo / 2;

  function passDur(cur) {
    const seg = getSong().segments[cur.segIdx];
    return seg.measures * STEPS_PER_MEASURE * stepDur(cur.tempo);
  }

  /** Advance a cursor to the next pass; tempo re-read at every boundary.
   *  Past the last segment the song wraps (whole-song auto-loop). */
  function advance(cur) {
    cur.passStart += passDur(cur);
    cur.passIndex += 1;
    const song = getSong();
    const seg = song.segments[cur.segIdx];
    if (cur.passIndex >= (seg.loop ? Infinity : seg.repeat)) {
      cur.passIndex = 0;
      cur.segIdx += 1;
      if (cur.segIdx >= song.segments.length) cur.segIdx = 0; // auto-loop
    }
    cur.tempo = segTempo(song, song.segments[cur.segIdx]);
    cur.runUntil = null; // legato runs never cross a pass boundary
  }

  function scheduleStep(cur) {
    const song = getSong();
    const seg = song.segments[cur.segIdx];
    const sd = stepDur(cur.tempo);
    const startSec = cur.passStart + cur.stepIndex * sd;
    const anySolo = song.tracks.some((t) => t.solo);
    song.tracks.forEach((track, i) => {
      if (track.mute || (anySolo && !track.solo)) return;
      if (seg.hiddenTracks?.includes(track.id)) return; // hidden in this section
      const sound = effSound(seg, track);
      const channel = channelFor(i, { sound });
      const melodic = sound.kind !== 'drum';
      if (melodic && cur.runUntil && cur.stepIndex < (cur.runUntil.get(channel) || 0)) return;
      // Program every melodic step: the engine dedupes per channel, so the
      // repeats are free and mid-pass instrument edits take effect within
      // the 100 ms horizon (play-from mid-pass gets its first-pass program).
      if (melodic) engine.scheduleNote({ channel, program: sound.program, bank: sound.bank, startSec });
      const clip = track.clips[seg.id] || [];
      const cell = clip[cur.stepIndex];
      if (!cell) return;
      if (cell.extend === 2) return; // tie: held by the previous note's lookahead
      // A ramped note opens a 4-note window on its channel; every note in
      // the window takes the position's multiplier (gaps don't advance it).
      if (cell.ramp === 1 || cell.ramp === 2) {
        rampWindow.set(channel, { kind: cell.ramp, n: 0 });
      }
      let velocity = cell.velocity;
      const win = rampWindow.get(channel);
      if (win) {
        velocity = clamp127(velocity * RAMP_MULT[win.kind][Math.min(win.n, 3)]);
        win.n += 1;
        if (win.n >= 4) rampWindow.delete(channel);
      }
      // Legato: consecutive same-pitch cells merge into ONE note spanning
      // the run (playback only — exportMidi keeps per-cell notes). Drums stay
      // per-hit transients: a merged drum "run" would lose every attack.
      const run = melodic ? runLengthAt(clip, cur.stepIndex) : 1;
      let durSteps = run; // ties after the run hold this note through them
      for (let t = cur.stepIndex + run; clip[t]?.extend === 2; t += 1) durSteps += 1;
      const durationSec = durSteps > 1 ? sd * durSteps : (melodic ? sd * 0.9 : sd);
      engine.scheduleNote({
        channel, pitch: cell.pitch, velocity, startSec, durationSec,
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
      advance(cur); // pass boundary: loop/repeat + tempo re-read
      steps = getSong().segments[cur.segIdx].measures * STEPS_PER_MEASURE;
    }
  }

  function tick() {
    if (!playing) return;
    const song = getSong();
    if (song !== lastSong) {
      lastSong = song;
      rampWindow.clear();
      if (live) live.runUntil = null;
      if (sched) sched.runUntil = null;
    }
    const now = engine.now();
    while (live && live.segIdx < song.segments.length && now >= live.passStart + passDur(live)) {
      advance(live);
    }
    if (live && live.segIdx >= song.segments.length) { // song played out
      stop();
      return;
    }
    while (sched && sched.segIdx < song.segments.length) {
      const stepStart = sched.passStart + sched.stepIndex * stepDur(sched.tempo);
      if (stepStart >= now + HORIZON_S) break;
      scheduleStep(sched); advanceStep(sched);
    }
  }

  function stop() {
    // Instant silence: kill ringing voices and the (≤HORIZON) queued tail.
    engine.stopAll?.(); // main.js's boot-failure shim has no stopAll
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    rampWindow.clear();
    playing = false;
    live = sched = null;
  }

  /** play({segId, step}) starts at that segment/step; no arg = beginning. */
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
    playing = true;
    const tempo = segTempo(song, song.segments[segIdx]);
    // passStart back-dates so position() reports stepIndex at t=now.
    const passStart = engine.now() - stepIndex * stepDur(tempo);
    const cursor = () => ({ segIdx, passIndex: 0, stepIndex, passStart, tempo, runUntil: null });
    rampWindow.clear();
    lastSong = song;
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
      const sd = stepDur(live.tempo);
      const steps = seg.measures * STEPS_PER_MEASURE;
      const index = Math.min(steps - 1, Math.max(0, Math.floor((engine.now() - live.passStart) / sd)));
      return { segmentId: seg.id, index, passIndex: live.passIndex, segmentCount: song.segments.length };
    },
    channelFor,
  };
}
