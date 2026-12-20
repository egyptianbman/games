// SoundBlocks MIDI export strictness tests — byte-level SMF spec assertions.
// The strict parser below THROWS on any spec violation: overlong/invalid
// VLQs, running status (a byte < 0x80 at a status position — the old
// MIDIBuilder output's stray "40 00" velocity-less note-off lands here),
// chunk lengths that don't match their payload, a terminator that is not
// the last event, or unpaired notes.
import { strict as assert } from 'node:assert';
import { BasicMIDI } from '../vendor/spessasynth/core/index.js';
import { exportMidi } from '../src/midi.js';
import { createSong, addTrack, setCell } from '../src/model.js';

const TPQ = 480;
const EIGHTH = TPQ / 2;

// ---------- strict SMF parsing ----------

function readVLQ(bytes, i, where) {
  let value = 0;
  let n = 0;
  for (;;) {
    if (i >= bytes.length) throw new Error(`${where}: truncated VLQ`);
    const b = bytes[i];
    if (n === 4 && (b & 0x80)) throw new Error(`${where}: VLQ longer than 4 bytes`);
    value = (value << 7) | (b & 0x7f);
    n += 1;
    i += 1;
    if (!(b & 0x80)) break;
    if (n > 1 && (b & 0x7f) === 0) throw new Error(`${where}: overlong VLQ (redundant continuation)`);
  }
  return { value, next: i };
}

const CHANNEL_DATA_LEN = { 0x80: 2, 0x90: 2, 0xa0: 2, 0xb0: 2, 0xc0: 1, 0xd0: 1, 0xe0: 2 };

function parseTrack(payload, idx) {
  const where = `track ${idx}`;
  const events = [];
  let i = 0;
  let tick = 0;
  while (i < payload.length) {
    const d = readVLQ(payload, i, where);
    i = d.next;
    tick += d.value;
    if (i >= payload.length) throw new Error(`${where}: status byte missing at end of chunk`);
    const status = payload[i];
    if (status < 0x80) throw new Error(`${where}: byte < 0x80 at status position ${i} (running status)`);
    i += 1;
    if (status === 0xff) {
      if (i >= payload.length) throw new Error(`${where}: truncated meta type`);
      const type = payload[i++];
      const l = readVLQ(payload, i, where);
      i = l.next;
      if (i + l.value > payload.length) throw new Error(`${where}: truncated meta data`);
      const data = payload.subarray(i, i + l.value);
      i += l.value;
      events.push({ tick, status, type, data });
    } else if (status >= 0xf0) {
      throw new Error(`${where}: unexpected system message ${status.toString(16)}`);
    } else {
      const len = CHANNEL_DATA_LEN[status & 0xf0];
      if (!len) throw new Error(`${where}: unknown status ${status.toString(16)}`);
      if (i + len > payload.length) throw new Error(`${where}: truncated channel message`);
      const data = payload.subarray(i, i + len);
      i += len;
      events.push({ tick, status, data });
    }
  }
  // Ticks must be non-decreasing (events sorted by tick).
  for (let k = 1; k < events.length; k += 1) {
    assert.ok(events[k].tick >= events[k - 1].tick, `${where}: events not sorted by tick`);
  }
  // Terminator is the LAST event of the track: `00 FF 2F 00`.
  assert.ok(payload.length >= 4, `${where}: empty track`);
  assert.deepEqual([...payload.subarray(payload.length - 4)], [0x00, 0xff, 0x2f, 0x00], `${where}: FF 2F 00 not last`);
  const last = events[events.length - 1];
  assert.equal(last.status, 0xff);
  assert.equal(last.type, 0x2f);
  assert.equal(last.data.length, 0);
  assert.equal(last.tick, tick, `${where}: terminator delta must be 0`);
  return events;
}
function parseFile(bytes) {
  const tag = (off) => String.fromCharCode(...bytes.subarray(off, off + 4));
  const be16 = (off) => (bytes[off] << 8) | bytes[off + 1];
  const be32 = (off) => (((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0);
  assert.equal(tag(0), 'MThd', 'header tag');
  assert.equal(be32(4), 6, 'header chunk length');
  const format = be16(8);
  const nTracks = be16(10);
  const division = be16(12);
  let pos = 14;
  const tracks = [];
  for (let i = 0; i < nTracks; i += 1) {
    assert.equal(tag(pos), 'MTrk', `chunk ${i} tag`);
    const len = be32(pos + 4);
    const end = pos + 8 + len;
    assert.ok(end <= bytes.length, `chunk ${i}: declared length exceeds file`);
    tracks.push(parseTrack(bytes.subarray(pos + 8, end), i));
    pos = end;
  }
  assert.equal(pos, bytes.length, 'file ends exactly after the last chunk');
  return { format, nTracks, division, tracks };
}

// ---------- fixture: melodic + drums, tie chain, repeat ×2 ----------

function makeSong() {
  const song = createSong({ title: 'Strict Test', tempo: 120 });
  const s0 = song.segments[0].id;
  const bass = addTrack(song, s0, { kind: 'gm', program: 33 });
  const kick = addTrack(song, s0, { kind: 'drum', gmKey: 36 });
  setCell(song, s0, bass.id, 0, { pitch: 48, velocity: 100 });
  setCell(song, s0, bass.id, 1, { pitch: 48, velocity: 100, extend: 2 }); // tie → ONE held note
  setCell(song, s0, bass.id, 3, { pitch: 55, velocity: 90 });
  setCell(song, s0, kick.id, 0, { pitch: 36, velocity: 120 });
  setCell(song, s0, kick.id, 4, { pitch: 36, velocity: 110 });
  song.segments[0].repeat = 2; // 2 passes × 16 steps
  return song;
}

const EXPECTED_NOTEONS = 8; // (2 bass + 2 kick) × 2 passes

// ---------- header + chunk structure ----------
{
  const { bytes, warnings } = exportMidi(makeSong());
  assert.deepEqual(warnings, []);
  const file = parseFile(bytes); // throws on any VLQ / status / length / terminator violation
  assert.equal(file.format, 1, 'SMF format 1');
  assert.equal(file.division, TPQ, 'time division');
  assert.equal(file.nTracks, 3, 'conductor + bass + drums');
}

// ---------- track 0: exactly one tempo + one time signature, no voice messages ----------
{
  const { bytes } = exportMidi(makeSong());
  const file = parseFile(bytes);
  const t0 = file.tracks[0];
  const tempos = t0.filter((e) => e.status === 0xff && e.type === 0x51);
  const timeSigs = t0.filter((e) => e.status === 0xff && e.type === 0x58);
  assert.equal(tempos.length, 1, 'exactly one set-tempo');
  assert.equal(timeSigs.length, 1, 'exactly one time signature');
  assert.deepEqual([...tempos[0].data], [0x07, 0xa1, 0x20], '120 BPM = 500000 µs/q');
  assert.deepEqual([...timeSigs[0].data], [4, 2, 24, 8], '4/4');
  for (const e of t0) {
    assert.ok(e.status === 0xff, 'conductor track carries no channel messages');
  }
}

// ---------- note pairing: every note-on has a later note-off, same channel/pitch ----------
{
  const { bytes } = exportMidi(makeSong());
  const file = parseFile(bytes);
  for (const [ti, events] of file.tracks.entries()) {
    const open = new Map(); // "ch:pitch" → on-tick
    for (const e of events) {
      const cls = e.status & 0xf0;
      if (cls !== 0x90 && cls !== 0x80) continue;
      const ch = e.status & 0x0f;
      const pitch = e.data[0];
      const isOff = cls === 0x80 || e.data[1] === 0;
      const key = `${ch}:${pitch}`;
      if (isOff) {
        assert.ok(open.has(key), `track ${ti}: note-off ${key}@${e.tick} without a note-on`);
        assert.ok(e.tick >= open.get(key), `track ${ti}: note-off before note-on`);
        open.delete(key);
      } else {
        assert.ok(!open.has(key), `track ${ti}: overlapping note-on ${key}@${e.tick}`);
        open.set(key, e.tick);
      }
    }
    assert.equal(open.size, 0, `track ${ti}: ${open.size} note(s) never released`);
  }
}

// ---------- BasicMIDI round-trip: note counts survive ----------
{
  const { bytes } = exportMidi(makeSong());
  const parsed = BasicMIDI.fromArrayBuffer(bytes.buffer);
  let noteOns = 0;
  const channels = new Set();
  for (const track of parsed.tracks) {
    for (const e of track.events) {
      if ((e.statusByte & 0xf0) === 0x90 && e.data[1] > 0) {
        noteOns += 1;
        channels.add(e.statusByte & 0x0f);
      }
    }
  }
  assert.equal(noteOns, EXPECTED_NOTEONS, 'round-trip note-on count');
  assert.ok(channels.has(0), 'melodic on channel 0');
  assert.ok(channels.has(9), 'drums on GM channel 9');
  // Track names ride as meta 3 (import depends on them).
  assert.ok(parsed.tracks[0].name === 'Strict Test', `conductor name: ${parsed.tracks[0].name}`);
}