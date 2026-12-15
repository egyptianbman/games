// SoundBlocks presets tests — plain script, throws on failure.
import { strict as assert } from 'node:assert';
import { DEMOS, STYLES, surpriseSegment } from '../src/presets.js';
import {
  serializeSong, deserializeSong, SCALES, DRUM_PIECES, MAX_TRACKS,
  createSong, addTrack, getClip, setCell,
} from '../src/model.js';

const isDrum = (t) => t.sound.kind === 'drum';
const clipOf = (song, trackId, segId) => getClip(song, trackId, segId);

// NB: arrays from imported modules carry Bun's module-realm prototype, which
// strict deepEqual rejects — compare via JSON instead.
const jsonEq = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

// ---------- DEMOS shape ----------
jsonEq(STYLES, ['pop', 'funk', 'march', 'chill']);
assert.equal(DEMOS.length, 4);
jsonEq(DEMOS.map((d) => d.id), ['happy-loop', 'lofi-chill', 'epic-march', 'space-funk']);

for (const demo of DEMOS) {
  const song = demo.build();

  // valid song per the model contract
  const round = deserializeSong(serializeSong(song));
  assert.ok(round, `${demo.id}: serializes + validates`);
  assert.equal(round.title, demo.title);

  // track mix: ≥3 distinct drum-piece rows + ≥1 melodic row
  const drums = song.tracks.filter(isDrum);
  const melodic = song.tracks.filter((t) => !isDrum(t));
  assert.ok(drums.length >= 3, `${demo.id}: ≥3 drum rows (got ${drums.length})`);
  assert.equal(new Set(drums.map((t) => t.sound.gmKey)).size, drums.length,
    `${demo.id}: distinct drum pieces`);
  for (const t of drums) {
    assert.ok(DRUM_PIECES.some((d) => d.gmKey === t.sound.gmKey),
      `${demo.id}: gmKey ${t.sound.gmKey} is a known drum piece`);
  }
  assert.ok(melodic.length >= 1, `${demo.id}: ≥1 melodic track`);

  // musical invariants: everything in key
  const steps = SCALES[song.scale];
  for (const seg of song.segments) {
    for (const t of song.tracks) {
      for (const c of clipOf(song, t.id, seg.id)) {
        if (!c) continue;
        if (isDrum(t)) {
          assert.equal(c.pitch, t.sound.gmKey, `${demo.id}: drum pitch = gmKey`);
        } else {
          assert.ok(steps.includes(((c.pitch - song.key) % 12 + 12) % 12),
            `${demo.id}: pitch ${c.pitch} in ${song.key}/${song.scale}`);
        }
        assert.ok(c.velocity >= 1 && c.velocity <= 127);
      }
    }
  }

  // non-empty: drums and melody actually have cells
  const nonEmpty = song.tracks.some((t) => clipOf(song, t.id, song.segments[0].id).some(Boolean));
  assert.ok(nonEmpty, `${demo.id}: has cells`);

  // deterministic: same build → identical cells + structure (ids are uuids)
  const structure = (s) => JSON.stringify({
    tempo: s.tempo, key: s.key, scale: s.scale,
    segments: s.segments.map((g) => [g.name, g.measures, g.repeat, g.loop]),
    tracks: s.tracks.map((t) => [t.name, t.sound, s.segments.map((g) => t.clips[g.id])]),
  });
  const again = demo.build();
  assert.equal(structure(again), structure(song), `${demo.id}: deterministic`);
}

// ---------- per-plan demo specifics ----------
{
  const happy = DEMOS[0].build();
  assert.equal(happy.tempo, 120);
  assert.equal(happy.key, 0);
  assert.equal(happy.scale, 'major');
  assert.equal(happy.segments.length, 2);
  assert.equal(happy.segments[1].repeat, 2, 'second segment exercises repeat: 2');
  assert.ok(happy.tracks.length >= 6 && happy.tracks.length <= 8,
    `Happy Loop has 6-8 tracks (got ${happy.tracks.length})`);
  // I–V–vi–IV: bass root of bar 1 is C (36), bar 2 G (43), bar 3 A (45), bar 4 F (41)
  const bass = happy.tracks.find((t) => !isDrum(t) && t.sound.program >= 32 && t.sound.program <= 39);
  const bassClip = clipOf(happy, bass.id, happy.segments[0].id);
  assert.equal(bassClip[0].pitch, 36);
  assert.equal(bassClip[8].pitch, 43);
  assert.equal(bassClip[16].pitch, 45);
  assert.equal(bassClip[24].pitch, 41);

  const march = DEMOS[2].build();
  assert.equal(march.tempo, 112);
  const snareRow = march.tracks.find((t) => isDrum(t) && t.sound.gmKey === 38);
  const snareCells = clipOf(march, snareRow.id, march.segments[0].id).filter(Boolean);
  assert.ok(snareCells.length >= 16, 'Epic March: snare emphasis (16th feel)');

  const funk = DEMOS[3].build();
  assert.equal(funk.key, 4);
  assert.equal(funk.scale, 'minor');
  assert.equal(funk.tempo, 100);
  // syncopation: kick hits off the beat grid (odd 8th steps)
  const kick = funk.tracks.find((t) => isDrum(t) && t.sound.gmKey === 36);
  const kickClip = clipOf(funk, kick.id, funk.segments[0].id);
  assert.ok(kickClip.some((c, i) => c && i % 8 !== 0 && i % 8 !== 4), 'Space Funk syncopated');
}

// ---------- surpriseSegment ----------
{
  // empty song gains Kick/Snare/Hat + bass + melody
  const song = createSong({ title: 'Surprise' });
  const segId = song.segments[0].id;
  const { addedTracks } = surpriseSegment(song, segId, 'pop', 42);
  assert.ok(addedTracks.length >= 3, `adds kit tracks (got ${addedTracks.length})`);
  assert.ok(song.tracks.some((t) => isDrum(t) && t.sound.gmKey === 36));
  assert.ok(song.tracks.some((t) => !isDrum(t)));

  // determinism: same seed → identical patterns (ids are uuids; compare cells)
  const patternOf = (song) => JSON.stringify(song.tracks.map((t) =>
    song.segments.map((s) => getClip(song, t.id, s.id))));
  const a = createSong(); const b = createSong();
  const r1 = surpriseSegment(a, a.segments[0].id, 'funk', 7);
  const r2 = surpriseSegment(b, b.segments[0].id, 'funk', 7);
  jsonEq(r1.addedTracks, r2.addedTracks);
  assert.equal(patternOf(a), patternOf(b));

  // different seed → different pattern
  const c = createSong();
  surpriseSegment(c, c.segments[0].id, 'funk', 8);
  assert.notEqual(patternOf(a), patternOf(c));

  // every style runs and lands in key
  for (const style of STYLES) {
    const s = createSong({ key: 2, scale: 'minor' });
    surpriseSegment(s, s.segments[0].id, style, 123);
    const steps = SCALES[s.scale];
    for (const t of s.tracks) {
      for (const cell of clipOf(s, t.id, s.segments[0].id)) {
        if (!cell) continue;
        if (isDrum(t)) assert.equal(cell.pitch, t.sound.gmKey);
        else assert.ok(steps.includes(((cell.pitch - s.key) % 12 + 12) % 12),
          `${style}: pitch ${cell.pitch} in key`);
      }
    }
    // pattern actually filled
    assert.ok(s.tracks.some((t) => clipOf(s, t.id, s.segments[0].id).some(Boolean)),
      `${style}: cells placed`);
  }

  // re-running on a demo song fills existing tracks, adds nothing new
  const demo = DEMOS[1].build();
  const segId2 = demo.segments[1].id;
  const before = demo.tracks.length;
  const res = surpriseSegment(demo, segId2, 'chill', 5);
  assert.equal(demo.tracks.length, before, 'no new tracks when kit+bass+melody exist');
  const drumsWithCells = demo.tracks.filter((t) =>
    clipOf(demo, t.id, segId2).some(Boolean)).length;
  assert.ok(drumsWithCells >= 3, 'surprise fills ≥3 rows');

  // MAX_TRACKS respected: full song → no throw, no additions
  const full = createSong();
  for (let i = 0; i < MAX_TRACKS; i += 1) addTrack(full, { kind: 'gm', program: i });
  const res2 = surpriseSegment(full, full.segments[0].id, 'pop', 1);
  assert.equal(res2.addedTracks.length, 0);
  assert.equal(full.tracks.length, MAX_TRACKS);

  // unknown segment → no-op
  const bad = createSong();
  jsonEq(surpriseSegment(bad, 'ghost', 'pop', 1), { addedTracks: [] });
}

console.log('presets.test.js: OK');