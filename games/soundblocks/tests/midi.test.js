// SoundBlocks midi tests — plain script, throws on failure.
// Model v2: tracks live inside segments; import fills the FIRST segment
// (4-measure, 32-step clips); export lays section passes end-to-end.
import { strict as assert } from 'node:assert';
import {
  MIDIBuilder, BasicMIDI, MIDI_DRUM_CHANNEL, MIDIMessageTypes,
} from '../vendor/spessasynth/core/index.js';
import { importMidi, exportMidi, downloadMidi } from '../src/midi.js';
import { createSong, addTrack, setCell, updateTrack, insertSegment } from '../src/model.js';

const TPQ = 480;
const EIGHTH = TPQ / 2; // ticks per 8th note at 4/4
const SEG_STEPS = 16;   // default v2 segment: 2 measures × 8 steps

// Build an SMF from {tracks: [{events: [{t, type, ...}], channel}]} — tiny helper.
function buildMidi(fn) {
  const b = new MIDIBuilder({ format: 1, timeDivision: TPQ, initialTempo: 120 });
  fn(b);
  b.flush();
  return new Uint8Array(b.writeMIDI()); // so `.buffer` works like exportMidi's
}

// ---------- round-trip: export → import preserves cells on the 8th grid ----------
{
  const song = createSong({ title: 'RT', tempo: 100 });
  const s0 = song.segments[0].id;
  const bass = addTrack(song, s0, { kind: 'gm', program: 33 }); // Finger Bass
  const kick = addTrack(song, s0, { kind: 'drum', gmKey: 36 });
  const snare = addTrack(song, s0, { kind: 'drum', gmKey: 38 });
  setCell(song, s0, bass.id, 0, { pitch: 48, velocity: 100 });
  setCell(song, s0, bass.id, 3, { pitch: 55, velocity: 90 });
  setCell(song, s0, kick.id, 0, { pitch: 36, velocity: 120 });
  setCell(song, s0, kick.id, 4, { pitch: 36, velocity: 110 });
  setCell(song, s0, snare.id, 2, { pitch: 38, velocity: 100 });
  setCell(song, s0, snare.id, 6, { pitch: 38, velocity: 100 });

  const { bytes, warnings } = exportMidi(song);
  assert.equal(warnings.length, 0);
  const { song: imported, report } = await importMidi(bytes.buffer);

  assert.equal(report.sourceTracks, 3); // conductor + bass + drums
  assert.equal(report.truncated, false);
  const seg0 = imported.segments[0];
  const melodic = seg0.tracks.filter((t) => t.sound.kind !== 'drum');
  const drumRows = seg0.tracks.filter((t) => t.sound.kind === 'drum');
  assert.equal(melodic.length, 1);
  assert.equal(melodic[0].sound.program, 33);
  assert.equal(drumRows.length, 2);
  assert.equal(report.drumRows, 2);

  assert.equal(melodic[0].name, 'Finger Bass'); // named from GM program table
  const mc = melodic[0].clip;
  assert.deepEqual(mc[0], { pitch: 48, velocity: 100 });
  assert.deepEqual(mc[3], { pitch: 55, velocity: 90 });
  assert.equal(mc[1], null);
  const byKey = (k) => drumRows.find((t) => t.sound.gmKey === k);
  assert.deepEqual(byKey(36).clip[0], { pitch: 36, velocity: 120 });
  assert.deepEqual(byKey(36).clip[4], { pitch: 36, velocity: 110 });
  assert.deepEqual(byKey(38).clip[2], { pitch: 38, velocity: 100 });
  assert.deepEqual(byKey(38).clip[6], { pitch: 38, velocity: 100 });
}

// ---------- ch9 fixture at 36/38/42 → Kick/Snare/Closed-Hat rows ----------
{
  const bytes = buildMidi((b) => {
    b.addTrack('drums');
    for (const [i, key] of [36, 38, 42].entries()) {
      b.noteOn(i * EIGHTH, 1, MIDI_DRUM_CHANNEL, key, 100);
      b.noteOff(i * EIGHTH + EIGHTH, 1, MIDI_DRUM_CHANNEL, key);
    }
  });
  const { song, report } = await importMidi(bytes.buffer);
  assert.equal(report.drumRows, 3);
  const tracks = song.segments[0].tracks;
  const keys = tracks.filter((t) => t.sound.kind === 'drum').map((t) => t.sound.gmKey).sort();
  assert.deepEqual(keys, [36, 38, 42]);
  const names = tracks.filter((t) => t.sound.kind === 'drum').map((t) => t.name);
  assert.deepEqual(names.sort(), ['Closed Hat', 'Kick', 'Snare']);
  // cells land on the right steps
  for (const [step, key] of [[0, 36], [1, 38], [2, 42]]) {
    const row = tracks.find((t) => t.sound.gmKey === key);
    assert.ok(row.clip[step], `step ${step} missing for ${key}`);
  }
}

// ---------- nearest-piece mapping (35→Kick, 40→Snare, 44→Closed Hat, 57→Crash, 59→Ride) ----------
{
  const pairs = [[35, 36], [40, 38], [44, 42], [46, 46], [57, 49], [59, 51], [41, 45], [48, 50], [76, 56]];
  const bytes = buildMidi((b) => {
    b.addTrack('drums');
    pairs.forEach(([key], i) => {
      b.noteOn(0, 1, MIDI_DRUM_CHANNEL, key, 100);
      b.noteOff(EIGHTH, 1, MIDI_DRUM_CHANNEL, key);
      void i;
    });
  });
  const { song } = await importMidi(bytes.buffer);
  const keys = song.segments[0].tracks.filter((t) => t.sound.kind === 'drum').map((t) => t.sound.gmKey).sort((a, b) => a - b);
  assert.deepEqual(keys, [...new Set(pairs.map(([, piece]) => piece))].sort((a, b) => a - b));
}

// ---------- unmappable percussion dropped with warning ----------
{
  const bytes = buildMidi((b) => {
    b.addTrack('drums');
    b.noteOn(0, 1, MIDI_DRUM_CHANNEL, 36, 100); // Kick, keep
    b.noteOff(EIGHTH, 1, MIDI_DRUM_CHANNEL, 36);
    b.noteOn(0, 1, MIDI_DRUM_CHANNEL, 112, 100); // Bird Tweet-ish, far from all pieces
    b.noteOff(EIGHTH, 1, MIDI_DRUM_CHANNEL, 112);
  });
  const { song, report } = await importMidi(bytes.buffer);
  assert.equal(report.drumRows, 1);
  assert.equal(song.segments[0].tracks.length, 1);
  assert.ok(report.warnings.some((w) => w.includes('unmappable') && w.includes('112')), JSON.stringify(report.warnings));
}

// ---------- quantize: midpoint rounds (JS Math.round: .5 up), step = 60/tempo/2 ----------
{
  const bytes = buildMidi((b) => {
    b.addTrack('lead');
    // onset at 0.6 of a step → step 1; at 0.4 → step 0; exactly 1.5 steps → step 2
    b.noteOn(Math.round(0.6 * EIGHTH), 1, 0, 60, 100);
    b.noteOff(Math.round(0.6 * EIGHTH) + 10, 1, 0, 60);
    b.noteOn(Math.round(0.4 * EIGHTH), 1, 0, 62, 100);
    b.noteOff(Math.round(0.4 * EIGHTH) + 10, 1, 0, 62);
    b.noteOn(Math.round(1.5 * EIGHTH), 1, 0, 64, 100);
    b.noteOff(Math.round(1.5 * EIGHTH) + 10, 1, 0, 64);
  });
  const { song } = await importMidi(bytes.buffer);
  const clip = song.segments[0].tracks[0].clip;
  assert.equal(clip[1].pitch, 60); // 0.6 → rounds up to step 1
  assert.equal(clip[0].pitch, 62); // 0.4 → step 0
  assert.equal(clip[2].pitch, 64); // 1.5 → Math.round up → step 2
  assert.equal(clip[3], null);
}

// ---------- tempo: first tempo event, clamped 60..200 → segment tempo ----------
{
  const bytes = buildMidi((b) => {
    b.setTempo(0, 300); // absurdly fast → clamp to 200
    b.addTrack('lead');
    b.noteOn(0, 1, 0, 60, 100);
    b.noteOff(EIGHTH, 1, 0, 60);
  });
  const { song, report } = await importMidi(bytes.buffer);
  assert.equal(song.segments[0].tempo, 200);
  assert.ok(report.warnings.some((w) => w.includes('Tempo')), JSON.stringify(report.warnings));
}

// ---------- snapToScale: C-major snapping ----------
{
  const bytes = buildMidi((b) => {
    b.addTrack('lead');
    b.noteOn(0, 1, 0, 61, 100); // C#4 → 60 (C4)
    b.noteOff(EIGHTH, 1, 0, 61);
    b.noteOn(EIGHTH, 1, 0, 67, 100); // G4 stays
    b.noteOff(2 * EIGHTH, 1, 0, 67);
  });
  const plain = await importMidi(bytes.buffer, { snapToScale: false });
  const snapped = await importMidi(bytes.buffer, { snapToScale: true });
  const pc = plain.song.segments[0].tracks[0].clip;
  const sc = snapped.song.segments[0].tracks[0].clip;
  assert.equal(pc[0].pitch, 61);
  assert.equal(sc[0].pitch, 60);
  assert.equal(sc[1].pitch, 67);
  assert.equal(snapped.song.key, 0);
  assert.equal(snapped.song.scale, 'major');
}

// ---------- repeat expansion verified by re-parsing exported bytes ----------
{
  const song = createSong({ tempo: 120 });
  const seg = song.segments[0];
  const t = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  setCell(song, seg.id, t.id, 0, { pitch: 60, velocity: 100 });
  seg.repeat = 3; // expand ×3
  const { bytes } = exportMidi(song);
  const parsed = BasicMIDI.fromArrayBuffer(bytes.buffer);
  const notes = [];
  for (const track of parsed.tracks) {
    for (const e of track.events) {
      if ((e.statusByte & 0xf0) === MIDIMessageTypes.noteOn && e.data[1] > 0) notes.push(e.ticks);
    }
  }
  // 3 passes × 16 steps × 240 ticks/step → onsets at 0, 3840, 7680
  assert.deepEqual(notes.sort((a, b) => a - b), [0, 3840, 7680]);

  // loop segment expands exactly ONCE
  const song2 = createSong({ tempo: 120 });
  const t2 = addTrack(song2, song2.segments[0].id, { kind: 'gm', program: 0 });
  setCell(song2, song2.segments[0].id, t2.id, 0, { pitch: 60, velocity: 100 });
  song2.segments[0].loop = true;
  const { bytes: bytes2 } = exportMidi(song2);
  const parsed2 = BasicMIDI.fromArrayBuffer(bytes2.buffer);
  let n2 = 0;
  for (const track of parsed2.tracks) {
    for (const e of track.events) {
      if ((e.statusByte & 0xf0) === MIDIMessageTypes.noteOn && e.data[1] > 0) n2 += 1;
    }
  }
  assert.equal(n2, 1);
}

// ---------- tie chain exports as ONE note: on at the anchor, off at run end ----------
{
  const song = createSong({ tempo: 120 });
  const seg = song.segments[0];
  const t = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  setCell(song, seg.id, t.id, 0, { pitch: 60, velocity: 100 });
  setCell(song, seg.id, t.id, 1, { pitch: 60, velocity: 100, extend: 2 });
  setCell(song, seg.id, t.id, 2, { pitch: 60, velocity: 100, extend: 2 });
  setCell(song, seg.id, t.id, 4, { pitch: 64, velocity: 100 }); // separate note after the run
  const { bytes } = exportMidi(song);
  const parsed = BasicMIDI.fromArrayBuffer(bytes.buffer);
  const on = [];
  const off = [];
  for (const track of parsed.tracks) {
    for (const e of track.events) {
      const cls = e.statusByte & 0xf0;
      if (cls === MIDIMessageTypes.noteOn && e.data[1] > 0) on.push([e.ticks, e.data[0]]);
      if (cls === MIDIMessageTypes.noteOff || (cls === MIDIMessageTypes.noteOn && e.data[1] === 0)) off.push([e.ticks, e.data[0]]);
    }
  }
  assert.deepEqual(on.sort((a, b) => a[0] - b[0]), [[0, 60], [4 * EIGHTH, 64]]);
  // the 3-cell tie run (anchor + 2 ties) holds until step 3
  assert.deepEqual(off.sort((a, b) => a[0] - b[0]), [[3 * EIGHTH, 60], [5 * EIGHTH, 64]]);
}

// ---------- drums export on channel 10 (GM percussion = MIDI channel 9) ----------
{
  const song = createSong({ tempo: 120 });
  const seg = song.segments[0];
  const k = addTrack(song, seg.id, { kind: 'drum', gmKey: 36 });
  setCell(song, seg.id, k.id, 0, { pitch: 36, velocity: 100 });
  const { bytes } = exportMidi(song);
  const parsed = BasicMIDI.fromArrayBuffer(bytes.buffer);
  const channels = new Set();
  for (const track of parsed.tracks) {
    for (const e of track.events) {
      if ((e.statusByte & 0xf0) === MIDIMessageTypes.noteOn && e.data[1] > 0) channels.add(e.statusByte & 0x0f);
    }
  }
  assert.deepEqual([...channels], [MIDI_DRUM_CHANNEL]);
}

// ---------- import round-trip of exported repeat (passes flatten end-to-end) ----------
{
  const song = createSong({ tempo: 120 });
  const seg = song.segments[0];
  const t = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  setCell(song, seg.id, t.id, 0, { pitch: 60, velocity: 100 });
  seg.repeat = 2; // 2 passes × 16 steps = 32 steps of file time
  const { bytes } = exportMidi(song);
  const { song: imported, report } = await importMidi(bytes.buffer);
  assert.equal(report.rowsCreated, 1);
  assert.equal(imported.segments.length, 1); // 32 steps fit one 4-measure segment
  const clip = imported.segments[0].tracks[0].clip;
  assert.equal(clip.length, 32);
  assert.deepEqual(clip[0], { pitch: 60, velocity: 100 });  // pass 1
  assert.deepEqual(clip[16], { pitch: 60, velocity: 100 }); // pass 2 laid end-to-end
}

// ---------- truncation: >24 rows capped with flag + warning ----------
{
  const bytes = buildMidi((b) => {
    for (let ch = 0; ch < 26; ch += 1) {
      b.addTrack(`t${ch}`);
      b.noteOn(0, ch + 1, 0, 60, 100); // 26 tracks × ch0 → 26 (track,channel) rows
      b.noteOff(EIGHTH, ch + 1, 0, 60);
    }
  });
  const { song, report } = await importMidi(bytes.buffer);
  assert.equal(report.rowsCreated, 24);
  assert.equal(report.truncated, true);
  assert.equal(song.segments[0].tracks.length, 24);
  assert.ok(report.warnings.some((w) => w.includes('Kept first 24')), JSON.stringify(report.warnings));
}

// ---------- export: >15 melodic rows skipped with warning ----------
{
  const song = createSong({ tempo: 120 });
  const s0 = song.segments[0].id;
  for (let i = 0; i < 17; i += 1) addTrack(song, s0, { kind: 'gm', program: i });
  const { warnings } = exportMidi(song);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('2 melodic'), warnings[0]);
}

// ---------- malformed buffer → clean Error, nothing uncaught ----------
{
  await assert.rejects(
    () => importMidi(new Uint8Array([1, 2, 3]).buffer),
    (e) => e instanceof Error && /Could not read that MIDI file/.test(e.message),
  );
  await assert.rejects(
    () => importMidi(new ArrayBuffer(0)),
    (e) => e instanceof Error,
  );
}

// ---------- empty file (header only) → song with default segment, no crash ----------
{
  const bytes = buildMidi((b) => { /* conductor only */ });
  const { song, report } = await importMidi(bytes.buffer);
  assert.equal(report.rowsCreated, 0);
  assert.equal(song.segments.length, 1);
  assert.equal(song.segments[0].tracks.length, 0);
}

// ---------- 10+ melodic tracks: export skips channel 9; nothing becomes drums ----------
{
  const song = createSong({ title: 'Wide', tempo: 120 });
  const s0 = song.segments[0].id;
  for (let i = 0; i < 12; i += 1) {
    const t = addTrack(song, s0, { kind: 'gm', program: i });
    setCell(song, s0, t.id, i % SEG_STEPS, { pitch: 60 + i, velocity: 100 });
  }
  const drums = addTrack(song, s0, { kind: 'drum', gmKey: 36 });
  setCell(song, s0, drums.id, 0, { pitch: 36, velocity: 100 });
  const { bytes, warnings } = exportMidi(song);
  assert.equal(warnings.length, 0);
  const { song: imported } = await importMidi(bytes.buffer);
  const tracks = imported.segments[0].tracks;
  const melodic = tracks.filter((t) => t.sound.kind !== 'drum');
  const drumRows = tracks.filter((t) => t.sound.kind === 'drum');
  assert.equal(melodic.length, 12); // track #10 (channel 9) must not become percussion
  assert.equal(drumRows.length, 1);
  const pitches = melodic.flatMap((t) => t.clip)
    .filter(Boolean).map((c) => c.pitch).sort((a, b) => a - b);
  assert.deepEqual(pitches, [...Array(12).keys()].map((i) => 60 + i));
}

// ---------- track names + title round-trip (meta 3); duplicates uniquified ----------
{
  const song = createSong({ title: 'My Song', tempo: 100 });
  const s0 = song.segments[0].id;
  const a = addTrack(song, s0, { kind: 'gm', program: 33 });
  updateTrack(song, s0, a.id, { name: 'Bass' });
  const b = addTrack(song, s0, { kind: 'gm', program: 34 });
  updateTrack(song, s0, b.id, { name: 'Bass' }); // duplicate file name
  const c = addTrack(song, s0, { kind: 'drum', gmKey: 36 });
  updateTrack(song, s0, c.id, { name: 'Boom' }); // drum names don't ride (merged into one 'Drums' track)
  setCell(song, s0, a.id, 0, { pitch: 72, velocity: 100 });
  setCell(song, s0, b.id, 1, { pitch: 74, velocity: 100 });
  setCell(song, s0, c.id, 0, { pitch: 36, velocity: 100 });
  const { bytes } = exportMidi(song);
  const { song: imported } = await importMidi(bytes.buffer);
  assert.equal(imported.title, 'My Song');
  const names = imported.segments[0].tracks.map((t) => t.name);
  assert.ok(names.includes('Bass') && names.includes('Bass 2'), JSON.stringify(names));
  const kick = imported.segments[0].tracks.find((t) => t.sound.kind === 'drum');
  assert.equal(kick.name, 'Kick'); // piece name, not the file's 'Boom'
}

// ---------- per-segment sounds: each section's program rides at its start ----------
{
  const song = createSong({ tempo: 120 });
  insertSegment(song);
  const [sA, sB] = song.segments;
  const a = addTrack(song, sA.id, { kind: 'gm', program: 5 });
  const b = addTrack(song, sB.id, { kind: 'gm', program: 40 });
  setCell(song, sA.id, a.id, 0, { pitch: 60, velocity: 100 });
  setCell(song, sB.id, b.id, 0, { pitch: 64, velocity: 100 });
  const { bytes } = exportMidi(song);
  const parsed = BasicMIDI.fromArrayBuffer(bytes.buffer);
  const progs = [];
  for (const track of parsed.tracks) {
    for (const e of track.events) {
      if ((e.statusByte & 0xf0) === MIDIMessageTypes.programChange) progs.push([e.ticks, e.data[0]]);
    }
  }
  // same logical channel carries both sections: program 5 at 0, program 40 at the section boundary
  assert.ok(progs.some(([t, p]) => t === 0 && p === 5), JSON.stringify(progs));
  assert.ok(progs.some(([t, p]) => t === SEG_STEPS * EIGHTH && p === 40), JSON.stringify(progs));
}

// ---------- downloadMidi: no-op outside browser (Bun), no throw ----------
{
  downloadMidi(new Uint8Array([1]), 'x.mid'); // must not throw
  assert.equal(typeof downloadMidi, 'function');
}

console.log('midi.test.js: all assertions passed');
