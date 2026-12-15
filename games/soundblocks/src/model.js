// SoundBlocks — pure song model. No DOM, no timers, no I/O.
// All mutations in the app go through createHistory(...).edit(fn).
//
// History contract (binding for consumers): undo()/redo() SWAP the song object
// reference — h.song may become a DIFFERENT object after any undo/redo/edit.
// Callers must always read h.song fresh; never hold a stale song reference.

import {
  SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS,
} from './gm-data.js';

export { SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS };

export const STEPS_PER_MEASURE = 8; // 4/4 in eighths
export const MAX_TRACKS = 24;
const SONG_VERSION = 1;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function newId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultSegment(n = 0) {
  return {
    id: newId(),
    name: `Section ${n + 1}`,
    color: TRACK_COLORS[n % TRACK_COLORS.length],
    measures: 4,
    repeat: 1,
    loop: false,
  };
}

export function createSong({ title = 'Untitled', tempo = 120, key = 0, scale = 'major' } = {}) {
  const seg = defaultSegment(0);
  return {
    version: SONG_VERSION,
    title,
    tempo,
    key: ((key % 12) + 12) % 12,
    scale: SCALES[scale] ? scale : 'major',
    tracks: [],
    segments: [seg],
    activeSegmentId: seg.id,
  };
}

const emptyClip = (measures) => new Array(measures * STEPS_PER_MEASURE).fill(null);

function uniqueName(song, base) {
  const taken = new Set(song.tracks.map((t) => t.name));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

function soundLabel(sound) {
  if (sound.kind === 'drum') {
    const piece = DRUM_PIECES.find((d) => d.gmKey === sound.gmKey);
    return piece ? piece.name : `Drum ${sound.gmKey}`;
  }
  const p = GM_PROGRAMS[clamp(Math.round(sound.program), 0, 127)];
  return p ? p.name : `GM ${clamp(Math.round(sound.program), 0, 127)}`;
}

function nearestScalePitch(song, target) {
  return snapToScale(song, target);
}

export function addTrack(song, sound) {
  if (song.tracks.length >= MAX_TRACKS) {
    throw new Error(`MAX_TRACKS (${MAX_TRACKS}) reached`);
  }
  const melodic = sound.kind !== 'drum';
  const track = {
    id: newId(),
    name: uniqueName(song, soundLabel(sound)),
    color: TRACK_COLORS[song.tracks.length % TRACK_COLORS.length],
    volume: 1,
    mute: false,
    solo: false,
    pitchCursor: melodic ? nearestScalePitch(song, 60) : sound.gmKey,
    sound: { ...sound },
    clips: {},
  };
  for (const seg of song.segments) track.clips[seg.id] = emptyClip(seg.measures);
  song.tracks.push(track);
  return track;
}

export function removeTrack(song, id) {
  const i = song.tracks.findIndex((t) => t.id === id);
  if (i === -1) return;
  const [track] = song.tracks.splice(i, 1);
  delete track.clips; // clips were per-segment; object goes away with the track
}

export function updateTrack(song, id, patch) {
  const track = song.tracks.find((t) => t.id === id);
  if (!track) return;
  if ('name' in patch && typeof patch.name === 'string' && patch.name.trim()) {
    track.name = patch.name.trim();
  }
  if ('color' in patch && typeof patch.color === 'string') track.color = patch.color;
  if ('volume' in patch) track.volume = clamp(Number(patch.volume) || 0, 0, 1);
  if ('mute' in patch) track.mute = !!patch.mute;
  if ('solo' in patch) track.solo = !!patch.solo;
  if ('pitchCursor' in patch) track.pitchCursor = clamp(Math.round(patch.pitchCursor), 0, 127);
  if ('sound' in patch && patch.sound) track.sound = { ...patch.sound };
}

export function insertSegment(song, afterId = null) {
  const seg = defaultSegment(song.segments.length);
  const idx = afterId ? song.segments.findIndex((s) => s.id === afterId) : -1;
  if (idx === -1) song.segments.push(seg);
  else song.segments.splice(idx + 1, 0, seg);
  for (const track of song.tracks) track.clips[seg.id] = emptyClip(seg.measures);
  return seg;
}

export function duplicateSegment(song, id) {
  const idx = song.segments.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const src = song.segments[idx];
  const copy = { ...defaultSegment(song.segments.length), ...structuredClone(src), id: newId() };
  song.segments.splice(idx + 1, 0, copy);
  for (const track of song.tracks) {
    track.clips[copy.id] = track.clips[src.id]
      ? track.clips[src.id].slice()
      : emptyClip(copy.measures);
  }
  return copy;
}

export function removeSegment(song, id) {
  if (song.segments.length <= 1) return false; // keep ≥ 1 segment
  const idx = song.segments.findIndex((s) => s.id === id);
  if (idx === -1) return false;
  song.segments.splice(idx, 1);
  for (const track of song.tracks) delete track.clips[id];
  if (song.activeSegmentId === id) {
    song.activeSegmentId = song.segments[Math.min(idx, song.segments.length - 1)].id;
  }
  return true;
}

export function moveSegment(song, fromId, toIndex) {
  const from = song.segments.findIndex((s) => s.id === fromId);
  if (from === -1) return;
  const [seg] = song.segments.splice(from, 1);
  song.segments.splice(clamp(toIndex, 0, song.segments.length), 0, seg);
}

export function setSegmentRepeat(song, id, n) {
  const seg = song.segments.find((s) => s.id === id);
  if (seg) seg.repeat = clamp(Math.round(n) || 1, 1, 8);
}

export function setSegmentLoop(song, id, on) {
  const seg = song.segments.find((s) => s.id === id);
  if (seg) seg.loop = !!on;
}

export function renameSegment(song, id, name) {
  const seg = song.segments.find((s) => s.id === id);
  if (seg && typeof name === 'string' && name.trim()) seg.name = name.trim();
}

export function setSegmentMeasures(song, id, measures) {
  const seg = song.segments.find((s) => s.id === id);
  if (!seg || ![2, 4, 8].includes(measures)) return;
  seg.measures = measures;
  const want = emptyClip(measures);
  for (const track of song.tracks) {
    const clip = track.clips[id] || [];
    track.clips[id] = want.map((_, i) => (i < clip.length ? clip[i] : null));
    // pad: extra nulls; truncate: extra cells dropped
  }
}

export function getClip(song, trackId, segId) {
  const track = song.tracks.find((t) => t.id === trackId);
  return track?.clips?.[segId] ?? [];
}

export function setCell(song, trackId, segId, index, cell) {
  const track = song.tracks.find((t) => t.id === trackId);
  const clip = track?.clips?.[segId];
  if (!clip || !Number.isInteger(index) || index < 0 || index >= clip.length) return;
  clip[index] = cell == null ? null : { pitch: clamp(Math.round(cell.pitch), 0, 127), velocity: clamp(Math.round(cell.velocity), 1, 127) };
}

export function clearClip(song, trackId, segId) {
  const clip = getClip(song, trackId, segId);
  for (let i = 0; i < clip.length; i += 1) clip[i] = null;
}

// ---------- scales ----------

export function scalePitches(song, low = 36, high = 96) {
  const steps = SCALES[song.scale] || SCALES.major;
  const out = [];
  for (let p = low; p <= high; p += 1) {
    if (steps.includes(((p - song.key) % 12 + 12) % 12)) out.push(p);
  }
  return out;
}

export function snapToScale(song, pitch) {
  const steps = SCALES[song.scale] || SCALES.major;
  const rel = ((pitch - song.key) % 12 + 12) % 12;
  if (steps.includes(rel)) return pitch;
  let best = pitch;
  let bestDist = Infinity;
  for (const s of steps) {
    const down = (rel - s + 12) % 12; // semitones below pitch to this degree
    const up = down === 0 ? 12 : 12 - down;
    // ties → lower pitch wins
    const dist = Math.min(down, up);
    const candidate = down <= up ? pitch - down : pitch + up;
    if (dist < bestDist || (dist === bestDist && candidate < best)) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

// ---------- history ----------

export function createHistory(song) {
  const h = {
    song,
    past: [],
    future: [],
    get canUndo() { return h.past.length > 0; },
    get canRedo() { return h.future.length > 0; },
    edit(fn) {
      h.past.push(structuredClone(h.song));
      if (h.past.length > 20) h.past.shift();
      h.future.length = 0;
      return fn(h.song);
    },
    undo() {
      if (h.past.length === 0) return false;
      h.future.push(structuredClone(h.song));
      h.song = h.past.pop();
      return true;
    },
    redo() {
      if (h.future.length === 0) return false;
      h.past.push(structuredClone(h.song));
      h.song = h.future.pop();
      return true;
    },
    clear() {
      h.past.length = 0;
      h.future.length = 0;
    },
  };
  return h;
}

// ---------- serialize ----------

export function serializeSong(song) {
  return JSON.stringify(song);
}

function isCells(v) {
  return Array.isArray(v) && v.every((c) =>
    c === null || (typeof c === 'object' && c !== null
      && Number.isInteger(c.pitch) && c.pitch >= 0 && c.pitch <= 127
      && Number.isInteger(c.velocity) && c.velocity >= 1 && c.velocity <= 127));
}

function validateSong(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.version !== SONG_VERSION) return false;
  if (typeof s.title !== 'string' || !Number.isFinite(s.tempo) || s.tempo <= 0) return false;
  if (!Number.isInteger(s.key) || s.key < 0 || s.key > 11) return false;
  if (!SCALES[s.scale]) return false;
  if (!Array.isArray(s.tracks) || s.tracks.length > MAX_TRACKS) return false;
  if (!Array.isArray(s.segments) || s.segments.length < 1) return false;
  const segIds = new Set();
  for (const seg of s.segments) {
    if (typeof seg.id !== 'string' || typeof seg.name !== 'string') return false;
    if (![2, 4, 8].includes(seg.measures)) return false;
    if (!Number.isInteger(seg.repeat) || seg.repeat < 1 || seg.repeat > 8) return false;
    if (typeof seg.loop !== 'boolean') return false;
    if (typeof seg.color !== 'string') return false;
    segIds.add(seg.id);
  }
  if (!segIds.has(s.activeSegmentId)) return false;
  for (const t of s.tracks) {
    if (typeof t.id !== 'string' || typeof t.name !== 'string') return false;
    if (typeof t.color !== 'string') return false;
    if (!Number.isFinite(t.volume) || t.volume < 0 || t.volume > 1) return false;
    if (typeof t.mute !== 'boolean' || typeof t.solo !== 'boolean') return false;
    if (!Number.isInteger(t.pitchCursor) || t.pitchCursor < 0 || t.pitchCursor > 127) return false;
    if (!t.sound || typeof t.sound !== 'object') return false;
    if (t.sound.kind === 'drum') {
      if (!Number.isInteger(t.sound.gmKey)) return false;
    } else if (t.sound.kind === 'gm') {
      if (!Number.isInteger(t.sound.program) || t.sound.program < 0 || t.sound.program > 127) return false;
    } else return false;
    if (!t.clips || typeof t.clips !== 'object') return false;
    for (const [segId, clip] of Object.entries(t.clips)) {
      if (!segIds.has(segId)) return false;
      if (!isCells(clip)) return false;
    }
    // every segment must have a clip on every track
    for (const segId of segIds) {
      if (!Array.isArray(t.clips[segId])) return false;
    }
  }
  return true;
}

export function deserializeSong(str) {
  try {
    const s = typeof str === 'string' ? JSON.parse(str) : str;
    if (!validateSong(s)) return null;
    return s;
  } catch {
    return null;
  }
}