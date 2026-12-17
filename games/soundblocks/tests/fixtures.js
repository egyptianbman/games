// SoundBlocks test fixtures — plain song objects matching the model v2
// contract (tracks live INSIDE each segment). Pure data, no DOM, no imports
// from src/ except gm-data constants. Other slices inline their own fixtures;
// they must NOT import this file.

import { GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS } from '../src/gm-data.js';

let n = 0;
const fid = (p) => `fx-${p}-${(n += 1)}`;

// seg overrides merge last, so `tempo`/`measures`/`repeat` pass through.
export function makeSong(overrides = {}) {
  const seg = {
    id: fid('seg'),
    name: 'Section 1',
    color: TRACK_COLORS[0],
    measures: 4,
    tempo: 120,
    repeat: 1,
    loop: false,
    tracks: [],
  };
  return {
    version: 2,
    title: 'Fixture',
    key: 0,
    scale: 'major',
    segments: [seg],
    activeSegmentId: seg.id,
    ...overrides,
  };
}

// Appends a segment carrying COPIES of the song's current tracks (empty
// clips) — v2 tracks are per-segment, a new section starts with its own rows.
export function makeSegment(song, i = 1) {
  const seg = {
    id: fid('seg'),
    name: `Section ${i + 1}`,
    color: TRACK_COLORS[i % TRACK_COLORS.length],
    measures: 4,
    tempo: 120,
    repeat: 1,
    loop: false,
    tracks: song.segments[0].tracks.map((t) => ({
      ...t,
      id: fid('trk'),
      sound: { ...t.sound },
      clip: new Array(seg.measures * 8).fill(null),
    })),
  };
  song.segments.push(seg);
  return seg;
}

// sound: {kind:'gm', program} | {kind:'drum', gmKey}; adds to segment `seg`
// (default: first segment). Cell pitch origin for melodic rows is 60.
export function addTrack(song, sound, seg = song.segments[0], overrides = {}) {
  const track = {
    id: fid('trk'),
    name: `Track ${seg.tracks.length + 1}`,
    color: TRACK_COLORS[seg.tracks.length % TRACK_COLORS.length],
    mute: false,
    solo: false,
    sound: { ...sound },
    clip: new Array(seg.measures * 8).fill(null),
    ...overrides,
  };
  seg.tracks.push(track);
  return track;
}

// Set a cell: setCell(song, track, segId, index, pitch, velocity)
export function setCell(song, track, segId, index, pitch = 60, velocity = 100) {
  const t = song.segments.find((s) => s.id === segId).tracks.find((x) => x.id === track.id);
  t.clip[index] = pitch === null ? null : { pitch, velocity };
}

export function drumSong() {
  const song = makeSong();
  addTrack(song, { kind: 'drum', gmKey: DRUM_PIECES[0].gmKey });
  addTrack(song, { kind: 'drum', gmKey: DRUM_PIECES[3].gmKey });
  return song;
}

export function melodicSong() {
  const song = makeSong();
  addTrack(song, { kind: 'gm', program: GM_PROGRAMS[0].program });
  addTrack(song, { kind: 'gm', program: GM_PROGRAMS[32].program });
  return song;
}
