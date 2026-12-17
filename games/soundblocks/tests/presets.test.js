// SoundBlocks presets tests — plain script, throws on failure.
// DEMOS are randomized per build (each rolls a song inside its family);
// surpriseSegment returns the style name it used and rewrites one segment.
import { strict as assert } from 'node:assert';
import { DEMOS, STYLES, surpriseSegment } from '../src/presets.js';
import {
  serializeSong, deserializeSong, SCALES, MAX_TRACKS,
  createSong, addTrack, getClip, insertSegment,
} from '../src/model.js';
import { GM_DRUM_KEYS } from '../src/gm-data.js';

const isDrum = (t) => t.sound.kind === 'drum';
const clipOf = (song, trackId, segId) => getClip(song, trackId, segId);

// NB: arrays from imported modules carry Bun's module-realm prototype, which
// strict deepEqual rejects — compare via JSON instead.
const jsonEq = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

// content signature ignoring uuids — used to prove two builds differ
const structure = (s) => JSON.stringify({
  tempo: s.tempo, key: s.key, scale: s.scale,
  segments: s.segments.map((g) => [g.name, g.measures, g.tempo ?? 0, g.repeat, g.loop]),
  tracks: s.tracks.map((t) => [t.sound, s.segments.map((g) => t.clips[g.id])]),
});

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

  // structure: 2-3 sections, plausible tempo
  assert.ok(song.segments.length >= 2 && song.segments.length <= 3,
    `${demo.id}: 2-3 sections (got ${song.segments.length})`);
  assert.ok(song.tempo >= 60 && song.tempo <= 140, `${demo.id}: tempo ${song.tempo} in band`);
  for (const seg of song.segments) {
    assert.ok(seg.tempo === undefined || (seg.tempo > 0 && seg.tempo <= 220),
      `${demo.id}: section tempo override sane`);
  }

  // track mix: kick/snare/hat rows + bass + melodic rows
  const drums = song.tracks.filter(isDrum);
  const melodic = song.tracks.filter((t) => !isDrum(t));
  assert.ok(drums.length >= 3, `${demo.id}: ≥3 drum rows (got ${drums.length})`);
  assert.equal(new Set(drums.map((t) => t.sound.gmKey)).size, drums.length,
    `${demo.id}: distinct drum pieces`);
  for (const t of drums) {
    assert.ok(GM_DRUM_KEYS.some((d) => d.gmKey === t.sound.gmKey),
      `${demo.id}: gmKey ${t.sound.gmKey} is a known drum piece`);
  }
  assert.ok(melodic.length >= 3, `${demo.id}: ≥3 melodic tracks (bass+comp+lead, got ${melodic.length})`);
  assert.ok(song.tracks.length <= MAX_TRACKS, `${demo.id}: within MAX_TRACKS`);

  // musical invariants: everything in key, velocities sane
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

  // non-empty
  assert.ok(song.tracks.some((t) => song.segments.some((g) => clipOf(song, t.id, g.id).some(Boolean))),
    `${demo.id}: has cells`);

  // randomized: two builds of the same demo differ
  assert.notEqual(structure(demo.build()), structure(song),
    `${demo.id}: two builds differ`);
}

// section tempo overrides actually occur across builds (70% per section)
{
  let sawOverride = false;
  for (let i = 0; i < 10 && !sawOverride; i += 1) {
    const song = DEMOS[0].build();
    if (song.segments.some((g, k) => k > 0 && g.tempo > 0)) sawOverride = true;
  }
  assert.ok(sawOverride, 'some build has a per-section tempo override');
}

// ---------- surpriseSegment ----------
{
  // empty song gains kit + bass + melody; returns the style string
  const song = createSong({ title: 'Surprise' });
  const used = surpriseSegment(song, song.segments[0].id, 'pop', 42);
  assert.equal(used, 'pop', 'returns the style used');
  assert.ok(song.tracks.length >= 3, 'adds drum + bass + melody rows');
  assert.ok(song.tracks.some((t) => isDrum(t)), 'has drums');
  assert.ok(song.tracks.some((t) => !isDrum(t)), 'has melodic');

  // style omitted → random pick from STYLES
  for (let i = 0; i < 12; i += 1) {
    const s = createSong();
    assert.ok(STYLES.includes(surpriseSegment(s, s.segments[0].id)),
      'unstyled surprise returns a STYLES member');
  }

  const pat = (s) => JSON.stringify(s.tracks.map((t) => s.segments.map((g) => getClip(s, t.id, g.id))));

  // determinism: same (style, seed) → identical cells
  const a = createSong();
  const b = createSong();
  surpriseSegment(a, a.segments[0].id, 'funk', 7);
  surpriseSegment(b, b.segments[0].id, 'funk', 7);
  assert.equal(pat(a), pat(b), 'same seed → same pattern');

  // different seed → different pattern
  const c = createSong();
  surpriseSegment(c, c.segments[0].id, 'funk', 8);
  assert.notEqual(pat(a), pat(c), 'different seed → different pattern');

  // consecutive unseeded calls feel different
  const d1 = createSong();
  const d2 = createSong();
  surpriseSegment(d1, d1.segments[0].id);
  surpriseSegment(d2, d2.segments[0].id);
  assert.notEqual(pat(d1), pat(d2), 'unseeded consecutive calls differ');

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
    assert.ok(s.tracks.some((t) => clipOf(s, t.id, s.segments[0].id).some(Boolean)),
      `${style}: cells placed`);
  }

  // writes ONLY the target segment; key/scale are global and untouched
  const song2 = createSong({ key: 2, scale: 'minor' });
  const s0 = song2.segments[0].id;
  const s1 = insertSegment(song2).id;
  surpriseSegment(song2, s1, 'chill', 3);
  // snapshot by id: a later surprise may ADD tracks (which get empty clips
  // on every segment) — pre-existing tracks' s1 cells must not change
  const ids = song2.tracks.map((t) => t.id);
  const snapS1 = () => JSON.stringify(ids.map((id) => clipOf(song2, id, s1)));
  const before = snapS1();
  surpriseSegment(song2, s0, 'march', 4);
  assert.equal(snapS1(), before, 'other segment untouched');
  assert.ok(song2.tracks.some((t) => clipOf(song2, t.id, s0).some(Boolean)),
    'target segment filled');
  assert.equal(`${song2.key}/${song2.scale}`, '2/minor', 'key/scale untouched');

  // MAX_TRACKS respected: full song → no throw, no additions, still returns style
  const full = createSong();
  for (let i = 0; i < MAX_TRACKS; i += 1) addTrack(full, { kind: 'gm', program: i });
  const fullUsed = surpriseSegment(full, full.segments[0].id, 'pop', 1);
  assert.equal(fullUsed, 'pop');
  assert.equal(full.tracks.length, MAX_TRACKS);

  // unknown segment → no-op, still returns the style
  const bad = createSong();
  assert.equal(surpriseSegment(bad, 'ghost', 'pop', 1), 'pop');
}

console.log('presets.test.js: OK');