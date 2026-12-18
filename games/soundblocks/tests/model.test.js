// SoundBlocks model tests — plain script, throws on failure.
// Run: await import('.../tests/model.test.js') in the eval JS kernel (Bun).
import { strict as assert } from 'node:assert';
import {
  STEPS_PER_MEASURE, MAX_TRACKS, SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS,
  createSong, defaultSegment, newId, addTrack, removeTrack, moveTrack, updateTrack,
  insertSegment, duplicateSegment, removeSegment, moveSegment,
  setSegmentRepeat, setSegmentLoop, renameSegment, setSegmentMeasures,
  getClip, setCell, clearClip, runLengthAt, scalePitches, snapToScale,
  createHistory, serializeSong, deserializeSong,
} from '../src/model.js';

// ---------- data tables ----------
// NB: arrays created inside imported modules carry Bun's module-realm
// prototype, which strict deepEqual rejects — compare via JSON/join instead.
const jsonEq = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);
const nulls = (n) => new Array(n).fill(null);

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
  assert.equal(song.version, 2);
  assert.equal(song.title, 'Untitled');
  assert.equal(song.segments[0].tempo, 120);
  assert.equal(song.key, 0);
  assert.equal(song.scale, 'major');
  assert.equal(song.tracks, undefined, 'no global track list');
  assert.equal(song.segments.length, 1);
  assert.equal(song.activeSegmentId, song.segments[0].id);
  const seg = song.segments[0];
  assert.equal(seg.name, 'Section 1');
  assert.equal(seg.measures, 2);
  assert.equal(seg.repeat, 1);
  assert.equal(seg.loop, false);
  jsonEq(seg.tracks, [], 'segment starts empty');
  assert.equal(seg.soundOverrides, undefined);
  assert.equal(seg.hiddenTracks, undefined);
  const d = defaultSegment(3);
  assert.equal(d.name, 'Section 4');
  const custom = createSong({ title: 'X', tempo: 90, key: 2, scale: 'minor' });
  assert.equal(custom.title, 'X');
  assert.equal(custom.key, 2);
  assert.equal(custom.scale, 'minor');
  assert.equal(createSong({ scale: 'bogus' }).scale, 'major');
  assert.equal(typeof newId(), 'string');
  assert.notEqual(newId(), newId());
}

// ---------- addTrack / removeTrack / updateTrack ----------
{
  const song = createSong();
  const seg = song.segments[0];
  const t1 = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  assert.equal(t1.name, 'Acoustic Grand Piano');
  assert.equal(t1.mute, false);
  assert.equal(t1.solo, false);
  jsonEq(t1.sound, { kind: 'gm', program: 0 });
  jsonEq(t1.clip, nulls(16), 'clip fills the segment measures');
  const t2 = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  assert.equal(t2.name, 'Acoustic Grand Piano 2', 'deduped name');
  const t3 = addTrack(song, seg.id, { kind: 'drum', gmKey: 36 });
  assert.equal(t3.name, 'Kick');
  // colors rotate through the palette
  assert.equal(t2.color, TRACK_COLORS[1]);
  // unknown segment: null, no throw
  assert.equal(addTrack(song, 'nope', { kind: 'gm', program: 0 }), null);

  updateTrack(song, seg.id, t1.id, { name: 'Rhodes', mute: true, solo: true });
  assert.equal(seg.tracks[0].name, 'Rhodes');
  assert.equal(seg.tracks[0].mute, true);
  assert.equal(seg.tracks[0].solo, true);
  // a section's instrument IS its track.sound
  updateTrack(song, seg.id, t1.id, { sound: { kind: 'gm', program: 40 } });
  jsonEq(seg.tracks[0].sound, { kind: 'gm', program: 40 });

  removeTrack(song, seg.id, t1.id);
  assert.equal(seg.tracks.length, 2);
  removeTrack(song, seg.id, 'nope'); // no-op, no throw
  removeTrack(song, 'no-seg', t2.id); // no-op, no throw
}

// ---------- per-section isolation (the whole point of v2) ----------
{
  const song = createSong();
  const s1 = song.segments[0];
  const s2 = insertSegment(song);

  // add to section 1 only: section 2 must NOT see the instrument
  const t = addTrack(song, s1.id, { kind: 'gm', program: 0 });
  setCell(song, s1.id, t.id, 0, { pitch: 60, velocity: 100 });
  jsonEq(s2.tracks, [], 'section 2 has no tracks');

  // names dedupe per segment, not globally
  const t2 = addTrack(song, s2.id, { kind: 'gm', program: 0 });
  assert.equal(t2.name, 'Acoustic Grand Piano', 'name scoped per segment');
}
{
  // removing in section 4 leaves section 3's instrument (and cells) alone
  const song = createSong();
  const segs = [song.segments[0]];
  for (let i = 0; i < 3; i += 1) segs.push(insertSegment(song));
  const tracks = segs.map((seg) => addTrack(song, seg.id, { kind: 'gm', program: 0 }));
  setCell(song, segs[2].id, tracks[2].id, 0, { pitch: 64, velocity: 90 });
  setCell(song, segs[3].id, tracks[3].id, 0, { pitch: 60, velocity: 100 });

  removeTrack(song, segs[3].id, tracks[3].id);
  jsonEq(segs[3].tracks, [], 'section 4 row gone');
  jsonEq(segs[2].tracks.map((x) => x.id), [tracks[2].id], 'section 3 untouched');
  assert.equal(getClip(song, segs[2].id, tracks[2].id)[0].pitch, 64,
    'section 3 cells untouched');
}

// ---------- moveTrack (reorder within one segment) ----------
{
  const song = createSong();
  const seg = song.segments[0];
  const a = addTrack(song, seg.id, { kind: 'gm', program: 48 });
  const b = addTrack(song, seg.id, { kind: 'gm', program: 32 });
  const c = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  moveTrack(song, seg.id, c.id, -1);
  jsonEq(seg.tracks.map((t) => t.id), [a.id, c.id, b.id]);
  moveTrack(song, seg.id, a.id, -1); // top edge: no-op
  jsonEq(seg.tracks.map((t) => t.id), [a.id, c.id, b.id]);
  moveTrack(song, seg.id, b.id, 1); // bottom edge: no-op
  jsonEq(seg.tracks.map((t) => t.id), [a.id, c.id, b.id]);
  moveTrack(song, seg.id, 'nope', 1); // unknown id: no-op, no throw
  moveTrack(song, 'no-seg', a.id, 1); // unknown segment: no-op, no throw
  jsonEq(seg.tracks.map((t) => t.id), [a.id, c.id, b.id]);
}

// ---------- MAX_TRACKS bounds a segment, returns null ----------
{
  const song = createSong();
  const seg = song.segments[0];
  for (let i = 0; i < MAX_TRACKS; i += 1) addTrack(song, seg.id, { kind: 'gm', program: i % 128 });
  assert.equal(seg.tracks.length, MAX_TRACKS);
  assert.equal(addTrack(song, seg.id, { kind: 'gm', program: 0 }), null, 'full segment → null');
  const other = insertSegment(song);
  assert.ok(addTrack(song, other.id, { kind: 'gm', program: 0 }), 'other segment unaffected');
}

// ---------- cell.ramp + runLengthAt ----------
{
  const song = createSong();
  const t = addTrack(song, song.segments[0].id, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  const clip = getClip(song, segId, t.id);
  setCell(song, segId, t.id, 0, { pitch: 60, velocity: 100 });
  setCell(song, segId, t.id, 1, { pitch: 60, velocity: 100, ramp: 1 });
  setCell(song, segId, t.id, 2, { pitch: 60, velocity: 100, ramp: 2 });
  setCell(song, segId, t.id, 3, { pitch: 60, velocity: 100, ramp: 9 }); // invalid → dropped
  setCell(song, segId, t.id, 4, { pitch: 62, velocity: 100 });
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
  assert.equal(back.segments[0].tracks[0].clip[1].ramp, 1);
  const bad = JSON.parse(serializeSong(song));
  bad.segments[0].tracks[0].clip[1].ramp = 5;
  assert.equal(deserializeSong(JSON.stringify(bad)), null, 'bad ramp rejected');
}

// ---------- per-section tempo (validation) ----------
{
  const song = createSong();
  addTrack(song, song.segments[0].id, { kind: 'gm', program: 0 });
  song.segments[0].tempo = 140;
  assert.ok(deserializeSong(serializeSong(song)), 'positive seg tempo valid');
  song.segments[0].tempo = 0;
  assert.equal(deserializeSong(serializeSong(song)), null, 'zero rejected');
  song.segments[0].tempo = undefined;
  assert.equal(deserializeSong(serializeSong(song)), null, 'absent rejected');
  song.segments[0].tempo = 120;
  song.segments[0].tempo = -1;
  assert.equal(deserializeSong(serializeSong(song)), null, 'negative rejected');
}

// ---------- segment ops ----------
{
  const song = createSong();
  const t = addTrack(song, song.segments[0].id, { kind: 'gm', program: 0 });
  const s0 = song.segments[0];

  const s1 = insertSegment(song);
  assert.equal(song.segments.length, 2);
  assert.equal(s1.name, 'Section 2');
  jsonEq(s1.tracks, [], 'inserted segment is empty');

  const s2 = insertSegment(song, s1.id); // after s1
  assert.equal(song.segments[1].id, s1.id);
  assert.equal(song.segments[2].id, s2.id);

  const dup = duplicateSegment(song, s0.id);
  assert.equal(song.segments.length, 4);
  assert.equal(song.segments[1].id, dup.id, 'copy placed after source');
  assert.equal(getClip(song, dup.id, t.id)[3], null, 'fresh segment starts empty');
  setCell(song, s0.id, t.id, 3, { pitch: 64, velocity: 100 });
  const dup2 = duplicateSegment(song, s0.id);
  assert.equal(getClip(song, dup2.id, t.id)[3].pitch, 64, 'cells copied');
  setCell(song, s0.id, t.id, 5, { pitch: 67, velocity: 90 });
  assert.equal(getClip(song, dup2.id, t.id)[5], null, 'copy is independent');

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

  // measures: pad/truncate this segment's tracks only
  const other = addTrack(song, s2.id, { kind: 'gm', program: 48 });
  setSegmentMeasures(song, s0.id, 4); // 16 → 32 steps, padded with null
  assert.equal(getClip(song, s0.id, t.id).length, 32);
  assert.equal(getClip(song, s0.id, t.id)[5].pitch, 67);
  assert.equal(getClip(song, s2.id, other.id).length, 16, 'other segment untouched');
  setSegmentMeasures(song, s0.id, 8); // 32 → 64 steps, padded with null
  assert.equal(getClip(song, s0.id, t.id).length, 64);
  assert.equal(getClip(song, s0.id, t.id)[40], null);
  setSegmentMeasures(song, s0.id, 12); // open range: any whole-measure count
  assert.equal(song.segments.find((s) => s.id === s0.id).measures, 12);
  setSegmentMeasures(song, s0.id, 0); // invalid
  assert.equal(song.segments.find((s) => s.id === s0.id).measures, 12);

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
  const t = addTrack(song, song.segments[0].id, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  assert.equal(getClip(song, segId, t.id).length, 16);

  setCell(song, segId, t.id, 0, { pitch: 60, velocity: 100 });
  setCell(song, segId, t.id, 0, { pitch: 62, velocity: 80 }); // update
  jsonEq(getClip(song, segId, t.id)[0], { pitch: 62, velocity: 80 });
  setCell(song, segId, t.id, 0, null); // remove
  assert.equal(getClip(song, segId, t.id)[0], null);

  // out-of-range = no-op, never throws
  for (const bad of [-1, 32, 100, 1.5, NaN, '3']) {
    setCell(song, segId, t.id, bad, { pitch: 60, velocity: 100 });
  }
  assert.ok(getClip(song, segId, t.id).every((c) => c === null));
  setCell(song, segId, 'no-track', 0, { pitch: 60, velocity: 1 }); // no-op
  setCell(song, 'no-seg', t.id, 0, { pitch: 60, velocity: 1 }); // no-op
  assert.deepEqual(getClip(song, 'no-seg', t.id), [], 'missing clip → []');

  // velocity clamped
  setCell(song, segId, t.id, 1, { pitch: 60, velocity: 999 });
  assert.equal(getClip(song, segId, t.id)[1].velocity, 127);

  // clip indexing across segment-measure changes: measure=floor(i/8), step=i%8
  setSegmentMeasures(song, segId, 2);
  setCell(song, segId, t.id, 9, { pitch: 64, velocity: 90 }); // measure 1, step 1
  assert.equal(Math.floor(9 / STEPS_PER_MEASURE), 1);
  assert.equal(9 % STEPS_PER_MEASURE, 1);
  assert.equal(getClip(song, segId, t.id)[9].pitch, 64);
  setSegmentMeasures(song, segId, 4);
  assert.equal(getClip(song, segId, t.id)[9].pitch, 64, 'index 9 unchanged after grow');

  setCell(song, segId, t.id, 4, { pitch: 60, velocity: 50 });
  clearClip(song, segId, t.id);
  assert.ok(getClip(song, segId, t.id).every((c) => c === null));

  // range clear: [fromStep, toStep) — partial clear keeps before-range cells,
  // drops at/after from, respects the exclusive to
  for (let i = 0; i < 8; i += 1) setCell(song, segId, t.id, i, { pitch: 60 + i, velocity: 100 });
  clearClip(song, segId, t.id, 2, 5);
  const clip = getClip(song, segId, t.id);
  assert.equal(clip[0].pitch, 60, 'before range kept');
  assert.equal(clip[1].pitch, 61, 'before range kept');
  for (let i = 2; i < 5; i += 1) assert.equal(clip[i], null, `in-range ${i} cleared`);
  assert.equal(clip[5].pitch, 65, 'exclusive to: step 5 kept');
  assert.equal(clip[7].pitch, 67, 'past to kept');
  // 4-arg call still clears to the end (presets.js / plain anchor)
  clearClip(song, segId, t.id, 6);
  assert.equal(clip[5].pitch, 65, 'before from kept');
  assert.ok(clip.slice(6).every((c) => c === null), 'from → end cleared');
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
  const t = addTrack(song, song.segments[0].id, { kind: 'gm', program: 0 });
  const segId = song.segments[0].id;
  const h = createHistory(song);
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);

  h.edit((s) => setCell(s, segId, t.id, 0, { pitch: 60, velocity: 100 }));
  assert.equal(getClip(h.song, segId, t.id)[0].pitch, 60);
  assert.equal(h.canUndo, true);

  h.edit((s) => setCell(s, segId, t.id, 1, { pitch: 62, velocity: 100 }));
  assert.equal(h.undo(), true);
  assert.equal(getClip(h.song, segId, t.id)[1], null, 'undo removes cell 1');
  assert.equal(getClip(h.song, segId, t.id)[0].pitch, 60);
  assert.equal(h.undo(), true);
  assert.equal(getClip(h.song, segId, t.id)[0], null, 'undo removes cell 0');
  assert.equal(h.canUndo, false);
  assert.equal(h.undo(), false);

  assert.equal(h.redo(), true);
  assert.equal(getClip(h.song, segId, t.id)[0].pitch, 60);
  assert.equal(h.redo(), true);
  assert.equal(getClip(h.song, segId, t.id)[1].pitch, 62);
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

// ---------- serialize: new-shape round-trip ----------
{
  const song = createSong({ title: 'Round', tempo: 100, key: 2, scale: 'minor' });
  const seg = song.segments[0];
  const t = addTrack(song, seg.id, { kind: 'drum', gmKey: 36 });
  const m = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  setCell(song, seg.id, t.id, 0, { pitch: 36, velocity: 127 });
  setCell(song, seg.id, m.id, 7, { pitch: 62, velocity: 88 });
  const other = insertSegment(song);
  const t2 = addTrack(song, other.id, { kind: 'gm', program: 40 });
  setCell(song, other.id, t2.id, 3, { pitch: 64, velocity: 70 });

  const json = serializeSong(song);
  const back = deserializeSong(json);
  jsonEq(back, JSON.parse(JSON.stringify(song)));
  assert.equal(deserializeSong(serializeSong(back)) && true, true, 're-serializes cleanly');

  // garbage → null, never throws
  for (const bad of [
    '', 'null', '[]', '{}', '{', 'not json', '42', '"str"',
    JSON.stringify({ ...JSON.parse(json), version: 999 }),
    JSON.stringify({ ...JSON.parse(json), segments: JSON.parse(json).segments.map((x) => ({ ...x, tempo: -5 })) }),
    JSON.stringify({ ...JSON.parse(json), scale: 'dorian' }),
    JSON.stringify({ ...JSON.parse(json), key: 12 }),
    JSON.stringify({ ...JSON.parse(json), segments: 'x' }),
    JSON.stringify({ ...JSON.parse(json), activeSegmentId: 'ghost' }),
  ]) {
    assert.equal(deserializeSong(bad), null, `rejected: ${bad.slice(0, 40)}`);
  }
  // corrupt cell shape → null
  const broken = JSON.parse(json);
  broken.segments[0].tracks[0].clip[0] = { pitch: 36, velocity: 0 };
  assert.equal(deserializeSong(JSON.stringify(broken)), null);
  // corrupt track shape → null
  const badTrack = JSON.parse(json);
  badTrack.segments[0].tracks[0].sound = { kind: 'nope' };
  assert.equal(deserializeSong(JSON.stringify(badTrack)), null);
  // non-string input → null
  assert.equal(deserializeSong(null), null);
  assert.equal(deserializeSong(undefined), null);
  assert.equal(deserializeSong({}), null);
}

// ---------- migration: v1 (global tracks) → v2 (per-section) ----------
{
  const cell = { pitch: 60, velocity: 100 };
  const old = {
    version: 1,
    title: 'Old Song', tempo: 110, key: 0, scale: 'major',
    activeSegmentId: 'sA',
    tracks: [
      {
        id: 't1', name: 'Piano', color: '#abc', volume: 1, mute: true, solo: false,
        pitchCursor: 60, sound: { kind: 'gm', program: 0 },
        clips: { sA: [cell, ...nulls(15)], sB: nulls(32) },
      },
      {
        id: 't2', name: 'Kick', mute: false, solo: false,
        sound: { kind: 'drum', gmKey: 36 },
        // short clip (8 of 16 steps) → must be padded, not trusted
        clips: { sA: [cell], sB: nulls(32) },
      },
    ],
    segments: [
      {
        id: 'sA', name: 'Section 1', color: '#111', measures: 2, repeat: 2, loop: false,
        soundOverrides: { t1: { kind: 'gm', program: 40 } }, hiddenTracks: ['t2'],
      },
      { id: 'sB', name: 'Section 2', color: '#222', measures: 4, repeat: 1, loop: true },
    ],
  };
  const song = deserializeSong(JSON.stringify(old));
  assert.ok(song, 'v1 save migrates');
  assert.equal(song.version, 2);
  assert.equal(song.tracks, undefined, 'global list is gone');
  assert.equal(song.segments[0].soundOverrides, undefined);
  assert.equal(song.segments[0].hiddenTracks, undefined);

  const [a0, a1] = song.segments[0].tracks;
  jsonEq(a0.sound, { kind: 'gm', program: 40 }, 'section override becomes the instrument');
  assert.equal(a0.mute, true, 'mute copied from global track');
  jsonEq(a0.color, '#abc');
  assert.equal(a0.clip[0].pitch, 60, 'section A clip carried over');
  jsonEq(a1.sound, { kind: 'drum', gmKey: 36 });
  jsonEq(a1.clip, [cell, ...nulls(15)], 'short clip padded to 2 measures');

  const [b0, b1] = song.segments[1].tracks;
  jsonEq(b0.sound, { kind: 'gm', program: 0 }, 'no override → global sound');
  assert.equal(b0.mute, true, 'mute still copied in every section');
  jsonEq(b1.clip, nulls(32));

  // migrated song is a valid v2 save and round-trips unchanged
  jsonEq(deserializeSong(serializeSong(song)), JSON.parse(JSON.stringify(song)));
  // legacy garbage still rejected: v1 with no tracks array is not migratable
  assert.equal(deserializeSong(JSON.stringify({ ...old, tracks: 'x' })), null);
}

// ---------- setCell hardening ----------
{
  const song = createSong();
  addTrack(song, song.segments[0].id, { kind: 'gm', program: 0 });
  setCell(song, song.segments[0].id, song.segments[0].tracks[0].id, 0,
    { pitch: NaN, velocity: undefined });
  const cell = song.segments[0].tracks[0].clip[0];
  assert.equal(cell.pitch, 60, 'non-finite pitch falls back to middle C');
  assert.equal(cell.velocity, 100, 'non-finite velocity falls back to 100');
  assert.ok(deserializeSong(JSON.stringify(song)), 'song with NaN input stays loadable');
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
