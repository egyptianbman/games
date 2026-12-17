// SoundBlocks scheduler tests — plain script, throws on failure.
// Run via eval JS kernel (Bun):
//   await import('/home/beshoy/junk/games/games/soundblocks/tests/scheduler.test.js')
// No WebAudio here: the engine is a fake that records scheduleNote events.

import { strict as assert } from 'node:assert';
import { createTransport, channelFor } from '../src/scheduler.js';
import {
  createSong, addTrack, setCell, setSegmentRepeat, setSegmentLoop,
  insertSegment, STEPS_PER_MEASURE, setSegSound, setSegHidden,
} from '../src/model.js';

function fakeEngine() {
  const events = [];
  let now = 0;
  return {
    events,
    stopAllCalls: 0,
    now: () => now,
    advance(dt) { now += dt; },
    scheduleNote(ev) { events.push(ev); },
    stopAll() { this.stopAllCalls++; },
  };
}

// Run fn with setInterval/clearInterval captured so tests drive ticks manually.
function withFakeTimers(fn) {
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  let captured = null;
  globalThis.setInterval = (f) => { captured = f; return 1; };
  globalThis.clearInterval = () => { captured = null; };
  try {
    fn(() => { if (captured) captured(); });
  } finally {
    globalThis.setInterval = realSet;
    globalThis.clearInterval = realClear;
  }
}

function fixture({ tempo = 120, segments = 1, tracks = [] } = {}) {
  const song = createSong({ tempo });
  for (let i = 1; i < segments; i++) insertSegment(song);
  for (const t of tracks) {
    const track = addTrack(song, t.kind === 'drum'
      ? { kind: 'drum', gmKey: t.gmKey }
      : { kind: 'gm', program: t.program });
    for (const seg of song.segments) {
      for (const [idx, [pitch, velocity]] of Object.entries(t.cells || {})) {
        setCell(song, track.id, seg.id, Number(idx), { pitch, velocity });
      }
    }
  }
  return song;
}

const notesOf = (events) => events.filter((e) => e.pitch !== undefined);
const programOf = (events) => events.filter((e) => e.pitch === undefined);

// ── 1. tempo math + cumulative start times across segments ──────────────
withFakeTimers((tick) => {
  const song = fixture({
    tempo: 120, segments: 2,
    tracks: [{ kind: 'gm', program: 5, cells: { 0: [60, 100], 8: [62, 100] } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  assert.equal(tr.isPlaying, true);
  // 120 bpm → step = 60/120/2 = 0.25 s; only steps inside the 0.1 s horizon
  // are enqueued per tick — step 0 at play, step 8 (2.0 s) once it is near.
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0]);
  assert.equal(programOf(engine.events).length, 1);
  assert.equal(programOf(engine.events)[0].program, 5);
  assert.equal(programOf(engine.events)[0].channel, 0);
  engine.advance(1.95);
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 2.0]);
  assert.deepEqual(notesOf(engine.events).map((e) => e.channel), [0, 0]);
  assert.deepEqual(notesOf(engine.events).map((e) => e.durationSec), [0.225, 0.225]); // 0.9 × step
  // next segment: cumulative from 8 s, its own pass-start program change
  engine.advance(6.1); // now 8.05
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 2.0, 8.0]);
  assert.ok(programOf(engine.events).every((e) => e.program === 5),
    'program events carry the song program (engine dedupes per channel)');
  tr.stop();
  assert.equal(tr.isPlaying, false);
  assert.equal(tr.position(), null);
});

// ── 2. repeat expansion + whole-song auto-loop at the end ──────────────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  setSegmentRepeat(song, song.segments[0].id, 3);
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  const starts = () => notesOf(engine.events).map((e) => e.startSec);
  assert.deepEqual(starts(), [0]);
  engine.advance(8.05);
  tick();
  assert.deepEqual(starts(), [0, 8]);
  engine.advance(8);
  tick();
  assert.deepEqual(starts(), [0, 8, 16]);
  engine.advance(8);
  tick(); // song end → wraps to segment 0 pass 0, keeps playing
  assert.equal(tr.isPlaying, true);
  assert.equal(engine.stopAllCalls, 0);
  assert.deepEqual(starts(), [0, 8, 16, 24]);
  const pos = tr.position();
  assert.equal(pos.segmentId, song.segments[0].id);
  assert.equal(pos.passIndex, 0);
  tr.stop();
});

// ── 3. loop segment continues past its end until stop() ─────────────────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  setSegmentLoop(song, song.segments[0].id, true);
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(8.05);
  tick();
  engine.advance(8);
  tick();
  engine.advance(8);
  tick();
  engine.advance(8);
  tick();
  assert.equal(tr.isPlaying, true); // loops forever until stopped
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 8, 16, 24, 32]);
  const pos = tr.position();
  assert.equal(pos.segmentId, song.segments[0].id);
  assert.equal(pos.passIndex, 4); // 5th pass in flight
  tr.stop();
  assert.equal(tr.isPlaying, false);
  engine.advance(8.05);
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 8, 16, 24, 32]); // nothing new
});

// ── 4. solo/mute filtering + drum channel ───────────────────────────────
withFakeTimers(() => {
  const song = fixture({
    tracks: [
      { kind: 'gm', program: 0, cells: { 0: [60, 100] } },   // track 0 → ch 0
      { kind: 'gm', program: 1, cells: { 0: [64, 100] } },   // track 1 → ch 1
      { kind: 'drum', gmKey: 36, cells: { 0: [36, 127] } },  // track 2 → ch 9
    ],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });

  // any solo → only soloed tracks play
  song.tracks[1].solo = true;
  tr.play();
  assert.deepEqual(notesOf(engine.events).map((e) => e.channel), [1]);
  assert.deepEqual(notesOf(engine.events).map((e) => e.durationSec), [0.225]);
  tr.stop();
  engine.events.length = 0;

  // mute silences regardless of solo state
  song.tracks[1].solo = false;
  song.tracks[0].mute = true;
  tr.play();
  assert.deepEqual(notesOf(engine.events).map((e) => e.channel), [1, 9]);
  // melodic 0.9 × step; drums full step
  assert.deepEqual(notesOf(engine.events).map((e) => e.durationSec), [0.225, 0.25]);
  // drum rows carry no program change
  assert.deepEqual(programOf(engine.events).map((e) => e.channel), [1]);
  tr.stop();
});

// ── 5. channelFor mapping ────────────────────────────────────────────────
{
  const melodic = { sound: { kind: 'gm', program: 0 } };
  const drums = { sound: { kind: 'drum', gmKey: 36 } };
  assert.equal(channelFor(0, melodic), 0);
  assert.equal(channelFor(8, melodic), 8);
  assert.equal(channelFor(9, melodic), 10); // skip 9
  assert.equal(channelFor(14, melodic), 15);
  assert.equal(channelFor(9, drums), 9);
  assert.equal(channelFor(0, drums), 9);
  assert.equal(STEPS_PER_MEASURE, 8);
}

// ── 6. position() progression across segment boundary ───────────────────
withFakeTimers((tick) => {
  const song = fixture({
    segments: 2,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  assert.deepEqual(tr.position(), {
    segmentId: song.segments[0].id, index: 0, passIndex: 0, segmentCount: 2,
  });
  engine.advance(3.0);
  assert.equal(tr.position().index, 12); // 3.0 / 0.25
  engine.advance(5.05);
  tick(); // now 8.05 → second segment
  assert.deepEqual(tr.position(), {
    segmentId: song.segments[1].id, index: 0, passIndex: 0, segmentCount: 2,
  });
  tr.stop();
  assert.equal(tr.position(), null);
});


// ── 7. mid-playback cell edit sounds without a new play() ───────────────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: {} }] });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  assert.deepEqual(notesOf(engine.events), []);
  engine.advance(0.5);
  tick();
  // edit lands while the pass is already in flight
  setCell(song, song.tracks[0].id, song.segments[0].id, 8, { pitch: 72, velocity: 110 });
  engine.advance(1.5); // now 2.0 → step 8 inside the horizon
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.pitch]), [[2.0, 72]]);
  tr.stop();
});

// ── 8. stop() panics the engine and nothing is enqueued afterwards ──────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(0.5);
  tick();
  const before = engine.events.length;
  tr.stop();
  assert.equal(engine.stopAllCalls, 1);
  assert.equal(tr.isPlaying, false);
  engine.advance(10);
  tick(); // timer cleared; playing=false short-circuits
  assert.equal(engine.events.length, before);
  assert.equal(engine.stopAllCalls, 1);
});

// ── 9. tempo re-read at pass boundary; program change once per pass ─────
withFakeTimers((tick) => {
  const song = fixture({
    tempo: 120,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [62, 100] } }],
  });
  setSegmentRepeat(song, song.segments[0].id, 2);
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(8.01);
  song.tempo = 240; // next pass runs at 0.125 s steps
  tick();
  engine.advance(0.13); // now 8.14
  tick();
  // step 1's note (0.25 s) is enqueued during the catch-up tick at 8.01
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 0.25, 8, 8.125]);
  // program events fire per melodic step (engine dedupes per channel);
  // each pass must still open with one at its first step
  const passStarts = programOf(engine.events).map((e) => e.startSec);
  assert.ok(passStarts.includes(0) && passStarts.includes(8),
    'each pass begins with a program change');
  tr.stop();
});

// ── 10. whole-song auto-loop wraps across the end (no stop, no panic) ──
withFakeTimers((tick) => {
  const song = fixture({
    segments: 2,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(8.05);
  tick();
  engine.advance(8.05);
  tick(); // past the last segment → wraps to segment 0
  assert.equal(tr.isPlaying, true);
  assert.equal(engine.stopAllCalls, 0);
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 8, 16]);
  const pos = tr.position();
  assert.equal(pos.segmentId, song.segments[0].id);
  assert.equal(pos.passIndex, 0);
  assert.equal(pos.index, 0); // playhead continuous across the wrap
  tr.stop();
  assert.equal(engine.stopAllCalls, 1); // stop() still panics the engine
});


// ── 11. per-section tempo: override + explicit inherit (0) ─────────────
withFakeTimers((tick) => {
  const song = fixture({
    tempo: 120, segments: 3,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [62, 100] } }],
  });
  song.segments[1].tempo = 0; // explicit inherit → song tempo
  song.segments[2].tempo = 240; // override → 0.125 s steps
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(8.05);
  tick();
  engine.advance(8.05);
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.durationSec]),
    [[0, 0.225], [0.25, 0.225], // seg 1 @ 120
      [8, 0.225], [8.25, 0.225], // seg 2 inherits 120
      [16, 0.1125], [16.125, 0.1125]]); // seg 3 @ 240
  tr.stop();
});

// ── 12. play({segId, step}) starts at that segment/step ────────────────
withFakeTimers(() => {
  const song = fixture({
    segments: 3,
    tracks: [{ kind: 'gm', program: 0, cells: { 4: [67, 100] } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play({ segId: song.segments[1].id, step: 4 });
  assert.deepEqual(tr.position(), {
    segmentId: song.segments[1].id, index: 4, passIndex: 0, segmentCount: 3,
  });
  // passStart back-dates so the step-4 note sounds at "now"
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.pitch]), [[0, 67]]);
  tr.stop();
  // unknown segId → falls back to the beginning
  tr.play({ segId: 'ghost', step: 10 });
  assert.equal(tr.position().segmentId, song.segments[0].id);
  assert.equal(tr.position().index, 0);
  tr.stop();
  // no arg → beginning, as before
  tr.play();
  assert.equal(tr.position().index, 0);
  tr.stop();
});

// ── 13. legato: consecutive same-pitch cells merge into ONE note ───────
withFakeTimers((tick) => {
  const song = fixture({
    tracks: [{ kind: 'gm', program: 0, cells: {
      0: [60, 100], 1: [60, 100], 2: [60, 100], 3: [64, 100],
    } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(0.9);
  tick();
  // run of 3 → single note at step 0 lasting 3 steps (0.75 s); next cell at 0.75
  assert.deepEqual(
    notesOf(engine.events).map((e) => [e.startSec, e.pitch, e.durationSec]),
    [[0, 60, 0.75], [0.75, 64, 0.225]],
  );
  tr.stop();
});

// ── 14. dynamics ramps: 4-note window, both directions, boundaries ─────
{
  const rampSong = (rampStep, ramp, nNotes) => {
    const cells = {};
    for (let i = 0; i < nNotes; i += 1) cells[i] = [60 + i, 100];
    const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells }] });
    const clip = song.tracks[0].clips[song.segments[0].id];
    clip[rampStep] = { ...clip[rampStep], ramp };
    return song;
  };
  const runVelocities = (song) => {
    const engine = fakeEngine();
    let tickFn;
    const realSet = globalThis.setInterval;
    const realClear = globalThis.clearInterval;
    globalThis.setInterval = (f) => { tickFn = f; return 1; };
    globalThis.clearInterval = () => { tickFn = null; };
    const tr = createTransport({ getSong: () => song, engine });
    try {
      tr.play();
      for (let i = 0; i < 10; i += 1) { engine.advance(0.26); if (tickFn) tickFn(); }
    } finally {
      globalThis.setInterval = realSet;
      globalThis.clearInterval = realClear;
      tr.stop();
    }
    return notesOf(engine.events).map((e) => e.velocity);
  };

  // crescendo: [0.25, 0.5, 0.75, 1] over the 4-note window
  assert.deepEqual(runVelocities(rampSong(0, 1, 4)), [25, 50, 75, 100]);
  // decrescendo: [1, 0.75, 0.5, 0.25]
  assert.deepEqual(runVelocities(rampSong(0, 2, 4)), [100, 75, 50, 25]);
  // window boundary: 5th note is OUTSIDE the window (raw velocity)
  assert.deepEqual(runVelocities(rampSong(0, 1, 5)), [25, 50, 75, 100, 100]);
  // ramp mid-clip: notes before it are untouched
  assert.deepEqual(runVelocities(rampSong(1, 2, 4)), [100, 100, 75, 50]);
  // gaps don't advance the window: ramp @0, empty 1-2, notes 3,4,5
  {
    const cells = { 0: [60, 100], 3: [62, 100], 4: [64, 100], 5: [65, 100] };
    const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells }] });
    const clip = song.tracks[0].clips[song.segments[0].id];
    clip[0] = { ...clip[0], ramp: 1 };
    assert.deepEqual(runVelocities(song), [25, 50, 75, 100]);
  }
  // clamp to 1..127
  {
    const song = rampSong(0, 2, 4);
    const clip = song.tracks[0].clips[song.segments[0].id];
    for (const c of clip) if (c) c.velocity = 4;
    assert.deepEqual(runVelocities(song), [4, 3, 2, 1]);
  }
}

// ── 15. per-section: hidden tracks + sound overrides ────────────────────
withFakeTimers((tick) => {
  const song = fixture({
    tempo: 120, segments: 2,
    tracks: [
      { kind: 'gm', program: 5, cells: { 0: [60, 100] } },
      { kind: 'drum', gmKey: 36, cells: { 0: [36, 100] } },
    ],
  });
  const [segA, segB] = song.segments;
  const [t1, t2] = song.tracks;
  setSegHidden(song, segA.id, t2.id, true); // drum hidden in segment A only
  setSegSound(song, segB.id, t1.id, { kind: 'gm', program: 40 }); // override in segment B

  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  // segment A (0–8 s): melody with GLOBAL program 5, no drum
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.channel, e.pitch]), [[0, 0, 60]]);
  assert.deepEqual(programOf(engine.events).map((e) => e.program), [5]);
  engine.advance(8.0); // cross into segment B (4 measures × 8 steps × 0.25 s)
  tick();
  // segment B: override program 40, drum audible again
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.channel, e.pitch]),
    [[0, 0, 60], [8, 0, 60], [8, 9, 36]]);
  const progs = programOf(engine.events).map((e) => e.program);
  assert.ok(progs.slice(0, -1).every((p) => p === 5) && progs.at(-1) === 40,
    'segment B override takes over at its pass start');
  tr.stop();
});


// ── legato runs skip only their own channel: other tracks keep sounding ──
withFakeTimers((tick) => {
  const song = fixture({ tracks: [
    { kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [60, 100], 2: [60, 100] } },
    { kind: 'gm', program: 32, cells: { 1: [62, 100], 3: [64, 100] } },
  ] });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  engine.advance(0.25); tick();
  engine.advance(0.25); tick();
  engine.advance(0.25); tick();
  const pitches = notesOf(engine.events).map((e) => e.pitch);
  assert.ok(pitches.includes(60) && pitches.includes(62) && pitches.includes(64),
    'other tracks sound under a legato run on one track');
  assert.equal(pitches.filter((p) => p === 60).length, 1, 'the run still merges into one note');
  tr.stop();
});

// ── per-section drum override: melodic track gets the drum channel, no program ──
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [36, 100] } }] });
  setSegSound(song, song.segments[0].id, song.tracks[0].id, { kind: 'drum', gmKey: 36 });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  assert.equal(programOf(engine.events).length, 0, 'drum override sends no program change');
  assert.equal(notesOf(engine.events)[0].channel, 9, 'drum override routes to percussion channel');
  tr.stop();
});

// ── per-section melodic override on a drum track: own channel + program change ──
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'drum', gmKey: 38, cells: { 0: [60, 100] } }] });
  setSegSound(song, song.segments[0].id, song.tracks[0].id, { kind: 'gm', program: 40 });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  assert.equal(programOf(engine.events)[0].program, 40);
  assert.equal(notesOf(engine.events)[0].channel, 0, 'melodic override leaves channel 9');
  tr.stop();
});

// ── play from mid-pass: the first pass still gets its program change ──
withFakeTimers((tick) => {
  const song = fixture({ segments: 2, tracks: [{ kind: 'gm', program: 40, cells: { 2: [60, 100] } }] });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play({ segId: song.segments[1].id, step: 2 });
  tick();
  assert.equal(programOf(engine.events)[0].program, 40);
  tr.stop();
});

// ── song swap under a running transport (undo) clears open ramp windows ──
withFakeTimers((tick) => {
  let song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [62, 100], 2: [64, 100] } }] });
  setCell(song, song.tracks[0].id, song.segments[0].id, 0, { pitch: 60, velocity: 100, ramp: 1 });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  engine.advance(0.25); tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.velocity), [25, 50],
    'ramp window scales the first two notes');
  song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [62, 100], 2: [64, 100] } }] });
  engine.advance(0.25); tick();
  assert.equal(notesOf(engine.events)[2].velocity, 100, 'swapped song carries no stale ramp window');
  tr.stop();
});

// ── extend flags: break splits same-pitch cells, tie holds the previous note ──
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [60, 100], 2: [60, 100], 3: [60, 100] } }] });
  setCell(song, song.tracks[0].id, song.segments[0].id, 1, { pitch: 60, velocity: 100, extend: 1 });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  engine.advance(0.25); tick();
  engine.advance(0.25); tick();
  engine.advance(0.25); tick();
  // 0 standalone (break stops the merge), 1 standalone, 2-3 merged
  assert.equal(notesOf(engine.events).length, 3, 'break splits the run into 0 | 1 | 2-3');
  tr.stop();
});

withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [72, 100] } }] });
  setCell(song, song.tracks[0].id, song.segments[0].id, 1, { pitch: 72, velocity: 100, extend: 2 });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  engine.advance(0.25); tick(); // tie step: no trigger
  engine.advance(0.25); tick();
  const ns = notesOf(engine.events);
  assert.equal(ns.length, 1, 'a tie triggers no new note');
  assert.equal(ns[0].durationSec, 0.5, 'the tie holds the previous note through the step');
  tr.stop();
});

console.log('scheduler.test.js: all tests passed');

