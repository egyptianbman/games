// SoundBlocks scheduler tests — plain script, throws on failure.
// Run via eval JS kernel (Bun):
//   await import('/home/beshoy/junk/games/games/soundblocks/tests/scheduler.test.js')
// No WebAudio here: the engine is a fake that records scheduleNote events.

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
  assert.equal(programOf(engine.events).length, 2); // re-sent at each pass start
  tr.stop();
  assert.equal(tr.isPlaying, false);
  assert.equal(tr.position(), null);
});

// ── 2. repeat expansion + auto-stop at song end ─────────────────────────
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
  tick(); // song played out → transport stops itself
  assert.equal(tr.isPlaying, false);
  assert.equal(tr.position(), null);
  assert.deepEqual(starts(), [0, 8, 16]);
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
  // exactly one program change per pass, at that pass's first step
  assert.deepEqual(programOf(engine.events).map((e) => e.startSec), [0, 8]);
  tr.stop();
});

// ── 10. song-end auto-stop also panics the engine ───────────────────────
withFakeTimers((tick) => {
  const song = fixture({ tracks: [{ kind: 'gm', program: 0, cells: { 0: [60, 100] } }] });
  const engine = fakeEngine();
  const tr = createTransport({ getSong: () => song, engine });
  tr.play();
  engine.advance(8.05);
  tick();
  engine.advance(8);
  tick();
  engine.advance(8);
  tick(); // song played out
  assert.equal(tr.isPlaying, false);
  assert.equal(engine.stopAllCalls, 1);
});

console.log('scheduler.test.js: all tests passed');

