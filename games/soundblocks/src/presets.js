// SoundBlocks — demo songs + surprise-segment generator.
// Both are RANDOM per call (mulberry32 seeded from clock^random by default):
// each demo build() rolls a fresh song inside its own style family, and
// consecutive Surprise presses feel completely different. Same (style, seed)
// is still deterministic, which keeps the tests honest.
//
// Model notes:
//   - the grid is 8th notes (STEPS_PER_MEASURE = 8) — "16th bursts" are
//     dense runs of consecutive steps, the fastest the grid can express;
//   - phrasing ties/breaks use cell.extend (2 = tie, held through the step;
//     1 = break, its own note);
//   - per-section tempo overrides are segment.tempo (0/absent = inherit);
//     sections keep independent instruments: overrides scope a row's sound to
//     one segment, and surprise writes overrides so it never leaks across.

import {
  createSong, addTrack, setCell, setSegmentRepeat, setSegmentLoop,
  setSegmentMeasures, snapToScale, scalePitches, insertSegment, clearClip,
  effSound, MAX_TRACKS,
} from './model.js';

export const STYLES = ['pop', 'funk', 'march', 'chill'];

// ---------- rng + small helpers ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Unseeded default: two calls in the same millisecond still differ.
const newSeed = () => (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1;

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const chance = (rng, p) => rng() < p;
const vel = (rng, base, spread = 10) =>
  Math.max(1, Math.min(127, base + int(rng, -Math.floor(spread / 2), Math.floor(spread / 2))));

const GM = (program) => ({ kind: 'gm', program });
const drum = (gmKey) => ({ kind: 'drum', gmKey });

function put(song, trackId, segId, notes) {
  for (const [i, pitch, velocity, extend] of notes) {
    setCell(song, trackId, segId, i, extend ? { pitch, velocity, extend } : { pitch, velocity });
  }
}

const trk = (song, sound) => addTrack(song, sound).id;


// ---------- broad GM instrument table (pools, NOT fixed palettes) ----------

const POOLS = {
  bass: [32, 33, 34, 35, 36, 38, 39],
  lead: [70, 71, 72, 73, 78, 80, 81, 82, 83, 84, 85, 86, 87],
  comp: [1, 3, 4, 7, 11, 16, 24, 29, 33, 48],
  pad: [89, 90, 94, 95, 96, 97, 98, 99, 100, 101, 102],
};

// gmKeys that exist in the model's DRUM_PIECES table
const KITS = {
  kick: [36],
  snare: [38, 39],
  hat: [42, 46],
  perc: [45, 49, 50, 51, 54, 56, 70],
};

// ---------- rhythm grammars ----------

// Bar-level step patterns on the 8th grid. Off-grid steps = syncopation,
// gap-3 = dotted figures, 4+ consecutive = "16th burst" (grid max density).
const PATTERNS = {
  straight: [[0, 2, 4, 6], [0, 4], [0, 2, 4], [0, 4, 6]],
  syncopated: [[0, 3, 6], [0, 3, 4, 6], [0, 2, 5, 6], [0, 1, 4, 6], [0, 3, 5, 7]],
  dotted: [[0, 3, 6], [0, 3], [0, 3, 4, 7], [0, 6]],
  dense: [[0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 4, 5, 6], [0, 2, 3, 4, 6, 7], [0, 1, 2, 3, 4, 6]],
  sparse: [[0], [4], [0, 6], [2], [6]],
};

function patternSteps(rng, kinds) {
  return [...pick(rng, PATTERNS[pick(rng, kinds)])];
}

// density-thinned variant of a pattern (rests)
function thin(rng, steps, density) {
  return steps.filter((s, i) => i === 0 || rng() < density + 0.15);
}

// melody motif: contour walk over the in-scale pitch pool with per-bar
// rhythm variety (syncopation, dotted figures, dense "16th" runs, rests).
// Phrasing: a note occasionally ties into the next step (extend 2) or,
// when the walk repeats a pitch, breaks the run (extend 1).
function melodyMotif(rng, song, {
  bars, density, rangeSteps, baseOct, kinds, tieChance = 0.12, syncBase = 72,
}) {
  const pool = scalePitches(song, 36, 108); // ascending in-scale pitches
  const near = (p) => {
    let best = 0;
    let bestD = Infinity;
    pool.forEach((q, i) => {
      const d = Math.abs(q - p);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  };
  const lo = Math.max(0, near(baseOct) - rangeSteps);
  const hi = Math.min(pool.length - 1, near(baseOct) + rangeSteps);
  const anchorIdx = near(syncBase);
  let curIdx = near(baseOct);
  let lastP = null;
  const out = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const steps = thin(rng, patternSteps(rng, kinds), density);
    (steps.length ? steps : [0]).forEach((s, k) => {
      const abs = bar * 8 + s;
      if (k === 0 && chance(rng, 0.7)) {
        curIdx = Math.max(lo, Math.min(hi, anchorIdx + int(rng, -1, 1))); // phrase anchor
      } else {
        // contour walk: mostly stepwise, sometimes a bigger leap
        curIdx += int(rng, -2, 2) + (chance(rng, 0.25) ? int(rng, -2, 2) : 0);
        curIdx = Math.max(lo, Math.min(hi, curIdx));
      }
      const p = pool[curIdx];
      // repeated pitch: sometimes a break (own note), usually a plain hit
      const brk = p === lastP && chance(rng, 0.5) ? 1 : 0;
      out.push([abs, p, vel(rng, 92, 18), brk]);
      lastP = p;
      if (chance(rng, tieChance) && s < 7) {
        out.push([abs + 1, p, vel(rng, 70, 10), 2]); // tie: previous note held
      }
    });
  }
  return out;
}

// bass line: random groove over a degree progression; roots snap to the key
function bassLine(rng, song, prog, bars, { kinds = ['straight', 'syncopated'], base = 36 } = {}) {
  const out = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const deg = prog[bar % prog.length];
    const root = snapToScale(song, base + deg);
    const steps = thin(rng, patternSteps(rng, kinds), 0.75);
    steps.forEach((s, k) => {
      const p = k === 0 ? root : chance(rng, 0.25) ? snapToScale(song, root + 7) : root;
      out.push([bar * 8 + s, p, vel(rng, k === 0 ? 110 : 96, 12)]);
    });
    if (chance(rng, 0.2)) out.push([bar * 8 + 7, snapToScale(song, root + 12), vel(rng, 84, 8)]);
  }
  return out;
}

// chord comp: 3-note voicings stacked in scale steps over a progression
function compNotes(rng, song, prog, bars, { steps = [0, 4], spread = 1 } = {}) {
  const pool = scalePitches(song, 36, 108);
  const near = (p) => pool.reduce(
    (best, q, i) => (Math.abs(q - p) < Math.abs(pool[best] - p) ? i : best), 0,
  );
  const out = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const deg = prog[bar % prog.length];
    const rootIdx = near(snapToScale(song, 60 + deg));
    const voice = [0, 2, 4].map((iv) => pool[Math.min(pool.length - 1, rootIdx + iv * spread)]);
    for (const s of steps) {
      const v = s === 0 ? 88 : 74;
      voice.forEach((p, k) => out.push([bar * 8 + s, p, vel(rng, k === 0 ? v : v - 12, 8)]));
    }
  }
  return out;
}

// drum kit rows for one segment. kit = gmKeys {kick, snare, hat, perc?};
// grammar picks step patterns per role with randomness.
function drumRows(rng, song, seg, kit, {
  kickKinds = ['straight', 'syncopated'],
  snareEvery = 2,
  hatDensity = 0.5,
  fillChance = 0.5,
} = {}) {
  const bars = seg.measures;
  const kick = [];
  const snare = [];
  const hats = [];
  const extra = [];
  for (let bar = 0; bar < bars; bar += 1) {
    for (const s of thin(rng, patternSteps(rng, kickKinds), 0.85)) {
      kick.push([bar * 8 + s, kit.kick, vel(rng, 114, 10)]);
    }
    for (let s = 0; s < 8; s += snareEvery) {
      const backbeat = s === 2 || s === 6;
      if (backbeat || chance(rng, 0.4)) {
        snare.push([bar * 8 + s, kit.snare, vel(rng, backbeat ? 102 : 76, 12)]);
      }
    }
    for (let s = 0; s < 8; s += 1) {
      if (s % 2 === 0 || chance(rng, hatDensity)) {
        hats.push([bar * 8 + s, kit.hat, vel(rng, s % 2 === 0 ? 88 : 56, 14)]);
      }
    }
    if (kit.perc && chance(rng, 0.5)) {
      for (const s of patternSteps(rng, ['syncopated', 'dotted'])) {
        extra.push([bar * 8 + s, kit.perc, vel(rng, 90, 14)]);
      }
    }
  }
  if (fillChance && chance(rng, fillChance)) { // fill into the next section
    const fill = patternSteps(rng, ['dense', 'syncopated']);
    fill.forEach((s, k) => {
      snare.push([(bars - 1) * 8 + 4 + Math.min(3, k), kit.snare, vel(rng, 96 + k * 6, 6)]);
    });
  }
  return { kick, snare, hats, extra };
}

function writeDrums(song, seg, kit, rows) {
  put(song, kit.kickId, seg.id, rows.kick);
  put(song, kit.snareId, seg.id, rows.snare);
  put(song, kit.hatId, seg.id, rows.hats);
  if (kit.percId && rows.extra.length) put(song, kit.percId, seg.id, rows.extra);
}

// ---------- structure ----------

const SECTION_NAMES = ['Intro', 'A', 'B', 'Chorus', 'Bridge', 'Outro'];

// 2-3 sections; later sections drift in tempo/register; repeat/loop varies.
function buildStructure(song, rng, { tempoDrift = 8, sectionTempoChance = 0.7 } = {}) {
  const n = int(rng, 2, 3);
  const segs = [song.segments[0]];
  for (let i = 1; i < n; i += 1) segs.push(insertSegment(song));
  segs.forEach((seg, i) => {
    seg.name = SECTION_NAMES[Math.min(i + (i === 0 ? 0 : 1), SECTION_NAMES.length - 1)];
    if (i > 0 && chance(rng, sectionTempoChance)) {
      // per-section tempo override (model: positive number; 0/absent = inherit)
      seg.tempo = Math.max(40, Math.min(220, song.tempo + int(rng, -tempoDrift, tempoDrift)));
    }
    if (i > 0 && chance(rng, 0.4)) setSegmentMeasures(song, seg.id, pick(rng, [2, 4, 8]));
    if (i > 0 && chance(rng, 0.35)) setSegmentRepeat(song, seg.id, int(rng, 1, 2));
    if (chance(rng, 0.15)) setSegmentLoop(song, seg.id, true);
  });
  return segs;
}

// ---------- demo families ----------
// Each family = its own sonic world: tempo band, instrument pools, rhythm
// grammar, structure flavor. build() rolls everything random inside it.

const FAMILIES = {
  'sunny-pop': {
    tempos: [104, 126], keys: [0, 2, 4, 5, 7], scales: ['major', 'major', 'blues'],
    bass: [33, 34, 36, 38], comp: [0, 1, 4, 5, 7, 11, 16, 24, 27],
    pad: [88, 89, 94, 95], lead: [73, 80, 81, 56, 57],
    kickKinds: ['straight', 'syncopated'], snareEvery: 2, hatDensity: 0.6,
    melodyKinds: ['straight', 'syncopated', 'dotted'], density: [0.35, 0.6],
    tempoDrift: 6,
  },
  'lofi-ambient': {
    tempos: [70, 92], keys: [0, 2, 3, 5, 7, 9], scales: ['minor', 'minor', 'pentatonic', 'blues'],
    bass: [32, 33, 35, 36], comp: [4, 5, 11, 16, 24, 25, 45, 46],
    pad: [88, 89, 90, 91, 96, 97, 100, 101], lead: [70, 71, 73, 104, 105, 45],
    kickKinds: ['straight', 'sparse'], snareEvery: 4, hatDensity: 0.3,
    melodyKinds: ['sparse', 'dotted', 'straight'], density: [0.15, 0.4],
    tempoDrift: 10,
  },
  'epic-orchestral': {
    tempos: [96, 132], keys: [0, 2, 3, 5, 7], scales: ['major', 'minor', 'minor'],
    bass: [40, 41, 42, 43, 45, 48], comp: [42, 48, 49, 50, 40, 44],
    pad: [48, 49, 51, 52, 95, 96], lead: [60, 61, 66, 68, 70, 71, 73],
    kickKinds: ['straight'], snareEvery: 1, hatDensity: 0.25,
    melodyKinds: ['dotted', 'straight', 'dense'], density: [0.3, 0.55],
    tempoDrift: 12,
  },
  'synth-funk': {
    tempos: [92, 118], keys: [0, 2, 4, 5, 7, 9], scales: ['minor', 'minor', 'blues'],
    bass: [33, 36, 38, 39], comp: [7, 6, 27, 28, 11, 12],
    pad: [95, 98, 99, 100, 102], lead: [80, 81, 82, 83, 84, 86, 87],
    kickKinds: ['syncopated'], snareEvery: 2, hatDensity: 0.9,
    melodyKinds: ['syncopated', 'dense', 'dotted'], density: [0.3, 0.6],
    tempoDrift: 8,
  },
};

function buildFamilySong(title, family) {
  const rng = mulberry32(newSeed());
  const song = createSong({
    title,
    tempo: int(rng, family.tempos[0], family.tempos[1]),
    key: pick(rng, family.keys),
    scale: pick(rng, family.scales),
  });

  // random instrument set for this build (gmKeys + programs drawn fresh)
  const kickKey = pick(rng, KITS.kick);
  const snareKey = pick(rng, KITS.snare);
  const hatKey = pick(rng, KITS.hat);
  const percKey = chance(rng, 0.5) ? pick(rng, KITS.perc) : null;
  const kickId = trk(song, drum(kickKey));
  const snareId = trk(song, drum(snareKey));
  const hatId = trk(song, drum(hatKey));
  const percId = percKey === null ? null : trk(song, drum(percKey));
  const bassId = trk(song, GM(pick(rng, family.bass)));
  const compId = trk(song, GM(pick(rng, family.comp)));
  const padId = chance(rng, 0.6) ? trk(song, GM(pick(rng, family.pad))) : null;
  const leadId = trk(song, GM(pick(rng, family.lead)));

  const kit = { kickId, snareId, hatId, percId };
  const segs = buildStructure(song, rng, { tempoDrift: family.tempoDrift });
  const prog = randomProgression(rng);

  segs.forEach((seg, i) => {
    const bars = seg.measures;
    writeDrums(song, seg, kit, drumRows(rng, song, seg, {
      kick: kickKey, snare: snareKey, hat: hatKey, perc: percKey,
    }, {
      kickKinds: family.kickKinds,
      snareEvery: family.snareEvery,
      hatDensity: family.hatDensity,
    }));
    put(song, bassId, seg.id, bassLine(rng, song, prog, bars, {
      kinds: i === 0 ? ['straight'] : ['straight', 'syncopated'],
      base: 36 + int(rng, -12, 0),
    }));
    put(song, compId, seg.id, compNotes(rng, song, prog, bars, {
      steps: i === 0 ? [0] : pick(rng, [[0, 4], [0, 2, 4, 6], [0, 3, 6]]),
    }));
    if (padId && chance(rng, 0.7)) {
      put(song, padId, seg.id, compNotes(rng, song, prog, bars, { steps: [0], spread: 2 }));
    }
    // lead: contour motif, denser in later sections, varied register
    const density = family.density[0] + rng() * (family.density[1] - family.density[0]);
    put(song, leadId, seg.id, melodyMotif(rng, song, {
      bars,
      density: Math.min(0.6, density + i * 0.08),
      rangeSteps: int(rng, 3, 7),
      baseOct: pick(rng, [60, 67, 72, 76, 79]),
      kinds: family.melodyKinds,
      tieChance: chance(rng, 0.5) ? 0.2 : 0.08,
      syncBase: pick(rng, [60, 67, 72, 79]),
    }));
  });
  return song;
}

// scale-degree progressions (0-based degrees within the song scale)
function randomProgression(rng) {
  return pick(rng, [
    [0, 5, 3, 4], [0, 4, 5, 3], [0, 3, 4, 4], [0, 5, 4, 3],
    [0, 2, 5, 6], [0, 6, 3, 4], [0, 4, 3, 5], [0, 0, 5, 4],
  ]);
}

export const DEMOS = [
  { id: 'happy-loop', title: 'Happy Loop', build: () => buildFamilySong('Happy Loop', FAMILIES['sunny-pop']) },
  { id: 'lofi-chill', title: 'Lo-fi Chill', build: () => buildFamilySong('Lo-fi Chill', FAMILIES['lofi-ambient']) },
  { id: 'epic-march', title: 'Epic March', build: () => buildFamilySong('Epic March', FAMILIES['epic-orchestral']) },
  { id: 'space-funk', title: 'Space Funk', build: () => buildFamilySong('Space Funk', FAMILIES['synth-funk']) },
];

// ---------- surprise generator ----------

// Style grammars: rhythm flavor + progression mood, NOT instrument palettes.
const STYLE_GRAMMAR = {
  pop: { kickKinds: ['straight'], snareEvery: 2, hatDensity: 0.6, melodyKinds: ['straight', 'syncopated', 'dotted'] },
  funk: { kickKinds: ['syncopated'], snareEvery: 2, hatDensity: 0.9, melodyKinds: ['syncopated', 'dense'] },
  march: { kickKinds: ['straight'], snareEvery: 1, hatDensity: 0.3, melodyKinds: ['dotted', 'straight'] },
  chill: { kickKinds: ['straight', 'sparse'], snareEvery: 4, hatDensity: 0.35, melodyKinds: ['sparse', 'dotted'] },
};

function hasRow(song, kind, match) {
  return song.tracks.find((t) =>
    (kind === 'drum' ? t.sound.kind === 'drum' : t.sound.kind === 'gm') && match(t.sound));
}

/**
 * Rewrite one segment with a fresh random pattern.
 * @param style optional; undefined = random pick from STYLES
 * @param seed optional; default = clock^random (consecutive calls differ)
 * @returns the style name that was used (string)
 */
export function surpriseSegment(song, segId, style, seed = newSeed()) {
  const rng = mulberry32(seed >>> 0);
  const used = STYLES.includes(style) ? style : pick(rng, STYLES);
  const seg = song.segments.find((s) => s.id === segId);
  if (!seg) return used;

  const g = STYLE_GRAMMAR[used];

  // Replace, not layer: wipe this segment's cells on every track first.
  song.tracks.forEach((t) => clearClip(song, t.id, segId));

  const addIfMissing = (sound) => (song.tracks.length >= MAX_TRACKS ? null : addTrack(song, sound).id);

  // --- rows per role; every call re-rolls the instrument so consecutive
  // surprises never sound alike. The roll lands on THIS segment's override,
  // never on the global track sound, so other sections keep their own kit.
  const setSound = (id, sound) => {
    if (!id) return;
    seg.soundOverrides ??= {};
    seg.soundOverrides[id] = sound;
  };
  const kickPiece = drum(pick(rng, KITS.kick));
  const kickId = hasRow(song, 'drum', (s) => KITS.kick.includes(s.gmKey))?.id
    || addIfMissing(kickPiece);
  setSound(kickId, kickPiece);
  const snarePiece = drum(pick(rng, KITS.snare));
  const snareId = hasRow(song, 'drum', (s) => KITS.snare.includes(s.gmKey))?.id
    || addIfMissing(snarePiece);
  setSound(snareId, snarePiece);
  const hatPiece = drum(pick(rng, KITS.hat));
  const hatId = hasRow(song, 'drum', (s) => KITS.hat.includes(s.gmKey))?.id
    || addIfMissing(hatPiece);
  setSound(hatId, hatPiece);
  const percPiece = drum(pick(rng, KITS.perc));
  let percId = hasRow(song, 'drum', (s) => KITS.perc.includes(s.gmKey))?.id ?? null;
  if (!percId && chance(rng, 0.45)) percId = addIfMissing(percPiece);
  setSound(percId, percPiece);

  // --- bass: one row, re-rolled from the broad table every call
  const bassPiece = GM(pick(rng, POOLS.bass));
  const bassId = hasRow(song, 'gm', (s) => s.program >= 32 && s.program <= 39)?.id
    || addIfMissing(bassPiece);
  setSound(bassId, bassPiece);

  // --- melody rows: up to two, re-rolled from lead+comp+pad pools
  const melodic = song.tracks.filter((t) =>
    t.sound.kind === 'gm' && !(t.sound.program >= 32 && t.sound.program <= 39));
  const melodyIds = melodic.slice(0, 2).map((t) => t.id);
  while (melodyIds.length < (chance(rng, 0.4) ? 2 : 1)) {
    const id = addIfMissing(GM(pick(rng, POOLS.lead)));
    if (!id) break;
    melodyIds.push(id);
  }
  const MEL = [...POOLS.lead, ...POOLS.comp, ...POOLS.pad];
  melodyIds.forEach((id) => setSound(id, GM(pick(rng, MEL))));

  if (kickId && snareId && hatId) {
    const rows = drumRows(rng, song, seg, {
      kick: effSound(seg, song.tracks.find((t) => t.id === kickId)).gmKey,
      snare: effSound(seg, song.tracks.find((t) => t.id === snareId)).gmKey,
      hat: effSound(seg, song.tracks.find((t) => t.id === hatId)).gmKey,
      perc: percId ? effSound(seg, song.tracks.find((t) => t.id === percId)).gmKey : null,
    }, {
      kickKinds: g.kickKinds, snareEvery: g.snareEvery, hatDensity: g.hatDensity,
    });
    writeDrums(song, seg, { kickId, snareId, hatId, percId }, rows);
  }

  const prog = randomProgression(rng);
  const bars = seg.measures;

  if (bassId) {
    put(song, bassId, seg.id, bassLine(rng, song, prog, bars, {
      kinds: used === 'chill' ? ['straight', 'sparse'] : ['straight', 'syncopated'],
      base: 36 + int(rng, -12, 12),
    }));
  }

  // melody: random density 0.15-0.6, range, register, ties per call
  melodyIds.forEach((id) => {
    put(song, id, seg.id, melodyMotif(rng, song, {
      bars,
      density: 0.15 + rng() * 0.45,
      rangeSteps: int(rng, 3, 8),
      baseOct: pick(rng, [60, 64, 67, 72, 76]) + int(rng, -12, 12),
      kinds: g.melodyKinds,
      tieChance: chance(rng, 0.5) ? 0.2 : 0.08,
      syncBase: pick(rng, [60, 67, 72, 79]),
    }));
  });

  return used;
}