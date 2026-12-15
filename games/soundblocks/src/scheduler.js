// SoundBlocks — lookahead transport: song → engine note events.
// 25 ms timer, 100 ms scheduling horizon. Sample-accurate delivery is the
// engine's job (SpessaSynth SynthMethodOptions.time); this file only decides
// WHICH events exist and WHEN (absolute engine.now()-timebase seconds).
//
// ponytail: channel map, tempo, solo/mute and track membership are rebuilt at
// each segment PASS boundary only — mid-pass edits (added/removed track,
// solo toggle) take effect on the next pass. Upgrading to per-tick rebuilds
// is possible but buys nothing at 100 ms lookahead.
// ponytail: getSong() may be swapped mid-play (undo/load). A shorter segment
// list makes the cursor run off the end, which stops playback cleanly; a full
// song swap under a running transport is main.js's problem (stop, swap, play).

import { STEPS_PER_MEASURE } from './model.js';
import { MIDI_DRUM_CHANNEL } from '../vendor/spessasynth/core/index.js';

export const TICK_MS = 25;      // timer interval
export const HORIZON_S = 0.1;   // schedule everything within this window

/** Pure channel assignment: drums → 9; melodic → track index skipping 9. */
export function channelFor(index, track) {
  if (track.sound.kind === 'drum') return MIDI_DRUM_CHANNEL;
  return index < MIDI_DRUM_CHANNEL ? index : index + 1;
}

/**
 * @param {{ getSong: () => object, engine: object }} deps
 * @returns {{ play(): void, stop(): void, isPlaying: boolean,
 *             position(): null | { segmentId: string, index: number,
 *                                  passIndex: number, segmentCount: number },
 *             channelFor(index: number, track: object): number }}
 */
export function createTransport({ getSong, engine }) {
  let playing = false;
  let timer = null;
  let live = null;   // cursor: the pass currently sounding (drives position())
  let sched = null;  // cursor: the next pass to schedule (runs ahead by HORIZON)

  const stepDur = (tempo) => 60 / tempo / 2;

  function passDur(cur) {
    const seg = getSong().segments[cur.segIdx];
    return seg.measures * STEPS_PER_MEASURE * stepDur(cur.tempo);
  }

  /** Advance a cursor to the next pass; tempo re-read at every boundary. */
  function advance(cur) {
    cur.passStart += passDur(cur);
    cur.passIndex += 1;
    const song = getSong();
    const seg = song.segments[cur.segIdx];
    if (cur.passIndex >= (seg.loop ? Infinity : seg.repeat)) {
      cur.passIndex = 0;
      cur.segIdx += 1;
    }
    cur.tempo = song.tempo;
  }

  function schedulePass(cur) {
    const song = getSong();
    const seg = song.segments[cur.segIdx];
    const sd = stepDur(cur.tempo);
    const steps = seg.measures * STEPS_PER_MEASURE;
    const anySolo = song.tracks.some((t) => t.solo);
    song.tracks.forEach((track, i) => {
      if (track.mute || (anySolo && !track.solo)) return;
      const channel = channelFor(i, track);
      const melodic = track.sound.kind !== 'drum';
      // Program change at every pass start — engine dedupes per channel.
      if (melodic) {
        engine.scheduleNote({ channel, program: track.sound.program, startSec: cur.passStart });
      }
      const clip = track.clips[seg.id] || [];
      const dur = melodic ? sd * 0.9 : sd;
      for (let s = 0; s < steps && s < clip.length; s++) {
        const cell = clip[s];
        if (!cell) continue;
        engine.scheduleNote({
          channel, pitch: cell.pitch, velocity: cell.velocity,
          startSec: cur.passStart + s * sd, durationSec: dur,
        });
      }
    });
  }

  function tick() {
    if (!playing) return;
    const song = getSong();
    const now = engine.now();
    while (live && live.segIdx < song.segments.length && now >= live.passStart + passDur(live)) {
      advance(live);
    }
    if (live && live.segIdx >= song.segments.length) { // song played out
      stop();
      return;
    }
    while (sched && sched.segIdx < song.segments.length && sched.passStart < now + HORIZON_S) {
      schedulePass(sched);
      advance(sched);
    }
  }

  function stop() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    playing = false;
    live = sched = null;
  }

  function play() {
    if (playing) return;
    const song = getSong();
    if (!song.segments.length) return;
    playing = true;
    const cursor = () => ({ segIdx: 0, passIndex: 0, passStart: engine.now(), tempo: song.tempo });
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
      const sd = stepDur(live.tempo);
      const steps = seg.measures * STEPS_PER_MEASURE;
      const index = Math.min(steps - 1, Math.max(0, Math.floor((engine.now() - live.passStart) / sd)));
      return { segmentId: seg.id, index, passIndex: live.passIndex, segmentCount: song.segments.length };
    },
    channelFor,
  };
}
