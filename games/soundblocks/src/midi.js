// SoundBlocks — MIDI import/export over vendored SpessaSynth MIDI I/O.
//
// Vendor API (verified against vendor/spessasynth/core/index.d.ts, 4.4.16):
//   BasicMIDI.fromArrayBuffer(ab)  → parsed SMF; THROWS SyntaxError on bad header
//   parsed.tracks[].events[]       → { ticks, statusByte, data:Uint8Array }
//     statusByte & 0xF0: 144 note-on (data[1]>0; 0 = note-off), 128 note-off,
//     192 program-change (data[0]); channel = statusByte & 0x0F.
//     Meta (statusByte as-is): 81 set-tempo (3 bytes: µs/quarter), 88 time-sig
//     (num, log2(den), 24, 8).
// Export writes SMF with a local spec-strict writer (writeSMF below):
// MIDIBuilder is NOT used — its output carried running status and a
// duplicated tempo meta that strict external players reject.
//   MIDI_DRUM_CHANNEL = 9.
//
// Pure module: no DOM/localStorage/AudioContext at scope; safe to import in Bun.

import {
  BasicMIDI, MIDIMessageTypes, MIDI_DRUM_CHANNEL,
} from '../vendor/spessasynth/core/index.js';
import {
  createSong, addTrack, setCell, insertSegment, updateTrack, setSegmentMeasures,
  snapToScale as snapPitch, DRUM_PIECES, MAX_TRACKS, STEPS_PER_MEASURE,
} from './model.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const TPQ = 480;               // export ticks per quarter note
const EIGHTH = TPQ / 2;        // export ticks per grid step (8th)
const MAX_MELODIC_EXPORT = 15; // export channels 0..14

// Exact GM keys outside the 12 pieces that still land somewhere sensible;
// everything else maps by |distance| ≤ 1 to a piece key, else dropped.
const DRUM_OVERRIDES = {
  34: 36,  // Bass Drum 2      → Kick
  37: 38,  // Side Stick      → Snare (tie with 36; snare side is the sound-alike)
  40: 38,  // Electric Snare  → Snare (assignment pin; nearest would steal it for 39)
  41: 45,  // Low Floor Tom    → Low Tom  (nearest-neighbor would steal it for 42)
  43: 45,  // High Floor Tom   → Low Tom
  48: 50,  // Hi-Mid Tom      → High Tom (assignment pin; nearest would steal it for 49)
  44: 42,  // Pedal Hat        → Closed Hat (tie with 46; plan pins Closed Hat)
  55: 51,  // Splash           → Ride (nearest cymbal-ish piece)
  57: 49,  // Crash Cymbal 1   → Crash
  58: 49,  // (Cymbal, plan: 57/58→Crash)
  59: 51,  // Ride Cymbal 2    → Ride
  76: 56,  // (Perc key in plan: 56/76→Cowbell family)
};
const PIECE_KEYS = DRUM_PIECES.map((d) => d.gmKey);

function mapDrumKey(key) {
  if (DRUM_OVERRIDES[key]) return DRUM_OVERRIDES[key];
  let best = -1;
  let bestDist = Infinity;
  for (const pk of PIECE_KEYS) {
    const d = Math.abs(key - pk);
    if (d < bestDist) { bestDist = d; best = pk; }
  }
  return bestDist <= 1 ? best : -1; // -1 = unmappable → drop with warning
}

// ---------- import ----------

function scanTempo(midi, warnings) {
  let best = null;
  for (const track of midi.tracks) {
    for (const e of track.events) {
      if (e.statusByte === MIDIMessageTypes.setTempo && e.data.length >= 3) {
        const usPerQuarter = (e.data[0] << 16) | (e.data[1] << 8) | e.data[2];
        if (usPerQuarter > 0) {
          const tempo = 60000000 / usPerQuarter;
          // first tempo event wins; among ties, the later event wins
          // (explicit overrides of a builder-written default).
          if (!best || e.ticks <= best.ticks) best = { ticks: e.ticks, tempo };
        }
      }
    }
  }
  if (!best) return 120;
  if (best.tempo < 60 || best.tempo > 200) {
    warnings.push(`Tempo ${Math.round(best.tempo)} clamped to ${clamp(Math.round(best.tempo), 60, 200)} BPM`);
  }
  return clamp(Math.round(best.tempo), 60, 200);
}

function scanTimeSignature(midi, warnings) {
  for (const track of midi.tracks) {
    for (const e of track.events) {
      if (e.statusByte === MIDIMessageTypes.timeSignature && e.data.length >= 2) {
        const num = e.data[0];
        const den = 2 ** e.data[1];
        const steps = (num * 8) / den; // eighths per bar
        if (Number.isInteger(steps) && steps > 0 && steps <= 8) {
          if (steps !== 8) warnings.push(`Time signature ${num}/${den} imported on ${Math.round(steps)}-step bars (grid is 4/4)`);
          return Math.round(steps);
        }
        warnings.push(`Time signature ${num}/${den} not supported — imported as 4/4`);
        return 8;
      }
    }
  }
  return 8; // default 4/4
}

export async function importMidi(arrayBuffer, { snapToScale = false } = {}) {
  let midi;
  try {
    midi = BasicMIDI.fromArrayBuffer(arrayBuffer);
  } catch (e) {
    throw new Error(`Could not read that MIDI file: ${e.message}`);
  }

  const warnings = [];
  const tempo = scanTempo(midi, warnings);
  const barSteps = scanTimeSignature(midi, warnings);

  // Collect rows in file order (track order, first-note-on order within track).
  const rows = []; // { kind:'melodic'|'drum', channel?, program?, src?, gmKey?, notes:[{step,pitch,velocity}] }
  const rowIndex = new Map(); // dedupe key → row
  let maxStep = 0;

  const place = (row, step, pitch, velocity) => {
    maxStep = Math.max(maxStep, step);
    // monophonic grid: simultaneous notes on one step → highest velocity wins
    const existing = row.notes.find((n) => n.step === step);
    if (existing) {
      if (velocity > existing.velocity) { existing.velocity = velocity; existing.pitch = pitch; }
      return;
    }
    row.notes.push({ step, pitch, velocity });
  };

  for (const track of midi.tracks) {
    for (const e of track.events) {
      const cls = e.statusByte & 0xf0;
      const channel = e.statusByte & 0x0f;
      if (cls === MIDIMessageTypes.programChange && e.data.length >= 1) {
        // remember program on every row of this (track, channel)
        const key = `m${midi.tracks.indexOf(track)}:${channel}`;
        const row = rowIndex.get(key);
        if (row) row.program = e.data[0];
        else rowIndex.set(key, { kind: 'program', program: e.data[0] });
        continue;
      }
      if (cls !== MIDIMessageTypes.noteOn || e.data.length < 2 || e.data[1] === 0) continue;

      const step = Math.max(0, Math.round((e.ticks * 2) / midi.timeDivision));
      const pitch = e.data[0];
      const velocity = clamp(e.data[1], 1, 127);

      if (channel === MIDI_DRUM_CHANNEL) {
        const gmKey = mapDrumKey(pitch);
        if (gmKey === -1) {
          const note = `key ${pitch}`;
          if (!warnings.includes(`Dropped unmappable percussion: ${note}`)) {
            warnings.push(`Dropped unmappable percussion: ${note}`);
          }
          continue;
        }
        const piece = DRUM_PIECES.find((d) => d.gmKey === gmKey);
        const key = `d${gmKey}`;
        let row = rowIndex.get(key);
        if (!row) {
          row = { kind: 'drum', gmKey, name: piece.name, notes: [] };
          rowIndex.set(key, row);
          rows.push(row);
        }
        place(row, step, gmKey, velocity);
      } else {
        const ti = midi.tracks.indexOf(track);
        const key = `m${ti}:${channel}`;
        let row = rowIndex.get(key);
        if (!row || row.kind === 'program') {
          const program = row ? row.program : 0;
          row = { kind: 'melodic', channel, program, src: ti, notes: [] };
          rowIndex.set(key, row);
          rows.push(row);
        }
        place(row, step, pitch, velocity);
      }
    }
  }

  // Cap rows (file order).
  let kept = rows;
  let truncated = false;
  if (rows.length > MAX_TRACKS) {
    kept = rows.slice(0, MAX_TRACKS);
    truncated = true;
    warnings.push(`Kept first ${MAX_TRACKS} rows; dropped ${rows.length - MAX_TRACKS}`);
  }

  // Build the song. Track 0 is the conductor in SoundBlocks exports and
  // carries the song title in its track-name meta.
  const song = createSong({ title: (midi.tracks[0]?.name || '').trim() || 'Imported MIDI', tempo, key: 0, scale: 'major' });
  const chunkSteps = barSteps * 4; // 4-measure segments, file time signature
  const chunkCount = kept.some((r) => r.notes.length)
    ? Math.max(1, Math.ceil((maxStep + 1) / chunkSteps)) // keep the segment holding the last note
    : 0;
  while (song.segments.length < Math.max(1, chunkCount)) {
    insertSegment(song);
  }
  // Chunks are 4 bars; v2 segments default to 2 — resize so clips span a chunk.
  for (const s of song.segments) setSegmentMeasures(song, s.id, 4);
  const segIds = song.segments.map((s) => s.id);
  const firstSeg = segIds[0];

  // Track names (meta 3) ride in the file: melodic rows take their source
  // track's name (uniquified); drum rows keep the piece name.
  const renameUnique = (track, raw) => {
    const base = (raw || '').trim();
    if (!base || base === track.name) return;
    const taken = new Set(song.segments[0].tracks.filter((t) => t !== track).map((t) => t.name));
    let name = base;
    for (let i = 2; taken.has(name); i += 1) name = `${base} ${i}`;
    updateTrack(song, firstSeg, track.id, { name });
  };

  for (const row of kept) {
    let track;
    if (row.kind === 'drum') {
      track = addTrack(song, firstSeg, { kind: 'drum', gmKey: row.gmKey });
    } else {
      track = addTrack(song, firstSeg, { kind: 'gm', program: clamp(Math.round(row.program) || 0, 0, 127) });
      renameUnique(track, midi.tracks[row.src]?.name);
    }
    for (const n of row.notes) {
      const segIdx = Math.floor(n.step / chunkSteps);
      if (segIdx >= segIds.length) continue; // beyond the kept segments
      const index = n.step % chunkSteps;
      const pitch = row.kind === 'melodic' && snapToScale ? snapPitch(song, n.pitch) : n.pitch;
      setCell(song, segIds[segIdx], track.id, index, { pitch, velocity: n.velocity });
    }
  }


  return {
    song,
    report: {
      sourceTracks: midi.tracks.length,
      rowsCreated: kept.length,
      drumRows: kept.filter((r) => r.kind === 'drum').length,
      truncated,
      warnings,
    },
  };
}

// ---------- local SMF writer (spec-strict) ----------

const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const be16 = (n) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n) => [(n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

function varLen(n) {
  const out = [n & 0x7f];
  while ((n >>= 7) > 0) out.unshift((n & 0x7f) | 0x80);
  return out;
}

const meta = (type, data) => [0xff, type, ...varLen(data.length), ...data];
const textMeta = (type, text) => meta(type, [...new TextEncoder().encode(text)]);

// tracks: [{events: [{tick, bytes}]}] → format-1 SMF at TPQ, exact chunk
// lengths, explicit status bytes, FF 2F 00 terminator as each track's last event.
function writeSMF(tracks) {
  const chunks = [];
  for (const track of tracks) {
    const sorted = track.events
      .map((e, i) => ({ ...e, i }))
      .sort((a, b) => a.tick - b.tick || a.i - b.i); // stable: tick, then insertion order
    const body = [];
    let last = 0;
    for (const e of sorted) {
      body.push(...varLen(Math.max(0, e.tick - last)), ...e.bytes);
      last = e.tick;
    }
    body.push(0x00, 0xff, 0x2f, 0x00); // end of track — always last
    chunks.push(...ascii('MTrk'), ...be32(body.length));
    for (let i = 0; i < body.length; i += 1) chunks.push(body[i]);
  }
  const header = [...ascii('MThd'), ...be32(6), ...be16(1), ...be16(tracks.length), ...be16(TPQ)];
  const out = new Uint8Array(header.length + chunks.length);
  out.set(header, 0);
  out.set(chunks, header.length);
  return out;
}

// ---------- export ----------

export function exportMidi(song) {
  // By design: SMF has no per-section state; per-segment programs ride as
  // program changes at each section's start tick.
  const warnings = [];
  const tempo = clamp(Math.round(song.segments[0].tempo) || 120, 60, 200);

  // Segment passes laid end-to-end: repeat × (loop segments expand ONCE)
  const passes = []; // {seg, startStep}
  let startStep = 0;
  for (const seg of song.segments) {
    const n = seg.loop ? 1 : Math.max(1, Math.round(seg.repeat) || 1);
    for (let i = 0; i < n; i += 1) {
      passes.push({ seg, startStep });
      startStep += seg.measures * STEPS_PER_MEASURE;
    }
  }

  // Conductor track: name + ONE tempo + ONE time signature at tick 0.
  const title = song.title || 'SoundBlocks';
  const usPerQuarter = Math.round(60000000 / tempo);
  const tracks = [{
    name: title,
    events: [
      { tick: 0, bytes: textMeta(3, title) },
      { tick: 0, bytes: meta(0x51, [(usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff]) },
      { tick: 0, bytes: meta(0x58, [4, 2, 24, 8]) }, // 4/4
    ],
  }];
  const addEvent = (trackNo, tick, bytes) => { tracks[trackNo].events.push({ tick, bytes }); };
  const addTrack = (name) => {
    tracks.push({ name, events: [{ tick: 0, bytes: textMeta(3, name) }] });
    return tracks.length - 1;
  };

  // Channel map keyed by SLOT, not object identity: every section's track at
  // index i shares one melodic export channel (program changes ride at each
  // section start, so section sounds differ); all drums share the GM channel.
  const channelOf = new Map();
  const nameOf = new Map(); // channel → first-seen track name (rides in meta 3)
  const droppedSlots = new Set();
  let melodicCount = 0;
  let skipped = 0;
  song.segments.forEach((seg) => {
    seg.tracks.forEach((t, ti) => {
      const slot = t.sound.kind === 'drum' ? 'drum' : `m:${ti}`;
      if (channelOf.has(slot)) return;
      if (slot === 'drum') { channelOf.set(slot, MIDI_DRUM_CHANNEL); return; }
      if (melodicCount >= MAX_MELODIC_EXPORT) {
        if (!droppedSlots.has(slot)) { droppedSlots.add(slot); skipped += 1; }
        return;
      }
      const ch = melodicCount < 9 ? melodicCount : melodicCount + 1; // skip GM drums
      channelOf.set(slot, ch);
      nameOf.set(ch, t.name || 'Track');
      melodicCount += 1;
    });
  });
  if (skipped > 0) warnings.push(`Skipped ${skipped} melodic tracks (limit ${MAX_MELODIC_EXPORT})`);

  const melodicChans = [...channelOf.values()].filter((c) => c !== MIDI_DRUM_CHANNEL).sort((a, b) => a - b);
  const hasDrums = [...channelOf.values()].includes(MIDI_DRUM_CHANNEL);
  const trackNoOf = new Map();
  melodicChans.forEach((ch, i) => { trackNoOf.set(ch, i + 1); addTrack(nameOf.get(ch) || 'Track'); });
  if (hasDrums) { trackNoOf.set(MIDI_DRUM_CHANNEL, melodicChans.length + 1); addTrack('Drums'); }

  const sent = new Set(); // "channel:program|bank" — program/bank sent once per value
  for (const { seg, startStep } of passes) {
    const tick = startStep * EIGHTH;
    for (const [ti, t] of seg.tracks.entries()) {
      const ch = channelOf.get(t.sound.kind === 'drum' ? 'drum' : `m:${ti}`);
      if (ch === undefined) continue;
      const trackNo = trackNoOf.get(ch);
      if (t.sound.kind !== 'drum') {
        const bank = t.sound.bank;
        const bankKey = `${ch}:${bank ? `${bank.msb},${bank.lsb}` : ''}`;
        if (bank && !sent.has(bankKey)) {
          sent.add(bankKey);
          addEvent(trackNo, tick, [0xb0 | ch, 0, bank.msb]);
          addEvent(trackNo, tick, [0xb0 | ch, 32, bank.lsb]);
        }
        const program = clamp(Math.round(t.sound.program) || 0, 0, 127);
        const progKey = `${ch}:${program}`;
        if (!sent.has(progKey)) {
          sent.add(progKey);
          addEvent(trackNo, tick, [0xc0 | ch, program]);
        }
      }
      // Tie-aware: a run of tie cells after an anchor exports as ONE note —
      // note-on at the anchor, note-off at the run's end (playback semantics).
      const clip = t.clip || [];
      for (let step = 0; step < clip.length; step += 1) {
        const cell = clip[step];
        if (!cell || cell.extend === 2) continue; // tie: held by the anchor
        let len = 1;
        while (clip[step + len]?.extend === 2) len += 1;
        const on = tick + step * EIGHTH;
        addEvent(trackNo, on, [0x90 | ch, cell.pitch, clamp(Math.round(cell.velocity), 1, 127)]);
        addEvent(trackNo, on + len * EIGHTH, [0x80 | ch, cell.pitch, 64]);
      }
    }
  }

  return { bytes: writeSMF(tracks), warnings };
}

export function downloadMidi(bytes, filename) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return; // browser-only
  const blob = new Blob([bytes], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
