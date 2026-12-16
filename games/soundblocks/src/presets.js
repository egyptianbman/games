// SoundBlocks — demo songs + surprise-segment generator.
// DEMOS are deterministic (no RNG — every cell is written out).
// surpriseSegment uses mulberry32: deterministic given (style, seed).

import {
  createSong, addTrack, setCell, setSegmentRepeat, snapToScale, insertSegment, clearClip,
  SCALES, MAX_TRACKS,
} from './model.js';

// ---------- helpers ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cell = (pitch, velocity) => ({ pitch, velocity });

// place [step, pitch, velocity][] into a track's clip on a segment
function put(song, trackId, segId, notes) {
  for (const [i, pitch, velocity] of notes) {
    setCell(song, trackId, segId, i, cell(pitch, velocity));
  }
}

// per-bar step lists → absolute step indices (bar = 8 steps)
const at = (bar, steps) => steps.map((s) => s + bar * 8);

function drumSong(title, tempo, key, scale) {
  return createSong({ title, tempo, key, scale });
}
function trk(song, sound) {
  return addTrack(song, sound).id;
}

// append a new 4-bar segment (model handles clip creation on all tracks)
function addSeg(song) {
  const s = insertSegment(song);
  song.activeSegmentId = s.id;
  return s;
}

const GM = (program) => ({ kind: 'gm', program });
const drum = (gmKey) => ({ kind: 'drum', gmKey });

// chord voicings (octave ~4, close) and bass roots per progression
const CH = {
  C:  [55, 60, 64, 67], G:  [55, 59, 62, 67], Am: [57, 60, 64, 67],
  F:  [57, 60, 65, 69], Dm: [57, 62, 65, 69], Bb: [58, 62, 65, 70],
  Em: [55, 59, 62, 67], Gm: [55, 58, 62, 65], D:  [57, 62, 66, 69],
};
const BASS = {
  C: 36, G: 43, Am: 45, F: 41, Dm: 38, Bb: 34, Em: 40, Gm: 43, D: 38,
};

// bassline: root on 0/2/4/6, fifth on 4 (bright pop move)
function bassLine(prog, segId, song, trackId, { fill = false } = {}) {
  const notes = [];
  prog.forEach((ch, bar) => {
    const r = BASS[ch];
    at(bar, [0, 2, 6]).forEach((i) => notes.push([i, r, 110]));
    notes.push([bar * 8 + 4, r + 7, 95]);
    if (fill && bar === prog.length - 1) notes.push([bar * 8 + 7, r + 12, 85]);
  });
  put(song, trackId, segId, notes);
}

// kick/snare/hat rows for a 4-bar segment
function kitRows(song, kickId, snareId, hatId, segId, { fill = false } = {}) {
  const kick = [], snare = [], hat = [];
  for (let bar = 0; bar < 4; bar += 1) {
    at(bar, [0, 4]).forEach((i) => kick.push([i, 36, 118]));
    at(bar, [2, 6]).forEach((i) => snare.push([i, 38, 102]));
    at(bar, [0, 1, 2, 3, 4, 5, 6, 7]).forEach((i) => hat.push([i, 42, i % 2 === 0 ? 92 : 58]));
  }
  if (fill) { // bar-4 snare fill into the next section
    snare.push([30, 38, 95], [31, 38, 105]);
    kick.push([28, 36, 122]);
  }

  put(song, kickId, segId, kick);
  put(song, snareId, segId, snare);
  put(song, hatId, segId, hat);
}

// piano/e-piano comp: chord stabs on 0 and 4 of each bar
function compRows(song, prog, trackId, segId, vel = 85) {
  const notes = [];
  prog.forEach((ch, bar) => {
    at(bar, [0, 4]).forEach((i, k) => CH[ch].forEach((p) => notes.push([i, p, k === 0 ? vel : vel - 15])));
  });
  put(song, trackId, segId, notes);
}

// ---------- demo 1: Happy Loop — C major 120, I–V–vi–IV ----------

function buildHappyLoop() {
  const song = drumSong('Happy Loop', 120, 0, 'major');
  const kick = trk(song, drum(36));
  const snare = trk(song, drum(38));
  const hat = trk(song, drum(42));
  const bass = trk(song, GM(33));
  const piano = trk(song, GM(0));
  const lead = trk(song, GM(80));

  const A = song.segments[0]; // first (default) segment
  kitRows(song, kick, snare, hat, A.id, { fill: true });
  bassLine(['C', 'G', 'Am', 'F'], A.id, song, bass);
  compRows(song, ['C', 'G', 'Am', 'F'], piano, A.id, 88);
  put(song, lead, A.id, [
    [0, 76, 100], [2, 74, 88], [4, 72, 96], [6, 74, 80],
    [8, 71, 92], [10, 74, 84], [12, 79, 100], [14, 74, 80],
    [16, 76, 96], [18, 74, 84], [20, 72, 92], [22, 69, 80],
    [24, 77, 96], [26, 76, 84], [28, 74, 92], [30, 72, 100],
  ]);

  const B = addSeg(song);
  setSegmentRepeat(song, B.id, 2); // shows repeats
  kitRows(song, kick, snare, hat, B.id);
  bassLine(['Am', 'F', 'C', 'G'], B.id, song, bass);
  compRows(song, ['Am', 'F', 'C', 'G'], piano, B.id, 82);
  put(song, lead, B.id, [
    [0, 81, 100], [2, 79, 88], [4, 76, 96], [6, 72, 80],
    [8, 77, 92], [10, 76, 84], [12, 72, 92], [14, 69, 78],
    [16, 72, 88], [18, 74, 80], [20, 76, 92], [22, 79, 84],
    [24, 74, 96], [26, 71, 84], [28, 67, 88], [30, 74, 100],
  ]);
  return song;
}

// ---------- demo 2: Lo-fi Chill — D minor 84 ----------

function buildLoFi() {
  const song = drumSong('Lo-fi Chill', 84, 2, 'minor');
  const kick = trk(song, drum(36));
  const snare = trk(song, drum(38));
  const hat = trk(song, drum(42));
  const bass = trk(song, GM(32));
  const epiano = trk(song, GM(4));

  const progA = ['Dm', 'Bb', 'Gm', 'C'];
  const progB = ['Dm', 'Gm', 'Bb', 'C'];

  const A = song.segments[0]; // first (default) segment
  // soft sparse kit: kick 0 & 6 (lazy), snare 4 only, hats swung-ish sparse
  put(song, kick, A.id, [[0, 36, 92], [6, 36, 78], [16, 36, 92], [22, 36, 78], [24, 36, 88]]);
  put(song, snare, A.id, [[4, 38, 72], [12, 38, 70], [20, 38, 72], [28, 38, 66]]);
  put(song, hat, A.id, [0, 3, 4, 7, 8, 11, 12, 15, 16, 19, 20, 23, 24, 27, 28, 31]
    .map((i) => [i, 42, i % 4 === 0 ? 66 : 44]));
  bassLine(progA, A.id, song, bass);
  // e-piano: whole-bar chord tones, gentle arpeggio feel
  const ep = [];
  progA.forEach((ch, bar) => {
    const v = CH[ch];
    at(bar, [0, 2, 4, 6]).forEach((i, k) => ep.push([i, v[k % v.length], k === 0 ? 74 : 58]));
  });
  put(song, epiano, A.id, ep);

  const B = addSeg(song);
  put(song, kick, B.id, [[0, 36, 90], [10, 36, 74], [16, 36, 90], [26, 36, 72], [30, 36, 80]]);
  put(song, snare, B.id, [[4, 38, 70], [12, 38, 68], [20, 38, 70], [28, 38, 64]]);
  put(song, hat, B.id, [0, 3, 4, 7, 8, 11, 12, 15, 16, 19, 20, 23, 24, 27, 28, 31]
    .map((i) => [i, 42, i % 4 === 0 ? 62 : 42]));
  bassLine(progB, B.id, song, bass);
  const epB = [];
  progB.forEach((ch, bar) => {
    const v = CH[ch];
    at(bar, [0, 3, 6]).forEach((i, k) => epB.push([i, v[(k + 1) % v.length], k === 0 ? 72 : 55]));
  });
  put(song, epiano, B.id, epB);
  return song;
}

// ---------- demo 3: Epic March — C major 112, snare emphasis ----------

function buildEpicMarch() {
  const song = drumSong('Epic March', 112, 0, 'major');
  const kick = trk(song, drum(36));
  const snare = trk(song, drum(38));
  const hat = trk(song, drum(42));
  const tom = trk(song, drum(45));
  const brass = trk(song, GM(61)); // Brass Section
  const bass = trk(song, GM(34));  // Pick Bass (tuba-ish weight)

  // dotted march rhythm: beats at 0, 3, 4, 7 (dotted quarters feel in 8ths)
  const A = song.segments[0]; // first (default) segment
  for (let bar = 0; bar < 4; bar += 1) {
    at(bar, [0, 3, 4]).forEach((i) => put(song, kick, A.id, [[i, 36, 120]]));
    at(bar, [0, 1, 2, 3, 4, 5, 6, 7]).forEach((i) =>
      put(song, snare, A.id, [[i, 38, i % 2 === 0 ? 110 : 70]]));
    at(bar, [0, 4]).forEach((i) => put(song, hat, A.id, [[i, 42, 100]]));
  }
  // tom fill bar 4
  put(song, tom, A.id, [[24, 45, 110], [26, 45, 100], [28, 45, 110], [30, 45, 118], [31, 45, 124]]);
  // brass fanfare: G-G-G | C... dotted
  put(song, brass, A.id, [
    [0, 67, 115], [3, 67, 95], [4, 67, 115],
    [8, 72, 118], [12, 71, 95], [14, 67, 90],
    [16, 69, 112], [20, 67, 95],
    [24, 64, 105], [26, 67, 100], [28, 72, 120],
  ]);
  bassLine(['C', 'C', 'G', 'C'], A.id, song, bass);

  const B = addSeg(song);
  setSegmentRepeat(song, B.id, 2);
  for (let bar = 0; bar < 4; bar += 1) {
    at(bar, [0, 4]).forEach((i) => put(song, kick, B.id, [[i, 36, 120]]));
    at(bar, [0, 1, 2, 3, 4, 5, 6, 7]).forEach((i) =>
      put(song, snare, B.id, [[i, 38, i % 2 === 0 ? 112 : 74]]));
    at(bar, [0, 2, 4, 6]).forEach((i) => put(song, hat, B.id, [[i, 42, 92]]));
  }
  put(song, tom, B.id, [[28, 45, 112], [30, 45, 118], [31, 45, 126]]);
  put(song, brass, B.id, [
    [0, 76, 118], [2, 74, 95], [4, 72, 110], [6, 71, 90],
    [8, 69, 108], [12, 72, 100],
    [16, 67, 108], [20, 64, 92], [22, 67, 96],
    [24, 72, 122], [28, 67, 110],
  ]);
  bassLine(['Am', 'F', 'G', 'C'], B.id, song, bass);
  return song;
}

// ---------- demo 4: Space Funk — E minor 100, synth bass + clav ----------

function buildSpaceFunk() {
  const song = drumSong('Space Funk', 100, 4, 'minor');
  const kick = trk(song, drum(36));
  const snare = trk(song, drum(39)); // clap instead of snare — funk
  const hat = trk(song, drum(42));
  const openHat = trk(song, drum(46));
  const cowbell = trk(song, drum(56));
  const bass = trk(song, GM(38)); // Synth Bass 1
  const clav = trk(song, GM(7));  // Clavichord-ish keys
  const lead = trk(song, GM(81)); // Sawtooth Lead

  const progA = ['Em', 'C', 'G', 'D'];
  const progB = ['Em', 'G', 'C', 'D'];

  const A = song.segments[0]; // first (default) segment
  // syncopated kick: 0, 3, 6 (+ ghost), snare(clap) 2 & 6, hats 16ths-ish
  const kickA = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [0, 3, 6]).forEach((i) => kickA.push([i, 36, 118]));
  kickA.push([22, 36, 90]);
  put(song, kick, A.id, kickA);
  const snareA = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [2, 6]).forEach((i) => snareA.push([i, 39, 105]));
  put(song, snare, A.id, snareA);
  const hatA = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [0, 1, 2, 3, 4, 5, 6, 7]).forEach((i) => hatA.push([i, 42, i % 2 === 0 ? 88 : 60]));
  put(song, hat, A.id, hatA);
  // open hat offbeats + cowbell accents
  const oh = [], cb = [];
  for (let bar = 0; bar < 4; bar += 1) {
    at(bar, [1, 5]).forEach((i) => oh.push([i, 46, 76]));
    if (bar % 2 === 1) at(bar, [3]).forEach((i) => cb.push([i, 56, 95]));
  }
  put(song, openHat, A.id, oh);
  put(song, cowbell, A.id, cb);
  // synth bass: 16th groove on root/fifth/octave (chord tones only)
  const bassA = [];
  progA.forEach((ch, bar) => {
    const r = BASS[ch];
    at(bar, [0, 2, 3, 4, 6, 7]).forEach((i, k) => {
      const p = k === 2 ? r + 7 : k === 4 ? r + 12 : k === 5 ? r + 7 : r;
      bassA.push([i, p, k === 0 ? 115 : 92]);
    });
  });
  put(song, bass, A.id, bassA);
  // clav comp: short stabs on 0 and 5 (syncopated)
  const clavA = [];
  progA.forEach((ch, bar) => {
    at(bar, [0, 5]).forEach((i, k) => CH[ch].slice(0, 3).forEach((p) => clavA.push([i, p, k === 0 ? 92 : 74])));
  });
  put(song, clav, A.id, clavA);
  // lead: minor pentatonic riff
  put(song, lead, A.id, [
    [0, 74, 100], [3, 71, 84], [6, 67, 92],
    [8, 64, 88], [11, 67, 80], [14, 71, 92],
    [16, 74, 96], [19, 78, 88], [22, 74, 84],
    [24, 71, 92], [28, 67, 100], [30, 64, 84],
  ]);

  const B = addSeg(song);
  setSegmentRepeat(song, B.id, 2);
  const kickB = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [0, 3, 4, 6]).forEach((i) => kickB.push([i, 36, 118]));
  put(song, kick, B.id, kickB);
  const snareB = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [2, 6]).forEach((i) => snareB.push([i, 39, 108]));
  snareB.push([31, 39, 118]);
  put(song, snare, B.id, snareB);
  const hatB = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [0, 1, 2, 3, 4, 5, 6, 7]).forEach((i) => hatB.push([i, 42, i % 2 === 0 ? 90 : 62]));
  put(song, hat, B.id, hatB);
  const ohB = [];
  for (let bar = 0; bar < 4; bar += 1) at(bar, [7]).forEach((i) => ohB.push([i, 46, 84]));
  put(song, openHat, B.id, ohB);
  const bassB = [];
  progB.forEach((ch, bar) => {
    const r = BASS[ch];
    at(bar, [0, 2, 3, 4, 6, 7]).forEach((i, k) => {
      const p = k === 2 ? r + 7 : k === 3 ? r + 12 : k === 5 ? r + 7 : r;
      bassB.push([i, p, k === 0 ? 115 : 90]);
    });
  });
  put(song, bass, B.id, bassB);
  const clavB = [];
  progB.forEach((ch, bar) => {
    at(bar, [0, 5]).forEach((i, k) => CH[ch].slice(0, 3).forEach((p) => clavB.push([i, p, k === 0 ? 90 : 72])));
  });
  put(song, clav, B.id, clavB);
  put(song, lead, B.id, [
    [0, 78, 96], [2, 74, 80], [4, 71, 92], [7, 67, 84],
    [8, 74, 92], [12, 78, 88], [14, 83, 96],
    [16, 79, 92], [20, 76, 84], [22, 72, 88],
    [24, 74, 96], [26, 71, 84], [28, 67, 92], [30, 62, 100],
  ]);
  return song;
}

export const DEMOS = [
  { id: 'happy-loop', title: 'Happy Loop', build: buildHappyLoop },
  { id: 'lofi-chill', title: 'Lo-fi Chill', build: buildLoFi },
  { id: 'epic-march', title: 'Epic March', build: buildEpicMarch },
  { id: 'space-funk', title: 'Space Funk', build: buildSpaceFunk },
];

// ---------- surprise generator ----------

export const STYLES = ['pop', 'funk', 'march', 'chill'];

// chord degrees (scale-relative semitones) per style, over a I–V–vi–IV-ish loop
const STYLE_PROGS = {
  pop:   [[0, 4, 7], [0, 5, 7], [0, 2, 7], [0, 4, 5]],
  funk:  [[0, 3, 7, 10], [0, 3, 7, 10], [0, 5, 9, 10], [0, 4, 7, 10]],
  march: [[0, 7, 12], [0, 4, 7], [0, 5, 9], [0, 7, 11]],
  chill: [[0, 3, 7, 10], [0, 5, 8, 12], [0, 3, 7, 10], [0, 2, 5, 9]],
};

const SCALE_NAMES = Object.keys(SCALES);

function inKey(song, degree, octaveBase) {
  // degree: semitones from tonic; snap into song's scale
  const p = snapToScale(song, octaveBase + degree);
  return Math.min(127, Math.max(0, p));
}

function melodicTracks(song) {
  return song.tracks.filter((t) => t.sound.kind !== 'drum');
}
function hasDrum(song, gmKey) {
  return song.tracks.some((t) => t.sound.kind === 'drum' && t.sound.gmKey === gmKey);
}

export function surpriseSegment(song, segId, style = 'pop', seed = 1) {
  const rnd = mulberry32(seed >>> 0);
  const addedTracks = [];
  const seg = song.segments.find((s) => s.id === segId);
  if (!seg) return { addedTracks };

  // Replace, not layer: wipe this segment's cells on every track first so
  // Surprise rewrites the section instead of stacking onto old notes.
  song.tracks.forEach((t) => clearClip(song, t.id, segId));

  const addIfMissing = (sound) => {
    if (song.tracks.length >= MAX_TRACKS) return null;
    const t = addTrack(song, sound);
    addedTracks.push(t.name);
    return t.id;
  };

  // ensure Kick/Snare/Hat + bass + one melodic row exist
  const kickId = hasDrum(song, 36)
    ? song.tracks.find((t) => t.sound.gmKey === 36).id
    : addIfMissing(drum(36));
  const snareKey = hasDrum(song, 38) ? 38 : 39;
  const snareId = hasDrum(song, snareKey)
    ? song.tracks.find((t) => t.sound.gmKey === snareKey).id
    : addIfMissing(drum(snareKey));
  const hatId = hasDrum(song, 42)
    ? song.tracks.find((t) => t.sound.gmKey === 42).id
    : addIfMissing(drum(42));
  const bassTrack = song.tracks.find((t) => t.sound.kind === 'gm' && t.sound.program >= 32 && t.sound.program <= 39);
  const bassId = bassTrack ? bassTrack.id : addIfMissing(GM(33));
  const melodyTracks = melodicTracks(song).filter((t) =>
    !(t.sound.program >= 32 && t.sound.program <= 39));
  const melodyId = melodyTracks.length
    ? melodyTracks[0].id
    : addIfMissing(GM(0));

  const prog = STYLE_PROGS[style] || STYLE_PROGS.pop;
  const scale = SCALES[song.scale] || SCALES.major;


  // drums
  const kicks = [], snares = [], hats = [];
  for (let bar = 0; bar < seg.measures; bar += 1) {
    const kickSteps = style === 'march' ? [0, 4] : style === 'funk' ? [0, 3, 6] : style === 'chill' ? [0, 5] : [0, 4];
    at(bar, kickSteps).forEach((i) => kicks.push([i, 36, 110 + Math.floor(rnd() * 10)]));
    const snareSteps = style === 'march' ? [0, 2, 4, 6] : [2, 6];
    at(bar, snareSteps).forEach((i) => snares.push([i, snareKey, 95 + Math.floor(rnd() * 15)]));
    const hatEvery = style === 'funk' ? 1 : 2;
    for (let s = 0; s < 8; s += hatEvery) {
      hats.push([bar * 8 + s, 42, s % 2 === 0 ? 80 + Math.floor(rnd() * 15) : 50 + Math.floor(rnd() * 12)]);
    }
  }
  // vary: drop a random kick per bar sometimes (funk/chill)
  const keep = (arr) => (style === 'pop' || style === 'march' ? arr : arr.filter(() => rnd() > 0.15));
  if (kickId) put(song, kickId, segId, keep(kicks));
  if (snareId) put(song, snareId, segId, snares);
  if (hatId) put(song, hatId, segId, hats);

  // bass: chord tones on strong beats
  if (bassId) {
    const bassNotes = [];
    for (let bar = 0; bar < seg.measures; bar += 1) {
      const degs = prog[bar % prog.length];

      const steps = style === 'funk' ? [0, 3, 4, 6] : style === 'march' ? [0, 4] : [0, 2, 4, 6];
      steps.forEach((s, k) => {
        const deg = style === 'funk' && k % 2 === 1 ? degs[1 + (k % (degs.length - 1))] : degs[k % degs.length];
        bassNotes.push([bar * 8 + s, inKey(song, deg, 36), 100 + Math.floor(rnd() * 12)]);
      });
    }
    put(song, bassId, segId, bassNotes);
  }

  // melody: scale-walking phrase, chord tones on downbeats
  if (melodyId) {
    const mel = [];
    let cur = snapToScale(song, 72); // around C5
    for (let bar = 0; bar < seg.measures; bar += 1) {
      const degs = prog[bar % prog.length];
      const downbeat = inKey(song, degs[Math.floor(rnd() * degs.length)], 60);
      const steps = [];
      for (let s = 0; s < 8; s += style === 'chill' ? 4 : style === 'march' ? 4 : 2) steps.push(s);
      steps.forEach((s, k) => {
        if (k === 0) {
          mel.push([bar * 8 + s, downbeat, 90 + Math.floor(rnd() * 15)]);
          cur = downbeat;
        } else {
          // stepwise walk within ±4 scale steps
          const move = Math.floor(rnd() * 5) - 2;
          const idx = scale.indexOf((((cur - song.key) % 12) + 12) % 12);
          const ni = ((idx + move) % scale.length + scale.length) % scale.length;
          cur = snapToScale(song, cur + (scale[ni] - scale[idx]));
          mel.push([bar * 8 + s, cur, 72 + Math.floor(rnd() * 20)]);
        }
      });
    }
    put(song, melodyId, segId, mel);
  }

  return { addedTracks };
}