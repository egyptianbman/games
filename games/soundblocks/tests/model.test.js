// SoundBlocks model tests — plain script, throws on failure.
// Run: await import('.../tests/model.test.js') in the eval JS kernel (Bun).
import { strict as assert } from 'node:assert';
import {
  STEPS_PER_MEASURE, MAX_TRACKS, SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS,
  createSong, defaultSegment, addTrack, removeTrack, moveTrack, updateTrack,
  insertSegment, duplicateSegment, removeSegment, moveSegment,
  setSegmentRepeat, setSegmentLoop, renameSegment, setSegmentMeasures,
  getClip, setCell, clearClip, runLengthAt, scalePitches, snapToScale,
  effSound, setSegSound, setSegHidden, removeTrackFromSegment,
  createHistory, serializeSong, deserializeSong,
} from '../src/model.js';

// ---------- data tables ----------
// NB: arrays created inside imported modules carry Bun's module-realm
// prototype, which strict deepEqual rejects — compare via JSON/join instead.
const jsonEq = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

assert.equal(STEPS_PER_MEASURE, 8);
assert.equal(MAX_TRACKS, 24);
assert.equal(Object.keys(SCALES).join(','), 'major,minor,pentatonic,blues,chromatic');
jsonEq(SCALES.major, [0, 2, 4, 5, 7, 9, 11]);
jsonEq(SCALES.minor, [0, 2, 3, 5, 7, 8, 10]);
jsonEq(SCALES.pentatonic, [0, 2, 4, 7, 9]);
jsonEq(SCALES.blues, [0, 3, 5, 6, 7, 10]);
jsonEq(SCALES.chromatic, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
assert.equal(KEY_NAMES.length, 12);
assert.equal(KEY_NAMES[0], 'C');
assert.equal(GM_PROGRAMS.length, 128);
GM_PROGRAMS.forEach((p, i) => {
  assert.equal(p.program, i, `GM_PROGRAMS[${i}].program`);
  assert.ok(typeof p.name === 'string' && p.name.length > 0);
  assert.ok(typeof p.emoji === 'string' && p.emoji.length > 0);
  assert.ok(['keys', 'guitar', 'bass', 'strings', 'ensemble', 'brass', 'reed', 'pipe',
    'synth', 'ethnic', 'percussive', 'effects'].includes(p.family), `family ${p.family}`);
});
assert.equal(DRUM_PIECES.length, 12);
jsonEq(DRUM_PIECES.map((d) => d.gmKey),
  [36, 38, 39, 42, 46, 45, 50, 49, 51, 56, 54, 70]);
jsonEq(DRUM_PIECES.map((d) => d.name),
  ['Kick', 'Snare', 'Clap', 'Closed Hat', 'Open Hat', 'Low Tom', 'High Tom',
    'Crash', 'Ride', 'Cowbell', 'Tambourine', 'Maracas']);
assert.equal(TRACK_COLORS.length, 12);
assert.equal(TRACK_COLORS[0], '#ff5d8f');

// ---------- createSong / defaultSegment ----------
{
  const song = createSong();
  assert.equal(song.version, 1);
  assert.equal(song.title, 'Untitled');
  assert.equal(song.tempo, 120);
  assert.equal(song.key, 0);
  assert.equal(song.scale, 'major');
  assert.equal(song.tracks.length, 0);
  assert.equal(song.segments.length, 1);
  assert.equal(song.activeSegmentId, song.segments[0].id);
  const seg = song.segments[0];
  assert.equal(seg.name, 'Section 1');
  assert.equal(seg.measures, 4);
  assert.equal(seg.repeat, 1);
  assert.equal(seg.loop, false);
  const d = defaultSegment(3);
  assert.equal(d.name, 'Section 4');
  const custom = createSong({ title: 'X', tempo: 90, key: 2, scale: 'minor' });
  assert.equal(custom.title, 'X');
  assert.equal(custom.key, 2);
  assert.equal(custom.scale, 'minor');
  assert.equal(createSong({ scale: 'bogus' }).scale, 'major');
}

// ---------- addTrack / removeTrack / updateTrack ----------
{
  const song = createSong();
  insertSegment(song); // now 2 segments
  const t1 = addTrack(song, { kind: 'gm', program: 0 });
  assert.equal(t1.name, 'Acoustic Grand Piano');
  assert.equal(t1.volume, 1);
  assert.equal(t1.mute, false);
  assert.equal(t1.solo, false);
  // pitchCursor = nearest in-scale pitch to 60 → 60 itself in C major
  assert.equal(t1.pitchCursor, 60);
  // clip created for EVERY existing segment
  assert.equal(Object.keys(t1.clips).length, 2);
  for (const segId of Object.keys(t1.clips)) {
    assert.equal(t1.clips[segId].length, 32);
    assert.ok(t1.clips[segId].every((c) => c === null));
  }
  const t2 = addTrack(song, { kind: 'gm', program: 0 });
  assert.equal(t2.name, 'Acoustic Grand Piano 2', 'deduped name');
  const t3 = addTrack(song, { kind: 'drum', gmKey: 36 });
  assert.equal(t3.name, 'Kick');
  assert.equal(t3.pitchCursor, 36);
  // out-of-key pitchCursor snaps: key F (5), scale major → 60 is C, in F major? C is in F major. try key 1
  const song2 = createSong({ key: 1 });
  const t4 = addTrack(song2, { kind: 'gm', program: 0 });
  assert.ok(SCALES.major.includes(((t4.pitchCursor - 1) % 12 + 12) % 12));
  // colors rotate through the palette
  assert.equal(t2.color, TRACK_COLORS[1]);

  updateTrack(song, t1.id, { name: 'Rhodes', volume: 5, mute: true });
  assert.equal(song.tracks[0].name, 'Rhodes');
  assert.equal(song.tracks[0].volume, 1, 'volume clamped to 1');
  assert.equal(song.tracks[0].mute, true);

  removeTrack(song, t1.id);
  assert.equal(song.tracks.length, 2);
  removeTrack(song, 'nope'); // no-op, no throw
}

// ---------- moveTrack ----------
{
  const song = createSong();
  const a = addTrack(song, { kind: 'gm', program: 48 });
  const b = addTrack(song, { kind: 'gm', program: 32 });
  const c = addTrack(song, { kind: 'gm', program: 0 });
  moveTrack(song, c.id, 0);
  jsonEq(song.tracks.map((t) => t.id), [c.id, a.id, b.id]);
  moveTrack(song, a.id, 99); // clamped to end
  jsonEq(song.tracks.map((t) => t.id), [c.id, b.id, a.id]);
  moveTrack(song, 'nope', 0); // unknown id: no-op, no throw
  jsonEq(song.tracks.map((t) => t.id), [c.id, b.id, a.id]);
  assert.ok(Array.isArray(a.clips[song.segments[0].id]), 'clips travel with the track');
}

// ---------- cell.ramp + runLengthAt ----------
{
  const song = createSong();
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  const clip = getClip(song, t.id, segId);
  setCell(song, t.id, segId, 0, { pitch: 60, velocity: 100 });
  setCell(song, t.id, segId, 1, { pitch: 60, velocity: 100, ramp: 1 });
  setCell(song, t.id, segId, 2, { pitch: 60, velocity: 100, ramp: 2 });
  setCell(song, t.id, segId, 3, { pitch: 60, velocity: 100, ramp: 9 }); // invalid → dropped
  setCell(song, t.id, segId, 4, { pitch: 62, velocity: 100 });
  jsonEq(clip[0], { pitch: 60, velocity: 100 }); // default ramp 0 is omitted
  assert.equal(clip[1].ramp, 1);
  assert.equal(clip[2].ramp, 2);
  assert.equal(clip[3].ramp, undefined);
  assert.equal(runLengthAt(clip, 0), 4, 'run of same-pitch cells 0..3');
  assert.equal(runLengthAt(clip, 3), 1);
  assert.equal(runLengthAt(clip, 4), 1);
  assert.equal(runLengthAt(clip, 5), 0, 'empty cell → 0');
  assert.equal(runLengthAt(clip, 99), 0);
  // ramp rides through JSON
  const back = deserializeSong(serializeSong(song));
  assert.equal(back.tracks[0].clips[segId][1].ramp, 1);
  const bad = JSON.parse(serializeSong(song));
  bad.tracks[0].clips[segId][1].ramp = 5;
  assert.equal(deserializeSong(JSON.stringify(bad)), null, 'bad ramp rejected');
}

// ---------- per-section tempo (validation) ----------
{
  const song = createSong();
  addTrack(song, { kind: 'gm', program: 0 });
  song.segments[0].tempo = 140;
  assert.ok(deserializeSong(serializeSong(song)), 'positive seg tempo valid');
  song.segments[0].tempo = 0;
  assert.ok(deserializeSong(serializeSong(song)), '0 = inherit valid');
  delete song.segments[0].tempo;
  assert.ok(deserializeSong(serializeSong(song)), 'absent = inherit valid');
  song.segments[0].tempo = -1;
  assert.equal(deserializeSong(serializeSong(song)), null, 'negative rejected');
}

{
  const song = createSong();
  for (let i = 0; i < MAX_TRACKS; i += 1) addTrack(song, { kind: 'gm', program: i % 128 });
  assert.equal(song.tracks.length, MAX_TRACKS);
  assert.throws(() => addTrack(song, { kind: 'gm', program: 0 }), /MAX_TRACKS/);
}

// ---------- segment ops ----------
{
  const song = createSong();
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const s0 = song.segments[0];
  setCell(song, t.id, s0.id, 3, { pitch: 64, velocity: 100 });

  const s1 = insertSegment(song);
  assert.equal(song.segments.length, 2);
  assert.equal(s1.name, 'Section 2');
  assert.equal(t.clips[s1.id].length, 32, 'new track clip on insert');

  const s2 = insertSegment(song, s1.id); // after s1
  assert.equal(song.segments[1].id, s1.id);
  assert.equal(song.segments[2].id, s2.id);

  const dup = duplicateSegment(song, s0.id);
  assert.equal(song.segments.length, 4);
  assert.equal(song.segments[1].id, dup.id, 'copy placed after source');
  assert.equal(getClip(song, t.id, dup.id)[3].pitch, 64, 'cells copied');
  setCell(song, t.id, s0.id, 5, { pitch: 67, velocity: 90 });
  assert.equal(getClip(song, t.id, dup.id)[5], null, 'copy is independent');

  // move
  moveSegment(song, dup.id, 0);
  assert.equal(song.segments[0].id, dup.id);

  // repeat clamp
  setSegmentRepeat(song, s0.id, 99);
  assert.equal(song.segments.find((s) => s.id === s0.id).repeat, 8);
  setSegmentRepeat(song, s0.id, 0);
  assert.equal(song.segments.find((s) => s.id === s0.id).repeat, 1);
  setSegmentLoop(song, s0.id, true);
  assert.equal(song.segments.find((s) => s.id === s0.id).loop, true);
  renameSegment(song, s0.id, 'Chorus');
  assert.equal(song.segments.find((s) => s.id === s0.id).name, 'Chorus');

  // measures: pad/truncate all clips
  setSegmentMeasures(song, s0.id, 2); // 32 → 16 steps, index 5 survives
  assert.equal(getClip(song, t.id, s0.id).length, 16);
  assert.equal(getClip(song, t.id, s0.id)[5].pitch, 67);
  setSegmentMeasures(song, s0.id, 8); // 16 → 64 steps, padded with null
  assert.equal(getClip(song, t.id, s0.id).length, 64);
  assert.equal(getClip(song, t.id, s0.id)[40], null);
  setSegmentMeasures(song, s0.id, 3); // invalid
  assert.equal(song.segments.find((s) => s.id === s0.id).measures, 8);

  // remove keeps ≥1
  while (song.segments.length > 1) {
    removeSegment(song, song.segments[song.segments.length - 1].id);
  }
  assert.equal(removeSegment(song, song.segments[0].id), false);
  assert.equal(song.segments.length, 1);
  assert.equal(song.activeSegmentId, song.segments[0].id);
}

// ---------- setCell / getClip / clearClip ----------
{
  const song = createSong();
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  assert.equal(getClip(song, t.id, segId).length, 32);

  setCell(song, t.id, segId, 0, { pitch: 60, velocity: 100 });
  setCell(song, t.id, segId, 0, { pitch: 62, velocity: 80 }); // update
  jsonEq(getClip(song, t.id, segId)[0], { pitch: 62, velocity: 80 });
  setCell(song, t.id, segId, 0, null); // remove
  assert.equal(getClip(song, t.id, segId)[0], null);

  // out-of-range = no-op, never throws
  for (const bad of [-1, 32, 100, 1.5, NaN, '3']) {
    setCell(song, t.id, segId, bad, { pitch: 60, velocity: 100 });
  }
  assert.ok(getClip(song, t.id, segId).every((c) => c === null));
  setCell(song, 'no-track', segId, 0, { pitch: 60, velocity: 1 }); // no-op
  setCell(song, t.id, 'no-seg', 0, { pitch: 60, velocity: 1 }); // no-op

  // velocity clamped
  setCell(song, t.id, segId, 1, { pitch: 60, velocity: 999 });
  assert.equal(getClip(song, t.id, segId)[1].velocity, 127);

  // clip indexing across segment-measure changes: measure=floor(i/8), step=i%8
  setSegmentMeasures(song, segId, 2);
  setCell(song, t.id, segId, 9, { pitch: 64, velocity: 90 }); // measure 1, step 1
  assert.equal(Math.floor(9 / STEPS_PER_MEASURE), 1);
  assert.equal(9 % STEPS_PER_MEASURE, 1);
  assert.equal(getClip(song, t.id, segId)[9].pitch, 64);
  setSegmentMeasures(song, segId, 4);
  assert.equal(getClip(song, t.id, segId)[9].pitch, 64, 'index 9 unchanged after grow');

  setCell(song, t.id, segId, 4, { pitch: 60, velocity: 50 });
  clearClip(song, t.id, segId);
  assert.ok(getClip(song, t.id, segId).every((c) => c === null));
}

// ---------- scales ----------
for (const name of Object.keys(SCALES)) {
  for (const key of [0, 2, 5]) {
    const song = createSong({ key, scale: name });
    const pitches = scalePitches(song, 36, 84);
    assert.ok(pitches.length > 0);
    for (const p of pitches) {
      assert.ok(SCALES[name].includes(((p - key) % 12 + 12) % 12),
        `${name}/${key}: ${p} in scale`);
      assert.equal(snapToScale(song, p), p, `${name}/${key}: ${p} snaps to itself`);
    }
    // every pitch NOT in the list is off-scale
    for (let p = 36; p <= 84; p += 1) {
      const on = SCALES[name].includes(((p - key) % 12 + 12) % 12);
      assert.equal(pitches.includes(p), on);
    }
  }
}
{
  const c = createSong(); // C major
  assert.equal(snapToScale(c, 60), 60);
  assert.equal(snapToScale(c, 61), 60, 'tie → lower');
  assert.equal(snapToScale(c, 66), 65, 'F# → F (tie → lower)');
  assert.equal(snapToScale(c, 63), 62);
  assert.equal(snapToScale(c, 71), 71, 'B is in scale');
  // wrap-around octaves: low and high registers
  assert.equal(snapToScale(c, 15), 14, 'low Eb → D');
  assert.equal(snapToScale(c, 126), 125, 'high F# → F (tie → lower)');
  const d = createSong({ key: 2, scale: 'minor' });
  assert.equal(snapToScale(d, 61), 60, 'D minor: C# → C (tie → lower)');
  assert.equal(snapToScale(d, 59), 58, 'D minor: B → Bb (tie → lower)');
}

// ---------- history ----------
{
  const song = createSong();
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  const h = createHistory(song);
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);

  h.edit((s) => setCell(s, t.id, segId, 0, { pitch: 60, velocity: 100 }));
  assert.equal(getClip(h.song, t.id, segId)[0].pitch, 60);
  assert.equal(h.canUndo, true);

  h.edit((s) => setCell(s, t.id, segId, 1, { pitch: 62, velocity: 100 }));
  assert.equal(h.undo(), true);
  assert.equal(getClip(h.song, t.id, segId)[1], null, 'undo removes cell 1');
  assert.equal(getClip(h.song, t.id, segId)[0].pitch, 60);
  assert.equal(h.undo(), true);
  assert.equal(getClip(h.song, t.id, segId)[0], null, 'undo removes cell 0');
  assert.equal(h.canUndo, false);
  assert.equal(h.undo(), false);

  assert.equal(h.redo(), true);
  assert.equal(getClip(h.song, t.id, segId)[0].pitch, 60);
  assert.equal(h.redo(), true);
  assert.equal(getClip(h.song, t.id, segId)[1].pitch, 62);
  assert.equal(h.canRedo, false);

  // song-object swap contract: after undo, h.song is a DIFFERENT object
  const before = h.song;
  h.undo();
  assert.notEqual(h.song, before, 'undo swaps the song reference');

  // new edit clears future
  h.redo();
  h.edit((s) => setSegmentRepeat(s, segId, 2));
  assert.equal(h.canRedo, false);

  // cap 20
  const h2 = createHistory(createSong());
  for (let i = 0; i < 30; i += 1) h2.edit((s) => { s.title = `t${i}`; });
  let n = 0;
  while (h2.undo()) n += 1;
  assert.equal(n, 20, 'history capped at 20');

  // clear
  h2.clear();
  assert.equal(h2.canUndo, false);
  assert.equal(h2.canRedo, false);
}

// ---------- serialize ----------
{
  const song = createSong({ title: 'Round', tempo: 100, key: 2, scale: 'minor' });
  const t = addTrack(song, { kind: 'drum', gmKey: 36 });
  const m = addTrack(song, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  setCell(song, t.id, segId, 0, { pitch: 36, velocity: 127 });
  setCell(song, m.id, segId, 7, { pitch: 62, velocity: 88 });

  const json = serializeSong(song);
  const back = deserializeSong(json);
  jsonEq(back, JSON.parse(JSON.stringify(song)));
  assert.equal(deserializeSong(serializeSong(back)) && true, true);

  // garbage → null, never throws
  for (const bad of [
    '', 'null', '[]', '{}', '{', 'not json', '42', '"str"',
    JSON.stringify({ ...JSON.parse(json), version: 999 }),
    JSON.stringify({ ...JSON.parse(json), tempo: -5 }),
    JSON.stringify({ ...JSON.parse(json), scale: 'dorian' }),
    JSON.stringify({ ...JSON.parse(json), key: 12 }),
    JSON.stringify({ ...JSON.parse(json), tracks: 'x' }),
    JSON.stringify({ ...JSON.parse(json), activeSegmentId: 'ghost' }),
  ]) {
    assert.equal(deserializeSong(bad), null, `rejected: ${bad.slice(0, 40)}`);
  }
  // corrupt cell shape → null
  const broken = JSON.parse(json);
  broken.tracks[0].clips[segId][0] = { pitch: 36, velocity: 0 };
  assert.equal(deserializeSong(JSON.stringify(broken)), null);
  // non-string input → null
  assert.equal(deserializeSong(null), null);
  assert.equal(deserializeSong(undefined), null);
  assert.equal(deserializeSong({}), null);
}

// ---------- per-section sound overrides & visibility ----------
{
  const song = createSong();
  const segA = song.segments[0];
  jsonEq(segA.soundOverrides, {});
  jsonEq(segA.hiddenTracks, []);

  const t = addTrack(song, { kind: 'gm', program: 0 });
  const d = addTrack(song, { kind: 'drum', gmKey: 36 });

  // effSound: inherit track sound until an override exists
  assert.equal(effSound(segA, t), t.sound);
  const ov = { kind: 'gm', program: 40 };
  setSegSound(song, segA.id, t.id, ov);
  assert.equal(effSound(segA, t), ov);
  setSegSound(song, segA.id, t.id, null); // null deletes the override
  jsonEq(segA.soundOverrides, {});
  assert.equal(effSound(segA, t), t.sound);

  // overrides are per-segment; unknown segId is a no-op
  const segB = insertSegment(song);
  setSegSound(song, segA.id, t.id, ov);
  setSegSound(song, 'ghost', t.id, ov);
  assert.equal(effSound(segB, t), t.sound);

  // setSegHidden: add + dedupe + remove
  setSegHidden(song, segA.id, d.id, true);
  setSegHidden(song, segA.id, d.id, true);
  jsonEq(segA.hiddenTracks, [d.id]);
  setSegHidden(song, segA.id, t.id, true);
  jsonEq(segA.hiddenTracks, [d.id, t.id]);
  setSegHidden(song, segA.id, d.id, false);
  jsonEq(segA.hiddenTracks, [t.id]);
  setSegHidden(song, 'ghost', t.id, false); // unknown segId no-op

  // removeTrackFromSegment: clear cells in that segment + hide there
  setCell(song, t.id, segA.id, 0, { pitch: 60, velocity: 100 });
  setCell(song, t.id, segB.id, 0, { pitch: 60, velocity: 100 });
  setSegHidden(song, segA.id, d.id, false);
  removeTrackFromSegment(song, segA.id, t.id);
  jsonEq(getClip(song, t.id, segA.id), new Array(32).fill(null));
  jsonEq(segA.hiddenTracks, [t.id]);
  jsonEq(getClip(song, t.id, segB.id),
    [{ pitch: 60, velocity: 100 }, ...new Array(31).fill(null)]); // other segment untouched

  // serialization carries the new fields
  const back = deserializeSong(serializeSong(song));
  jsonEq(back.segments[0].soundOverrides, { [t.id]: ov });
  jsonEq(back.segments[0].hiddenTracks, [t.id]);

  // legacy save (fields absent) still validates and gains defaults
  const legacy = JSON.parse(serializeSong(song));
  for (const s of legacy.segments) { delete s.soundOverrides; delete s.hiddenTracks; }
  const legacyBack = deserializeSong(JSON.stringify(legacy));
  assert.ok(legacyBack, 'legacy song validates');
  jsonEq(legacyBack.segments.map((s) => s.soundOverrides), [{}, {}]);
  jsonEq(legacyBack.segments.map((s) => s.hiddenTracks), [[], []]);

  // malformed overrides/hidden → rejected
  const mutate = (patch) => {
    const s = JSON.parse(serializeSong(createSong()));
    Object.assign(s.segments[0], patch);
    return deserializeSong(JSON.stringify(s));
  };
  assert.equal(mutate({ soundOverrides: [] }), null);
  assert.equal(mutate({ soundOverrides: 'x' }), null);
  assert.equal(mutate({ soundOverrides: { [t.id]: { kind: 'nope' } } }), null);
  assert.equal(mutate({ soundOverrides: { [t.id]: { kind: 'gm', program: 200 } } }), null);
  assert.equal(mutate({ hiddenTracks: 'x' }), null);
  assert.equal(mutate({ hiddenTracks: [1] }), null);
  // valid drum override survives
  const okSong = mutate({ soundOverrides: { [t.id]: { kind: 'drum', gmKey: 38 } } });
  assert.ok(okSong);
  jsonEq(okSong.segments[0].soundOverrides, { [t.id]: { kind: 'drum', gmKey: 38 } });
}


// ---------- setCell hardening + removeTrack cleanup ----------
{
  const song = createSong();
  const t = addTrack(song, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  setCell(song, t.id, segId, 0, { pitch: NaN, velocity: undefined });
  const cell = song.tracks[0].clips[segId][0];
  assert.equal(cell.pitch, 60, 'non-finite pitch falls back to middle C');
  assert.equal(cell.velocity, 100, 'non-finite velocity falls back to 100');
  assert.ok(deserializeSong(JSON.stringify(song)), 'song with NaN input stays loadable');
}
{
  const song = createSong();
  const t0 = addTrack(song, { kind: 'gm', program: 0 });
  const t1 = addTrack(song, { kind: 'gm', program: 32 });
  const segId = song.segments[0].id;
  setSegHidden(song, segId, t1.id, true);
  setSegSound(song, segId, t1.id, { kind: 'gm', program: 40 });
  removeTrack(song, t1.id);
  assert.equal(song.segments[0].hiddenTracks.includes(t1.id), false, 'stale hidden ids are cleaned');
  assert.equal(song.segments[0].soundOverrides[t1.id], undefined, 'stale overrides are cleaned');
}

// ---------- extend flags in runLengthAt ----------
{
  const clip = [{ pitch: 60 }, { pitch: 60, extend: 1 }, { pitch: 60 }];
  assert.equal(runLengthAt(clip, 0), 1, 'a break stops a run before it');
  assert.equal(runLengthAt(clip, 1), 1, 'a break cell is its own note');
  assert.equal(runLengthAt(clip, 2), 1);
  const tied = [{ pitch: 60 }, { pitch: 60, extend: 2 }];
  assert.equal(runLengthAt(tied, 0), 2, 'a same-pitch tie still reads as one held note');
}

console.log('model.test.js: OK');