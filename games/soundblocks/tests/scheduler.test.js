// SoundBlocks scheduler tests — plain script, throws on failure.
// No WebAudio here: the engine is a fake that records scheduleNote events.
// Model v2: tracks live inside segments; default play scope is ONE segment.

import { strict as assert } from 'node:assert';
import { createTransport, channelFor } from '../src/scheduler.js';
import {
  createSong, addTrack, setCell, setSegmentRepeat, setSegmentLoop,
  insertSegment, STEPS_PER_MEASURE,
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
    for (const seg of song.segments) {
      const track = addTrack(song, seg.id, t.kind === 'drum'
        ? { kind: 'drum', gmKey: t.gmKey }
        : { kind: 'gm', program: t.program });
      for (const [idx, [pitch, velocity]] of Object.entries(t.cells || {})) {
        setCell(song, seg.id, track.id, Number(idx), { pitch, velocity });
      }
    }
  }
  return song;
}

const notesOf = (events) => events.filter((e) => e.pitch !== undefined);
const programOf = (events) => events.filter((e) => e.pitch === undefined);

// ── 1. tempo math + step clock within a segment (default scope) ─────────
withFakeTimers((tick) => {
  const song = fixture({
    tempo: 120,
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
  // 2-measure segment @120 = 4 s: repeat 1 exhausted → playback ends
  engine.advance(2.05);
  tick();
  assert.equal(tr.isPlaying, false);
  assert.equal(engine.stopAllCalls, 1);
  assert.equal(tr.position(), null);
});

// ── 2. repeat expansion; segment scope stops after the last repeat ─────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  setSegmentRepeat(song, song.segments[0].id, 3);
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  const starts = () => notesOf(engine.events).map((e) => e.startSec);
  assert.deepEqual(starts(), [0]);
  engine.advance(4.05);
  tick();
  assert.deepEqual(starts(), [0, 4]);
  engine.advance(4);
  tick();
  assert.deepEqual(starts(), [0, 4, 8]);
  engine.advance(4);
  tick(); // 3rd pass done → segment scope ends
  assert.equal(tr.isPlaying, false);
  assert.deepEqual(starts(), [0, 4, 8]);
  tr.stop();
});

// ── 3. loop segment continues past its end until stop() ─────────────────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  setSegmentLoop(song, song.segments[0].id, true);
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  for (let i = 0; i < 4; i += 1) { engine.advance(4.05); tick(); }
  assert.equal(tr.isPlaying, true); // loops forever until stopped
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 4, 8, 12, 16]);
  const pos = tr.position();
  assert.equal(pos.segmentId, song.segments[0].id);
  assert.equal(pos.passIndex, 4); // 5th pass in flight
  tr.stop();
  assert.equal(tr.isPlaying, false);
  engine.advance(4.05);
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 4, 8, 12, 16]); // nothing new
});

// ── 4. solo/mute filtering + drum channel (per-segment tracks) ─────────
withFakeTimers(() => {
  const song = fixture({
    tracks: [
      { kind: 'gm', program: 0, cells: { 0: [60, 100] } },   // track 0 → ch 0
      { kind: 'gm', program: 1, cells: { 0: [64, 100] } },   // track 1 → ch 1
      { kind: 'drum', gmKey: 36, cells: { 0: [36, 127] } },  // track 2 → ch 9
    ],
  });
  const segId = song.segments[0].id;
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });

  // any solo → only soloed tracks play
  song.segments[0].tracks[1].solo = true;
  tr.play();
  assert.deepEqual(notesOf(engine.events).map((e) => e.channel), [1]);
  assert.deepEqual(notesOf(engine.events).map((e) => e.durationSec), [0.225]);
  tr.stop();
  engine.events.length = 0;

  // mute silences regardless of solo state
  song.segments[0].tracks[1].solo = false;
  song.segments[0].tracks[0].mute = true;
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

// ── 6. position() progression across segment boundary (song scope) ─────
withFakeTimers((tick) => {
  const song = fixture({
    segments: 2,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play({ scope: 'song' });
  assert.deepEqual(tr.position(), {
    segmentId: song.segments[0].id, index: 0, passIndex: 0, segmentCount: 2,
  });
  engine.advance(3.0);
  assert.equal(tr.position().index, 12); // 3.0 / 0.25
  engine.advance(1.05);
  tick(); // now 4.05 → second segment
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
  setCell(song, song.segments[0].id, song.segments[0].tracks[0].id, 8, { pitch: 72, velocity: 110 });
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
  engine.advance(4.01);
  song.segments[0].tempo = 240; // next pass runs at 0.125 s steps
  tick();
  engine.advance(0.13); // now 4.14
  tick();
  // step 1's note (0.25 s) is enqueued during the catch-up tick at 4.01
  // on the OLD step clock; the new pass uses the re-read tempo.
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 0.25, 4, 4.125]);
  // program events fire per melodic step (engine dedupes per channel);
  // each pass must still open with one at its first step
  const passStarts = programOf(engine.events).map((e) => e.startSec);
  assert.ok(passStarts.includes(0) && passStarts.includes(4),
    'each pass begins with a program change');
  tr.stop();
});

// ── 10. play-scope 'song' walks every segment, then stops ──────────────
withFakeTimers((tick) => {
  const song = fixture({
    segments: 2,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }],
  });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play({ scope: 'song' });
  engine.advance(4.05);
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 4]);
  assert.equal(tr.position().segmentId, song.segments[1].id);
  engine.advance(4.05);
  tick(); // song end → stops (no auto-wrap)
  assert.equal(tr.isPlaying, false);
  assert.equal(engine.stopAllCalls, 1);
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0, 4]);
});

// ── 11. per-section tempo: each segment's own tempo drives its clock ───
withFakeTimers((tick) => {
  const song = fixture({
    tempo: 120, segments: 3,
    tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }],
  });
  song.segments[2].tempo = 240; // override → 0.125 s steps
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play({ scope: 'song' });
  engine.advance(4.01);
  tick();
  engine.advance(4);
  tick();
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.durationSec]),
    [[0, 0.225], // seg 1 @ 120
      [4, 0.225], // seg 2 @ 120
      [8, 0.1125]]); // seg 3 @ 240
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

// ── 14. dynamics ramps: anchor sustains over RAMP_WINDOW, window consumed ─
{
  const rampSong = (rampStep, ramp, nNotes) => {
    const cells = {};
    for (let i = 0; i < nNotes; i += 1) cells[i] = [60 + i, 100];
    const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells }] });
    const seg = song.segments[0];
    const clip = seg.tracks[0].clip;
    setCell(song, seg.id, seg.tracks[0].id, rampStep, {
      pitch: clip[rampStep].pitch, velocity: clip[rampStep].velocity, ramp,
    });
    return song;
  };
  const runNotes = (song) => {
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
    return notesOf(engine.events).map((e) => [e.pitch, e.velocity, e.durationSec]);
  };

  // crescendo: anchor's voice, one note per window step [0.25, 0.5, 0.75, 1]
  assert.deepEqual(runNotes(rampSong(0, 1, 4)),
    [[60, 25, 0.25], [60, 50, 0.25], [60, 75, 0.25], [60, 100, 0.25]]);
  // decrescendo: [1, 0.75, 0.5, 0.25]
  assert.deepEqual(runNotes(rampSong(0, 2, 4)),
    [[60, 100, 0.25], [60, 75, 0.25], [60, 50, 0.25], [60, 25, 0.25]]);
  // consumed cells schedule NOTHING: ramp @0, painted cells 1-4 (different
  // pitches) and 5-6 stay silent for 1-4; 5 sounds normally afterwards.
  {
    const song = rampSong(0, 1, 5);
    const seg = song.segments[0];
    setCell(song, seg.id, seg.tracks[0].id, 5, { pitch: 70, velocity: 100 });
    const notes = runNotes(song).map(([p, v]) => [p, v]);
    assert.deepEqual(notes, [[60, 25], [60, 50], [60, 75], [60, 100], [70, 100]],
      'anchor window sounds; painted window cells stay silent; step 5 free');
  }
  // window boundary: step 4 is the LAST consumed cell, step 5 is free
  {
    const song = rampSong(0, 1, 4);
    const seg = song.segments[0];
    setCell(song, seg.id, seg.tracks[0].id, 4, { pitch: 71, velocity: 100 });
    const ns = runNotes(song);
    assert.ok(!ns.some(([p]) => p === 71), 'step 4 is inside the window — consumed');
  }
  // ramp mid-clip: cells before it are untouched
  assert.deepEqual(runNotes(rampSong(1, 2, 4)).map(([p, v]) => [p, v]),
    [[60, 100], [61, 100], [61, 75], [61, 50], [61, 25]]);
  // clamp to 1..127
  {
    const song = rampSong(0, 2, 4);
    const seg = song.segments[0];
    const clip = seg.tracks[0].clip;
    for (let i = 0; i < clip.length; i += 1) {
      const c = clip[i];
      if (c) setCell(song, seg.id, seg.tracks[0].id, i, { pitch: c.pitch, velocity: 4, ramp: c.ramp });
    }
    assert.deepEqual(runNotes(song).map(([, v]) => v), [4, 3, 2, 1]);
  }
}

// ── 15. per-segment tracks: each section sounds ITS OWN tracks/sounds ──
withFakeTimers((tick) => {
  const song = createSong({ tempo: 120 });
  insertSegment(song);
  const [segA, segB] = song.segments;
  const melA = addTrack(song, segA.id, { kind: 'gm', program: 5 });
  addTrack(song, segA.id, { kind: 'drum', gmKey: 36 });
  const melB = addTrack(song, segB.id, { kind: 'gm', program: 40 });
  for (const [seg, track, step, pitch] of [
    [segA, melA, 0, 60], [segB, melB, 0, 64],
  ]) setCell(song, seg.id, track.id, step, { pitch, velocity: 100 });
  setCell(song, segA.id, segA.tracks[1].id, 0, { pitch: 36, velocity: 100 });

  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play({ scope: 'song' });
  // segment A: melody program 5 + drum on channel 9
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.channel, e.pitch]),
    [[0, 0, 60], [0, 9, 36]]);
  assert.deepEqual(programOf(engine.events).map((e) => e.program), [5]);
  engine.advance(4.0); // cross into segment B
  tick();
  // segment B: only its own track, program 40
  assert.deepEqual(notesOf(engine.events).map((e) => [e.startSec, e.channel, e.pitch]),
    [[0, 0, 60], [0, 9, 36], [4, 0, 64]]);
  const progs = programOf(engine.events).map((e) => e.program);
  assert.ok(progs.includes(40), 'segment B program rides at its pass start');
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

// ── drum tracks route to the percussion channel, no program change ─────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'drum', gmKey: 36, cells: { 0: [36, 100] } }] });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  assert.equal(programOf(engine.events).length, 0, 'drum tracks send no program change');
  assert.equal(notesOf(engine.events)[0].channel, 9, 'drum tracks route to percussion channel');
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

// ── extend flags: break splits same-pitch cells, tie holds the previous note ──
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100], 1: [60, 100], 2: [60, 100], 3: [60, 100] } }] });
  const seg = song.segments[0];
  setCell(song, seg.id, seg.tracks[0].id, 1, { pitch: 60, velocity: 100, extend: 1 });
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
  const seg = song.segments[0];
  setCell(song, seg.id, seg.tracks[0].id, 1, { pitch: 72, velocity: 100, extend: 2 });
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

// ── playhead follows the AUDIBLE clock: outputLatency shifts the highlight ──
withFakeTimers((tick) => {
  const song = fixture({ tempo: 120, tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  const engine = fakeEngine();
  engine.outputLatency = 0.5; // 2 steps at 120bpm (step = 0.25 s)
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  tick();
  // 0.5 s of real time has passed, but only 0 s of it has been heard
  engine.advance(0.5); tick();
  assert.equal(tr.position().index, 0, 'highlight waits for the audio to arrive');
  engine.advance(0.25); tick();
  assert.equal(tr.position().index, 1, 'highlight advances once latency is paid');
  tr.stop();
});

// ── swing: offbeat (odd) steps start late; the playhead matches ──────────
withFakeTimers((tick) => {
  const song = fixture({ tempo: 120, tracks: [{ kind: 'gm', program: 0, cells: { 1: [62, 100], 2: [64, 100] } }] });
  song.segments[0].swing = 0.7; // max: offbeat delayed by 0.35 × step (0.0875 s)
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  // step 1 (odd) lands at 0.25 + 0.0875 = 0.3375 s; step 2 stays on grid
  engine.advance(0.3); tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0.3375]);
  engine.advance(0.1); tick(); // 0.4 < 0.5: step 2 (onbeat, 0.5 s) not yet in horizon
  assert.equal(notesOf(engine.events).length, 1);
  engine.advance(0.15); tick();
  assert.deepEqual(notesOf(engine.events).map((e) => e.startSec), [0.3375, 0.5]);
  tr.stop();
});

withFakeTimers((tick) => {
  const song = fixture({ tempo: 120, tracks: [] });
  song.segments[0].swing = 0.7; // offbeat delayed 0.35 × step
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  // no outputLatency: heard = now. At 0.30 s the playhead is still step 0
  // (straight clock would already say step 1)
  engine.advance(0.3); tick();
  assert.equal(tr.position().index, 0, 'swing delays the highlight into the offbeat');
  engine.advance(0.05); tick(); // 0.35 ≥ 0.3375
  assert.equal(tr.position().index, 1, 'offbeat highlights from its swung start');
  tr.stop();
});

console.log('scheduler.test.js: all tests passed');
