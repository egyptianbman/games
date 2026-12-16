// SoundBlocks midi tests — plain script, throws on failure.
// Fixtures are built with MIDIBuilder (no binary blobs in the repo).
import { strict as assert } from 'node:assert';
import {
  MIDIBuilder, BasicMIDI, MIDI_DRUM_CHANNEL, MIDIMessageTypes,
} from '../vendor/spessasynth/core/index.js';
import { importMidi, exportMidi, downloadMidi } from '../src/midi.js';
import { createSong, addTrack, setCell, updateTrack } from '../src/model.js';

const TPQ = 480;
const EIGHTH = TPQ / 2; // ticks per 8th note at 4/4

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
  const bass = addTrack(song, { kind: 'gm', program: 33 }); // Finger Bass
  const kick = addTrack(song, { kind: 'drum', gmKey: 36 });
  const snare = addTrack(song, { kind: 'drum', gmKey: 38 });
  const s0 = song.segments[0].id;
  setCell(song, bass.id, s0, 0, { pitch: 48, velocity: 100 });
  setCell(song, bass.id, s0, 3, { pitch: 55, velocity: 90 });
  setCell(song, kick.id, s0, 0, { pitch: 36, velocity: 120 });
  setCell(song, kick.id, s0, 4, { pitch: 36, velocity: 110 });
  setCell(song, snare.id, s0, 2, { pitch: 38, velocity: 100 });
  setCell(song, snare.id, s0, 6, { pitch: 38, velocity: 100 });

  const { bytes, warnings } = exportMidi(song);
  assert.equal(warnings.length, 0);
  const { song: imported, report } = await importMidi(bytes.buffer);

  assert.equal(report.sourceTracks, 3); // conductor + bass + drums
  assert.equal(report.truncated, false);
  const melodic = imported.tracks.filter((t) => t.sound.kind !== 'drum');
  const drumRows = imported.tracks.filter((t) => t.sound.kind === 'drum');
  assert.equal(melodic.length, 1);
  assert.equal(melodic[0].sound.program, 33);
  assert.equal(drumRows.length, 2);
  assert.equal(report.drumRows, 2);

  const clipOf = (t) => t.clips[imported.segments[0].id];
  assert.equal(melodic[0].name, 'Finger Bass'); // named from GM program table
  const mc = clipOf(melodic[0]);
  assert.deepEqual(mc[0], { pitch: 48, velocity: 100 });
  assert.deepEqual(mc[3], { pitch: 55, velocity: 90 });
  assert.equal(mc[1], null);
  const byKey = (k) => drumRows.find((t) => t.sound.gmKey === k);
  assert.deepEqual(clipOf(byKey(36))[0], { pitch: 36, velocity: 120 });
  assert.deepEqual(clipOf(byKey(36))[4], { pitch: 36, velocity: 110 });
  assert.deepEqual(clipOf(byKey(38))[2], { pitch: 38, velocity: 100 });
  assert.deepEqual(clipOf(byKey(38))[6], { pitch: 38, velocity: 100 });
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
  const keys = song.tracks.filter((t) => t.sound.kind === 'drum').map((t) => t.sound.gmKey).sort();
  assert.deepEqual(keys, [36, 38, 42]);
  const names = song.tracks.filter((t) => t.sound.kind === 'drum').map((t) => t.name);
  assert.deepEqual(names.sort(), ['Closed Hat', 'Kick', 'Snare']);
  // cells land on the right steps
  for (const [step, key] of [[0, 36], [1, 38], [2, 42]]) {
    const row = song.tracks.find((t) => t.sound.gmKey === key);
    assert.ok(row.clips[song.segments[0].id][step], `step ${step} missing for ${key}`);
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
  const keys = song.tracks.filter((t) => t.sound.kind === 'drum').map((t) => t.sound.gmKey).sort((a, b) => a - b);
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
  assert.equal(song.tracks.length, 1);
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
  const clip = song.tracks[0].clips[song.segments[0].id];
  assert.equal(clip[1].pitch, 60); // 0.6 → rounds up to step 1
  assert.equal(clip[0].pitch, 62); // 0.4 → step 0
  assert.equal(clip[2].pitch, 64); // 1.5 → Math.round up → step 2
  assert.equal(clip[3], null);
}

// ---------- tempo: first tempo event, clamped 60..200 ----------
{
  const bytes = buildMidi((b) => {
    b.setTempo(0, 300); // absurdly fast → clamp to 200
    b.addTrack('lead');
    b.noteOn(0, 1, 0, 60, 100);
    b.noteOff(EIGHTH, 1, 0, 60);
  });
  const { song, report } = await importMidi(bytes.buffer);
  assert.equal(song.tempo, 200);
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
  const pc = plain.song.tracks[0].clips[plain.song.segments[0].id];
  const sc = snapped.song.tracks[0].clips[snapped.song.segments[0].id];
  assert.equal(pc[0].pitch, 61);
  assert.equal(sc[0].pitch, 60);
  assert.equal(sc[1].pitch, 67);
  assert.equal(snapped.song.key, 0);
  assert.equal(snapped.song.scale, 'major');
}

// ---------- repeat expansion verified by re-parsing exported bytes ----------
{
  const song = createSong({ tempo: 120 });
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const seg = song.segments[0];
  setCell(song, t.id, seg.id, 0, { pitch: 60, velocity: 100 });
  seg.repeat = 3; // expand ×3
  const { bytes } = exportMidi(song);
  const parsed = BasicMIDI.fromArrayBuffer(bytes.buffer);
  const notes = [];
  for (const track of parsed.tracks) {
    for (const e of track.events) {
      if ((e.statusByte & 0xf0) === MIDIMessageTypes.noteOn && e.data[1] > 0) notes.push(e.ticks);
    }
  }
  // 3 passes × 32 steps × 240 ticks/step → onsets at 0, 7680, 15360
  assert.deepEqual(notes.sort((a, b) => a - b), [0, 7680, 15360]);

  // loop segment expands exactly ONCE
  const song2 = createSong({ tempo: 120 });
  const t2 = addTrack(song2, { kind: 'gm', program: 0 });
  setCell(song2, t2.id, song2.segments[0].id, 0, { pitch: 60, velocity: 100 });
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

// ---------- import round-trip of exported repeat (cells in segment 2) ----------
{
  const song = createSong({ tempo: 120 });
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const s0 = song.segments[0].id;
  setCell(song, t.id, s0, 0, { pitch: 60, velocity: 100 });
  song.segments[0].repeat = 2;
  const { bytes } = exportMidi(song);
  // exported file is 64 steps → 2 segments of 32 steps on import
  const { song: imported, report } = await importMidi(bytes.buffer);
  assert.equal(report.rowsCreated, 1);
  assert.ok(imported.segments.length >= 2, `expected ≥2 segments, got ${imported.segments.length}`);
  const clip0 = t && imported.tracks[0].clips[imported.segments[0].id];
  assert.deepEqual(clip0[0], { pitch: 60, velocity: 100 });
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
  assert.equal(song.tracks.length, 24);
  assert.ok(report.warnings.some((w) => w.includes('Kept first 24')), JSON.stringify(report.warnings));
}

// ---------- export: >15 melodic rows skipped with warning ----------
{
  const song = createSong({ tempo: 120 });
  for (let i = 0; i < 17; i += 1) addTrack(song, { kind: 'gm', program: i });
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
  assert.equal(song.tracks.length, 0);
}

// ---------- 10+ melodic tracks: export skips channel 9; nothing becomes drums ----------
{
  const song = createSong({ title: 'Wide', tempo: 120 });
  for (let i = 0; i < 12; i += 1) {
    const t = addTrack(song, { kind: 'gm', program: i });
    setCell(song, t.id, song.segments[0].id, i % 32, { pitch: 60 + i, velocity: 100 });
  }
  const drums = addTrack(song, { kind: 'drum', gmKey: 36 });
  setCell(song, drums.id, song.segments[0].id, 0, { pitch: 36, velocity: 100 });
  const { bytes, warnings } = exportMidi(song);
  assert.equal(warnings.length, 0);
  const { song: imported } = await importMidi(bytes.buffer);
  const melodic = imported.tracks.filter((t) => t.sound.kind !== 'drum');
  const drumRows = imported.tracks.filter((t) => t.sound.kind === 'drum');
  assert.equal(melodic.length, 12); // track #10 (channel 9) must not become percussion
  assert.equal(drumRows.length, 1);
  const pitches = melodic.flatMap((t) => Object.values(t.clips).flat())
    .filter(Boolean).map((c) => c.pitch).sort((a, b) => a - b);
  assert.deepEqual(pitches, [...Array(12).keys()].map((i) => 60 + i));
}

// ---------- track names + title round-trip (meta 3); duplicates uniquified ----------
{
  const song = createSong({ title: 'My Song', tempo: 100 });
  const a = addTrack(song, { kind: 'gm', program: 33 });
  updateTrack(song, a.id, { name: 'Bass' });
  const b = addTrack(song, { kind: 'gm', program: 34 });
  updateTrack(song, b.id, { name: 'Bass' }); // duplicate file name
  const c = addTrack(song, { kind: 'drum', gmKey: 36 });
  updateTrack(song, c.id, { name: 'Boom' }); // drum names don't ride (merged into one 'Drums' track)
  setCell(song, a.id, song.segments[0].id, 0, { pitch: 72, velocity: 100 });
  setCell(song, b.id, song.segments[0].id, 1, { pitch: 74, velocity: 100 });
  setCell(song, c.id, song.segments[0].id, 0, { pitch: 36, velocity: 100 });
  const { bytes } = exportMidi(song);
  const { song: imported } = await importMidi(bytes.buffer);
  assert.equal(imported.title, 'My Song');
  const names = imported.tracks.map((t) => t.name);
  assert.ok(names.includes('Bass') && names.includes('Bass 2'), JSON.stringify(names));
  const kick = imported.tracks.find((t) => t.sound.kind === 'drum');
  assert.equal(kick.name, 'Kick'); // piece name, not the file's 'Boom'
}

// ---------- downloadMidi: no-op outside browser (Bun), no throw ----------
{
  downloadMidi(new Uint8Array([1]), 'x.mid'); // must not throw
  assert.equal(typeof downloadMidi, 'function');
}

console.log('midi.test.js: all assertions passed');
