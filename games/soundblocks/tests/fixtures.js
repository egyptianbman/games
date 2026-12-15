// SoundBlocks test fixtures — plain song objects matching the model contract.
// Pure data, no DOM, no imports from src/. Other slices inline their own
// fixtures; they must NOT import this file.

import { GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS } from '../src/gm-data.js';

let n = 0;
const fid = (p) => `fx-${p}-${(n += 1)}`;

export function makeSong(overrides = {}) {
  const seg = {
    id: fid('seg'),
    name: 'Section 1',
    color: TRACK_COLORS[0],
    measures: 4,
    repeat: 1,
    loop: false,
  };
  return {
    version: 1,
    title: 'Fixture',
    tempo: 120,
    key: 0,
    scale: 'major',
    tracks: [],
    segments: [seg],
    activeSegmentId: seg.id,
    ...overrides,
  };
}

export function makeSegment(song, i = 1) {
  const seg = {
    id: fid('seg'),
    name: `Section ${i + 1}`,
    color: TRACK_COLORS[i % TRACK_COLORS.length],
    measures: 4,
    repeat: 1,
    loop: false,
  };
  song.segments.push(seg);
  for (const t of song.tracks) t.clips[seg.id] = new Array(seg.measures * 8).fill(null);
  return seg;
}

// sound: {kind:'gm', program} | {kind:'drum', gmKey}
export function addTrack(song, sound, overrides = {}) {
  const melodic = sound.kind !== 'drum';
  const track = {
    id: fid('trk'),
    name: `Track ${song.tracks.length + 1}`,
    color: TRACK_COLORS[song.tracks.length % TRACK_COLORS.length],
    volume: 1,
    mute: false,
    solo: false,
    pitchCursor: melodic ? 60 : sound.gmKey,
    sound: { ...sound },
    clips: {},
    ...overrides,
  };
  for (const seg of song.segments) track.clips[seg.id] = new Array(seg.measures * 8).fill(null);
  song.tracks.push(track);
  return track;
}

// Set a cell: setCell(song, track, segId, index, pitch, velocity)
export function setCell(song, track, segId, index, pitch = 60, velocity = 100) {
  track.clips[segId][index] = pitch === null ? null : { pitch, velocity };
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
