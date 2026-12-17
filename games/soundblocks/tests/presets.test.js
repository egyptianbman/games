// SoundBlocks presets tests — plain script, throws on failure.
// DEMOS are randomized per build (each rolls a song inside its family);
// surpriseSegment returns the style name it used and rewrites one segment.
// Model v2: tracks live inside segments — sections are independent.
import { strict as assert } from 'node:assert';
import { DEMOS, STYLES, surpriseSegment } from '../src/presets.js';
import {
  serializeSong, deserializeSong, SCALES, MAX_TRACKS, STEPS_PER_MEASURE,
  createSong, addTrack, insertSegment,
} from '../src/model.js';
import { GM_DRUM_KEYS } from '../src/gm-data.js';

const isDrum = (t) => t.sound.kind === 'drum';

// NB: arrays from imported modules carry Bun's module-realm prototype, which
// strict deepEqual rejects — compare via JSON instead.
const jsonEq = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

// content signature ignoring uuids — used to prove two builds differ
const structure = (s) => JSON.stringify({
  key: s.key, scale: s.scale,
  segments: s.segments.map((g) => [
    g.name, g.measures, g.tempo, g.repeat, g.loop,
    g.tracks.map((t) => [t.sound, t.clip]),
  ]),
});

// per-segment content signature (uuid-free) — used to prove isolation
const segSignature = (seg) => JSON.stringify(
  seg.tracks.map((t) => [t.sound, t.name, t.clip]));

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

  // structure: 2-3 sections, every section carries its own tempo
  assert.ok(song.segments.length >= 2 && song.segments.length <= 3,
    `${demo.id}: 2-3 sections (got ${song.segments.length})`);
  for (const seg of song.segments) {
    assert.ok(seg.tempo >= 60 && seg.tempo <= 145,
      `${demo.id}: section tempo ${seg.tempo} in band`);
  }

  // per-section track mix: kick/snare/hat rows + bass + melodic rows
  for (const seg of song.segments) {
    const drums = seg.tracks.filter(isDrum);
    const melodic = seg.tracks.filter((t) => !isDrum(t));
    assert.ok(drums.length >= 3, `${demo.id}/${seg.name}: ≥3 drum rows (got ${drums.length})`);
    assert.equal(new Set(drums.map((t) => t.sound.gmKey)).size, drums.length,
      `${demo.id}/${seg.name}: distinct drum pieces`);
    for (const t of drums) {
      assert.ok(GM_DRUM_KEYS.some((d) => d.gmKey === t.sound.gmKey),
        `${demo.id}/${seg.name}: gmKey ${t.sound.gmKey} is a known drum piece`);
    }
    assert.ok(melodic.length >= 3,
      `${demo.id}/${seg.name}: ≥3 melodic tracks (bass+comp+lead, got ${melodic.length})`);
    assert.ok(seg.tracks.length <= MAX_TRACKS, `${demo.id}/${seg.name}: within MAX_TRACKS`);
  }

  // musical invariants: everything in key, velocities sane, clips in bounds
  const steps = SCALES[song.scale];
  for (const seg of song.segments) {
    for (const t of seg.tracks) {
      assert.equal(t.clip.length, seg.measures * STEPS_PER_MEASURE,
        `${demo.id}/${seg.name}: clip sized to measures`);
      for (const c of t.clip) {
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

  // non-empty: every section has its own cells (sections are independent)
  for (const seg of song.segments) {
    assert.ok(seg.tracks.some((t) => t.clip.some(Boolean)),
      `${demo.id}/${seg.name}: has cells`);
  }

  // randomized: two builds of the same demo differ
  assert.notEqual(structure(demo.build()), structure(song),
    `${demo.id}: two builds differ`);
}

// per-section tempo drift actually occurs across builds (70% per section)
{
  let sawDrift = false;
  for (let i = 0; i < 10 && !sawDrift; i += 1) {
    const song = DEMOS[0].build();
    if (song.segments.length > 1 && song.segments.some(
      (g, k) => k > 0 && g.tempo !== song.segments[0].tempo)) sawDrift = true;
  }
  assert.ok(sawDrift, 'some build has a per-section tempo drift');
}

// ---------- surpriseSegment ----------
{
  // empty song gains kit + bass + melody ON THE SEGMENT; returns the style string
  const song = createSong({ title: 'Surprise' });
  const seg = song.segments[0];
  const used = surpriseSegment(song, seg.id, 'pop', 42);
  assert.equal(used, 'pop', 'returns the style used');
  assert.ok(seg.tracks.length >= 3, 'adds drum + bass + melody rows to the segment');
  assert.ok(seg.tracks.some(isDrum), 'has drums');
  assert.ok(seg.tracks.some((t) => !isDrum(t)), 'has melodic');

  // style omitted → random pick from STYLES
  for (let i = 0; i < 12; i += 1) {
    const s = createSong();
    assert.ok(STYLES.includes(surpriseSegment(s, s.segments[0].id)),
      'unstyled surprise returns a STYLES member');
  }

  const pat = (s) => JSON.stringify(s.segments.map((g) => g.tracks.map((t) => [t.sound, t.clip])));

  // determinism: same (style, seed) → identical cells and instruments
  const a = createSong();
  const b = createSong();
  surpriseSegment(a, a.segments[0].id, 'funk', 7);
  surpriseSegment(b, b.segments[0].id, 'funk', 7);
  assert.equal(pat(a), pat(b), 'same seed → same pattern');

  // different seed → different pattern
  const c = createSong();
  surpriseSegment(c, c.segments[0].id, 'funk', 8);
  assert.notEqual(pat(a), pat(c), 'different seed → different pattern');

  // consecutive unseeded calls on the SAME segment feel different
  const d = createSong();
  const first = surpriseSegment(d, d.segments[0].id);
  const before = pat(d);
  surpriseSegment(d, d.segments[0].id);
  assert.notEqual(pat(d), before, 're-surprising the same segment differs');
  assert.ok(STYLES.includes(first));

  // every style runs and lands in key; clips sized to the segment
  for (const style of STYLES) {
    const s = createSong({ key: 2, scale: 'minor' });
    surpriseSegment(s, s.segments[0].id, style, 123);
    const steps = SCALES[s.scale];
    for (const t of s.segments[0].tracks) {
      assert.equal(t.clip.length, s.segments[0].measures * STEPS_PER_MEASURE,
        `${style}: clip sized to measures`);
      for (const cell of t.clip) {
        if (!cell) continue;
        if (isDrum(t)) assert.equal(cell.pitch, t.sound.gmKey);
        else assert.ok(steps.includes(((cell.pitch - s.key) % 12 + 12) % 12),
          `${style}: pitch ${cell.pitch} in key`);
      }
    }
    assert.ok(s.segments[0].tracks.some((t) => t.clip.some(Boolean)),
      `${style}: cells placed`);
  }

  // per-section isolation: surprising seg A leaves seg B's tracks (sounds +
  // cells) completely untouched — tracks are per segment in v2
  const song2 = createSong({ key: 2, scale: 'minor' });
  const s0 = song2.segments[0];
  const s1 = insertSegment(song2);
  surpriseSegment(song2, s0.id, 'funk', 7);
  surpriseSegment(song2, s1.id, 'chill', 3);
  const s1Before = segSignature(s1);
  const s1Ids = s1.tracks.map((t) => t.id);
  surpriseSegment(song2, s0.id, 'march', 4);
  assert.equal(segSignature(s1), s1Before, 'other segment content untouched');
  jsonEq(s1.tracks.map((t) => t.id), s1Ids, 'other segment track ids untouched');
  assert.ok(s0.tracks.some((t) => t.clip.some(Boolean)), 'target segment filled');
  assert.equal(`${song2.key}/${song2.scale}`, '2/minor', 'key/scale untouched');

  // MAX_TRACKS respected: full segment → no throw, no additions, still returns style
  const full = createSong();
  for (let i = 0; i < MAX_TRACKS; i += 1) {
    addTrack(full, full.segments[0].id, { kind: 'gm', program: i });
  }
  const fullUsed = surpriseSegment(full, full.segments[0].id, 'pop', 1);
  assert.equal(fullUsed, 'pop');
  assert.equal(full.segments[0].tracks.length, MAX_TRACKS);

  // unknown segment → no-op, still returns the style
  const bad = createSong();
  assert.equal(surpriseSegment(bad, 'ghost', 'pop', 1), 'pop');
}

console.log('presets.test.js: OK');
