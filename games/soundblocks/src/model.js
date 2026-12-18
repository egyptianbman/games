// SoundBlocks — pure song model. No DOM, no timers, no I/O.
// All mutations in the app go through createHistory(...).edit(fn).
//
// History contract (binding for consumers): undo()/redo() SWAP the song object
// reference — h.song may become a DIFFERENT object after any undo/redo/edit.
// Callers must always read h.song fresh; never hold a stale song reference.
//
// Song shape (v2): tracks live INSIDE each segment. A section's instrument is
// its track.sound — no per-section overrides anywhere. Track ids may repeat
// across segments; they are scoped per segment.

import {
  SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS,
} from './gm-data.js';

export { SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS };

export const STEPS_PER_MEASURE = 8; // 4/4 in eighths
export const MAX_TRACKS = 24;
const SONG_VERSION = 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function newId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultSegment(n = 0, tempo = 120) {
  return {
    id: newId(),
    name: `Section ${n + 1}`,
    color: TRACK_COLORS[n % TRACK_COLORS.length],
    measures: 2,
    tempo,
    repeat: 1,
    loop: false,
    swing: 0,
    tracks: [],
  };
}

export function createSong({ title = 'Untitled', tempo = 120, key = 0, scale = 'major' } = {}) {
  const seg = defaultSegment(0, tempo);
  return {
    version: SONG_VERSION,
    title,
    key: ((key % 12) + 12) % 12,
    scale: SCALES[scale] ? scale : 'major',
    segments: [seg],
    activeSegmentId: seg.id,
  };
}

const emptyClip = (measures) => new Array(measures * STEPS_PER_MEASURE).fill(null);

const segOf = (song, segId) => song.segments.find((s) => s.id === segId);
const trackOf = (seg, trackId) => seg?.tracks.find((t) => t.id === trackId);

function uniqueName(seg, base) {
  const taken = new Set(seg.tracks.map((t) => t.name));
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

export function addTrack(song, segId, sound) {
  const seg = segOf(song, segId);
  if (!seg || seg.tracks.length >= MAX_TRACKS) return null;
  const track = {
    id: newId(),
    name: uniqueName(seg, soundLabel(sound)),
    color: TRACK_COLORS[seg.tracks.length % TRACK_COLORS.length],
    mute: false,
    solo: false,
    sound: { ...sound },
    clip: emptyClip(seg.measures),
  };
  seg.tracks.push(track);
  return track;
}

export function removeTrack(song, segId, trackId) {
  const seg = segOf(song, segId);
  if (!seg) return;
  const i = seg.tracks.findIndex((t) => t.id === trackId);
  if (i !== -1) seg.tracks.splice(i, 1); // the row + its clip die with it, here only
}

/** Reorder within one segment: dir = -1 (up) / +1 (down); no-op at the edge. */
export function moveTrack(song, segId, trackId, dir) {
  const seg = segOf(song, segId);
  if (!seg) return;
  const from = seg.tracks.findIndex((t) => t.id === trackId);
  const to = from + (dir < 0 ? -1 : 1);
  if (from === -1 || to < 0 || to >= seg.tracks.length) return;
  const [track] = seg.tracks.splice(from, 1);
  seg.tracks.splice(to, 0, track);
}

export function updateTrack(song, segId, trackId, patch) {
  const track = trackOf(segOf(song, segId), trackId);
  if (!track) return;
  if ('name' in patch && typeof patch.name === 'string' && patch.name.trim()) {
    track.name = patch.name.trim();
  }
  if ('color' in patch && typeof patch.color === 'string') track.color = patch.color;
  if ('mute' in patch) track.mute = !!patch.mute;
  if ('solo' in patch) track.solo = !!patch.solo;
  if ('sound' in patch && patch.sound) track.sound = { ...patch.sound };
}

export function insertSegment(song, afterId = null) {
  const seg = defaultSegment(song.segments.length);
  const idx = afterId ? song.segments.findIndex((s) => s.id === afterId) : -1;
  if (idx === -1) song.segments.push(seg);
  else song.segments.splice(idx + 1, 0, seg);
  return seg;
}

export function duplicateSegment(song, id) {
  const idx = song.segments.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const src = song.segments[idx];
  const copy = { ...defaultSegment(song.segments.length), ...structuredClone(src), id: newId() };
  song.segments.splice(idx + 1, 0, copy);
  return copy;
}

export function removeSegment(song, id) {
  if (song.segments.length <= 1) return false; // keep ≥ 1 segment
  const idx = song.segments.findIndex((s) => s.id === id);
  if (idx === -1) return false;
  song.segments.splice(idx, 1);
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
  const seg = segOf(song, id);
  if (seg) seg.repeat = clamp(Math.round(n) || 1, 1, 8);
}

export function setSegmentLoop(song, id, on) {
  const seg = segOf(song, id);
  if (seg) seg.loop = !!on;
}

export function renameSegment(song, id, name) {
  const seg = segOf(song, id);
  if (seg && typeof name === 'string' && name.trim()) seg.name = name.trim();
}

export function setSegmentMeasures(song, id, measures) {
  const seg = segOf(song, id);
  if (!seg || !Number.isInteger(measures) || measures < 1 || measures > 64) return;
  seg.measures = measures;
  for (const track of seg.tracks) {
    const clip = track.clip || [];
    track.clip = emptyClip(measures).map((_, i) => (i < clip.length ? clip[i] : null));
    // pad: extra nulls; truncate: extra cells dropped
  }
}

export function getClip(song, segId, trackId) {
  return trackOf(segOf(song, segId), trackId)?.clip ?? [];
}

export function setCell(song, segId, trackId, index, cell) {
  const clip = trackOf(segOf(song, segId), trackId)?.clip;
  if (!clip || !Number.isInteger(index) || index < 0 || index >= clip.length) return;
  clip[index] = cell == null ? null : (() => {
    const v = Number(cell.velocity);
    const p = Number(cell.pitch);
    const c = { pitch: Number.isFinite(p) ? clamp(Math.round(p), 0, 127) : 60, velocity: Number.isFinite(v) ? clamp(Math.round(v), 1, 127) : 100 };
    // ramp: 1 crescendo · 2 decrescendo — stored only when set (0 = absent)
    // so legacy saves and MIDI round-trips keep the {pitch, velocity} shape.
    if (cell.ramp === 1 || cell.ramp === 2) c.ramp = cell.ramp;
    // extend: 1 = break (own note, stops any run) · 2 = tie (no new trigger;
    // the previous note is held through this step). Playback-only, like ramp.
    if (cell.extend === 1 || cell.extend === 2) c.extend = cell.extend;
    return c;
  })();
}

/** Length of the run of consecutive same-pitch cells starting at index
 *  (0 for an empty cell). Scheduler merges runs into one legato note. */
export function runLengthAt(clip, index) {
  const cell = clip[index];
  if (!cell) return 0;
  if (cell.extend === 1) return 1; // break: its own note, never merged
  let n = 1;
  while (clip[index + n] && clip[index + n].pitch === cell.pitch
    && clip[index + n].extend !== 1) n += 1;
  return n;
}

/** Clear [fromStep, toStep) — toStep defaults to the end of the clip. */
export function clearClip(song, segId, trackId, fromStep = 0, toStep) {
  const clip = getClip(song, segId, trackId);
  const end = toStep == null ? clip.length : toStep;
  for (let i = Math.max(0, fromStep); i < end; i += 1) clip[i] = null;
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
      && Number.isInteger(c.velocity) && c.velocity >= 1 && c.velocity <= 127
      && (c.ramp === undefined || c.ramp === 0 || c.ramp === 1 || c.ramp === 2)
      && (c.extend === undefined || c.extend === 1 || c.extend === 2)));
}

/** Cresc/decresc ramps shape the RAMP_WINDOW steps after their anchor cell. */
export const RAMP_WINDOW = 4;

/** Anchor index shaping cell i (i sits inside a ramp's window), else -1. */
export function rampAnchorAt(clip, i) {
  for (let j = i - 1; j >= Math.max(0, i - RAMP_WINDOW); j -= 1) {
    const r = clip[j]?.ramp;
    if (r === 1 || r === 2) return j;
  }
  return -1;
}

/** 0..1 shade level for cell i inside a ramp window (null when unconsumed). */
export function rampLevelAt(clip, i) {
  const a = rampAnchorAt(clip, i);
  if (a === -1) return null;
  const k = i - a;
  return clamp(clip[a].ramp === 2 ? 1 - k / RAMP_WINDOW : k / RAMP_WINDOW, 0, 1);
}

/** Seconds per grid step at a segment's tempo (8ths of 4/4). */
export function stepSeconds(seg) {
  const bpm = Number(seg?.tempo) > 0 ? seg.tempo : 120;
  return (60 / bpm) * (4 / STEPS_PER_MEASURE);
}

function isSound(sound) {
  if (!sound || typeof sound !== 'object' || Array.isArray(sound)) return false;
  if (sound.kind === 'drum') return Number.isInteger(sound.gmKey);
  if (sound.kind === 'gm') return Number.isInteger(sound.program) && sound.program >= 0 && sound.program <= 127
    && (sound.bank === undefined
      || (Number.isInteger(sound.bank.msb) && sound.bank.msb >= 0 && sound.bank.msb <= 16383
        && Number.isInteger(sound.bank.lsb) && sound.bank.lsb >= 0 && sound.bank.lsb <= 16383));
  return false;
}

/** v1 (global tracks + per-segment clip maps + sound overrides) → v2. */
function migrateV1(s) {
  const { tracks: _global, tempo: _gt, ...rest } = s; // v1's global list + global tempo die here
  return {
    ...rest,
    version: SONG_VERSION,
    segments: s.segments.map((old) => {
      const { soundOverrides: _ov, hiddenTracks: _hid, ...seg } = old;
      return {
        ...seg,
        tempo: old.tempo ?? s.tempo ?? 120,
        tracks: (s.tracks || []).map((t) => {
          const clip = t.clips?.[seg.id] ?? [];
          return {
            id: t.id,
            name: t.name,
            // a section's old override IS its instrument now; else the global sound
            sound: { ...(old.soundOverrides?.[t.id] ?? t.sound) },
            mute: !!t.mute,
            solo: !!t.solo,
            color: t.color,
            clip: emptyClip(seg.measures).map((_, i) => (i < clip.length ? clip[i] : null)),
          };
        }),
      };
    }),
  };
}

function validateSong(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.version !== SONG_VERSION) return false;
  if (typeof s.title !== 'string') return false;
  if (!Number.isInteger(s.key) || s.key < 0 || s.key > 11) return false;
  if (!SCALES[s.scale]) return false;
  if (!Array.isArray(s.segments) || s.segments.length < 1) return false;
  const segIds = new Set();
  for (const seg of s.segments) {
    if (typeof seg.id !== 'string' || typeof seg.name !== 'string') return false;
    if (!Number.isInteger(seg.measures) || seg.measures < 1 || seg.measures > 64) return false;
    if (!Number.isInteger(seg.repeat) || seg.repeat < 1 || seg.repeat > 8) return false;
    if (typeof seg.loop !== 'boolean') return false;
    if (!Number.isFinite(seg.tempo) || seg.tempo <= 0) return false;
    if (typeof seg.color !== 'string') return false;
    // swing (per-section): optional; old saves and share links without it
    // default to straight (0). Clamped to 0..0.7 — beyond that the offbeat
    // lands past the next onbeat and the grid stops reading as a beat.
    seg.swing = Number.isFinite(seg.swing) ? clamp(seg.swing, 0, 0.7) : 0;
    if (!Array.isArray(seg.tracks) || seg.tracks.length > MAX_TRACKS) return false;
    for (const t of seg.tracks) {
      if (typeof t.id !== 'string' || typeof t.name !== 'string') return false;
      if (t.color !== undefined && typeof t.color !== 'string') return false;
      if (typeof t.mute !== 'boolean' || typeof t.solo !== 'boolean') return false;
      if (!isSound(t.sound)) return false;
      if (!isCells(t.clip)) return false;
    }
    segIds.add(seg.id);
  }
  return segIds.has(s.activeSegmentId);
}

export function deserializeSong(str) {
  try {
    const s = typeof str === 'string' ? JSON.parse(str) : str;
    if (!s || typeof s !== 'object') return null;
    // v1 saves: global tracks + clip maps + overrides → per-section tracks
    const song = s.version === 1 && Array.isArray(s.tracks) ? migrateV1(s) : s;
    return validateSong(song) ? song : null;
  } catch {
    return null;
  }
}
