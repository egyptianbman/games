# SoundBlocks — Implementation Plan

Date: 2026-12-15 · Spec: `docs/specs/2026-12-14-soundblocks-design.md` · Maker: Baba

Stack: vanilla ES modules + vendored **SpessaSynth** (pure-JS SF2/SF3 synth
**and** MIDI file read/write — `spessasynth_core@4.4.16` + `spessasynth_lib@4.4.13`,
Apache-2.0) + **MuseScore_General.sf3** (38 MB, MIT). No build step, no CDN.
Study `games/tunnel/` and `games/purrfect-stack/` for house style:
self-contained `index.html`, `file://` guard, `styles/`, vendored libs under
`vendor/`.

**Test harness:** pure modules (model, storage, presets, scheduler, midi) are
verified headlessly — test files are plain scripts using `node:assert` that
throw on failure, run via the eval JS kernel (Bun):
`await import('/home/beshoy/junk/games/games/soundblocks/tests/<mod>.test.js')`.
UI/audio slices verify in the eval browser (headless WebKit) against
`http://localhost:8080/games/soundblocks/` (docker nginx serves the working
tree live). See skill `headless-webkit-game-verify` for browser gotchas
(stale composites on live DOM changes; never `await ctx.resume()` without a
gesture).

## Task 0 — Vendor provisioning (integrator, BEFORE fan-out)

```
games/soundblocks/
  index.html
  src/  styles/  tests/
  vendor/
    spessasynth/core/index.js                  # spessasynth_core@4.4.16 dist (ESM, ~1.7 MB)
    spessasynth/core/rolldown-runtime-D8jQpDG7.js
    spessasynth/lib/index.js                   # spessasynth_lib@4.4.13 dist (~113 KB)
    spessasynth/lib/spessasynth_processor.min.js  # AudioWorklet processor (~815 KB)
    spessasynth/MuseScore_General.sf3          # 38 MB
    spessasynth/CREDITS.md                     # attributions (see below)
```

1. `mkdir -p` the tree.
2. Download npm tarballs via eval `sh` (curl is guardrail-blocked in bash):
   `https://registry.npmjs.org/spessasynth_core/-/spessasynth_core-4.4.16.tgz`
   and `.../spessasynth_lib/-/spessasynth_lib-4.4.13.tgz`; extract `dist/`
   files into `vendor/spessasynth/core/` and `vendor/spessasynth/lib/`.
3. `sed` the core import inside `lib/index.js` to point at `../core/index.js`
   (verify exact specifier by reading the file first).
4. Download the font (eval `sh`, follow redirects):
   `https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3`
   (mirror: `https://download.musescore.com/pub/musescore/soundfont/MuseScore_General/`).
   Verify size ≈ 38 MB (listing-level; a byte-exact smoke test happens in 7).
5. Write `vendor/spessasynth/CREDITS.md`: MuseScore_General MIT credit block
   (Frank Wen © 2000–02/08 FluidR3/FluidR3Mono, Michael Cowgill mono
   conversion © 2014–17, S. Christian Collins MuseScore adaptation © 2018–19,
   Ethan Winer, Michael Schorsch) + full MIT text (from
   `MuseScore_General_License.md` at the same FTP path) + spessasynth
   Apache-2.0 notice (© SpessaSynth contributors, link to repo).
6. Write `vendor/spessasynth/API-NOTES.md` from the ACTUAL dist files +
   docs: exact export names this project uses (SoundBankLoader, BasicMIDI,
   MIDIBuilder, event/note classes) with 3–5 line usage snippets for
   (a) loading a bank from ArrayBuffer, (b) scheduling timed note events,
   (c) parsing a MIDI file, (d) writing a MIDI file. Audio + MIDI slices
   implement against these notes, not guesses.
7. **Smoke test** (eval js): import `core/index.js`, load the sf3 via
   `SoundBankLoader.fromArrayBuffer`, assert ≥128 instruments loaded and no
   throw. If the font fails to load, STOP and report before any slice starts.
8. Commit: `feat(soundblocks): vendor SpessaSynth + MuseScore font, scaffold dir`.
   (38 MB lands in git history once — user approved 2026-12-15.)

## File ownership (disjoint — do not touch other slices' files)

| File | Owner | Role |
|---|---|---|
| `games/soundblocks/index.html` | integrator | DOM skeleton (ids binding), file:// guard, CSS+module loads |
| `games/soundblocks/src/main.js` | integrator | app state machine, wiring, transport glue, autosave |
| `games/soundblocks/src/gm-data.js` | Agent Core | static data tables: SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS (model.js re-exports; palette imports from here) |
| `games/soundblocks/src/model.js` | Agent Core | pure song model, ops, history (undo/redo), serialize |
| `games/soundblocks/src/storage.js` | Agent Core | localStorage autosave + 3 slots (never throw) |
| `games/soundblocks/src/presets.js` | Agent Core | 4 demo songs + surprise-segment generator |
| `games/soundblocks/src/audio.js` | Agent Audio | SpessaSynth engine wrapper, gesture unlock, load progress |
| `games/soundblocks/src/scheduler.js` | Agent Audio | lookahead transport: song → note events, positions |
| `games/soundblocks/src/midi.js` | Agent MIDI | import mapping/quantize + export flatten over SpessaSynth MIDI I/O |
| `games/soundblocks/src/grid.js` | Agent Grid | grid view: render, scroll, pinned headers, playhead, zoom |
| `games/soundblocks/src/editor.js` | Agent Grid | cell popover (pitch keys, velocity, trash) |
| `games/soundblocks/src/palette.js` | Agent Grid | sound palette (12 drum pieces + 128 GM) + key/scale modal |
| `games/soundblocks/src/rail.js` | Agent Shell | segment rail: chips, reorder, repeat/loop/dup/insert/delete |
| `games/soundblocks/src/shell.js` | Agent Shell | title screen, toolbar, toasts, sparkle canvas, credits |
| `games/soundblocks/styles/base.css` | Agent Shell | design tokens (`:root` vars), reset, shared button/chip styles |
| `games/soundblocks/styles/grid.css` | Agent Grid | grid/editor/palette styling |
| `games/soundblocks/styles/shell.css` | Agent Shell | rail/title/toolbar/sparkle styling |
| `games/soundblocks/tests/*.test.js` | each slice | own-module tests only |
| repo `registry.json` | integrator | portal entry |
| repo `assets/img/covers/soundblocks.jpg` | integrator | cover (headless screenshot) |
| repo `assets/js/portal.js` | integrator | overlay iframe gains `allow="autoplay"` |
| repo `nginx.conf` | integrator | long Cache-Control for `vendor/` assets |

## World conventions (binding on every slice)

- Plain ESM, no build, zero deps beyond `vendor/spessasynth/`. No top-level
  `fetch`/`AudioContext`/`localStorage` at module scope.
- `model.js` is **pure**: no DOM, no timers, no I/O → testable in Bun.
- Every mutation goes through `createHistory(...).edit(fn)` (undo support).
- Ids: `crypto.randomUUID()`.
- Clip index: 0-based across the segment; `measure = floor(i / 8)`,
  `step = i % 8`; `STEPS_PER_MEASURE = 8` (eighths, 4/4).
- Pitch: MIDI numbers (C4 = 60). Drum cells store `{pitch: track.sound.gmKey,
  velocity}` — pitch is constant per drum track.
- Cells: `null | {pitch, velocity}` with velocity 1–127. No duration field;
  scheduler gates at 0.9× step (melodic) / full step (drums).
- In-app channels: drum tracks → **9** (GM percussion, unlimited-channel
  SpessaSynth); melodic tracks → distinct channels skipping 9.
  MIDI **export** uses the 16-channel convention: melodic → 0–14 (first 15),
  all drums → 9.
- iOS: AudioContext created/resumed ONLY inside user-gesture handlers; never
  `await ctx.resume()` during init (it never settles without a gesture).
- UI text English; emoji allowed; system font stack only; no hover-dependent
  affordances (touch-first).
- Track colors rotate through the 12-color neon palette (model assigns).

## Cross-slice contracts (exact)

### `src/model.js` (Agent Core)
The data tables (SCALES, KEY_NAMES, GM_PROGRAMS, DRUM_PIECES, TRACK_COLORS)
live in `src/gm-data.js` (same Core slice); `model.js` re-exports them so the
contract below holds, and palette/grid import them from `./gm-data.js`.
```js
export const STEPS_PER_MEASURE = 8;
export const MAX_TRACKS = 24;
export const SCALES = {
  major:      [0, 2, 4, 5, 7, 9, 11],
  minor:      [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  blues:      [0, 3, 5, 6, 7, 10],
  chromatic:  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
export const KEY_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
export const GM_PROGRAMS;   // 128 × { program: 0..127, name, emoji, family }
                            // General MIDI Level 1 order; families:
                            // keys|guitar|bass|strings|ensemble|brass|reed|pipe|
                            // synth|ethnic|percussive|effects
export const DRUM_PIECES;   // exactly 12 × { gmKey, name, emoji }:
  // 36 Kick 🥾 · 38 Snare 🥢 · 39 Clap 👏 · 42 Closed Hat 🎩 · 46 Open Hat 💥
  // 45 Low Tom 🛢 · 50 High Tom 🛢 · 49 Crash 🌊 · 51 Ride 🏍 · 56 Cowbell 🔔
  // 54 Tambourine 🪇 · 70 Maracas 🧴
export const TRACK_COLORS;  // exactly these 12 neon hexes, assigned in order:
                            // '#ff5d8f','#4dc9ff','#7bffb0','#ffd166','#c77bff',
                            // '#ff9d5d','#5dffd8','#ff5d5d','#5d7bff','#b0ff5d',
                            // '#ff5dd4','#5dfff0'

export function createSong({ title = 'Untitled', tempo = 120, key = 0,
                             scale = 'major' } = {});
// → song = { version: 1, title, tempo, key, scale, tracks: [],
//            segments: [defaultSegment(0)], activeSegmentId }

export function defaultSegment(n = 0);
// → { id, name: `Section ${n + 1}`, color, measures: 4, repeat: 1, loop: false }

export function addTrack(song, sound);
// sound = {kind:'gm', program} | {kind:'drum', gmKey}
// → track { id, name (auto, deduped: "Piano", "Piano 2"…), color, volume: 1,
//           mute: false, solo: false, pitchCursor, sound, clips: {segId: cells[]} }
// pitchCursor = nearest in-scale pitch to 60 (melodic). Throws past MAX_TRACKS.
// Creates a clip array for EVERY existing segment.

export function removeTrack(song, id);
export function updateTrack(song, id, patch);
// patch keys: name, color, volume (0..1), mute, solo, pitchCursor, sound
export function insertSegment(song, afterId = null);   // → new segment, clips on all tracks
export function duplicateSegment(song, id);            // → copy placed after id
export function removeSegment(song, id);               // keeps ≥ 1 segment
export function moveSegment(song, fromId, toIndex);
export function setSegmentRepeat(song, id, n);         // clamp 1..8
export function setSegmentLoop(song, id, on);
export function renameSegment(song, id, name);
export function setSegmentMeasures(song, id, measures); // 2|4|8; pads/truncates all clips

export function getClip(song, trackId, segId);          // → cells[] (null|{pitch,velocity})
export function setCell(song, trackId, segId, index, cell); // out-of-range index = no-op
export function clearClip(song, trackId, segId);

export function scalePitches(song, low = 36, high = 96);  // → number[] in key+scale
export function snapToScale(song, pitch);                 // nearest; ties → lower

export function createHistory(song);
// → { song, edit(fn), undo() → bool, redo() → bool, canUndo, canRedo, clear() }
// edit(fn): structuredClone snapshot BEFORE fn(song); push past (cap 20); clear future.
// undo/redo swap snapshots; history.song may become a DIFFERENT object —
// callers must always read h.song (never hold stale references).

export function serializeSong(song) → string;   // JSON
export function deserializeSong(str) → song | null;  // version check + shape validation
```

### `src/storage.js` (Agent Core)
```js
// keys: 'soundblocks:autosave', 'soundblocks:slot:1..3'
export function saveAutosave(song);   // + savedAt timestamp inside payload
export function loadAutosave();       // → song | null
export function saveSlot(n, song);    // n ∈ 1..3
export function loadSlot(n);          // → song | null
export function listSlots();          // → [{ n, title, savedAt } | null] ×3
export function deleteSlot(n);
// EVERY function try/catch-wrapped (private-mode Safari throws): never throw,
// return null / no-op on failure. No debouncing here (main.js debounces).
```

### `src/presets.js` (Agent Core)
```js
export const DEMOS;  // 4 × { id, title, build() → song } — deterministic (no RNG)
// Happy Loop  · C major 120 · I–V–vi–IV · 6–8 tracks (Kick/Snare/Hat rows,
//   bass, piano, lead) · 2 segments, second segment repeat: 2 (shows repeats)
// Lo-fi Chill · D minor 84 · e-piano + soft drums + mellow bass · 2 segments
// Epic March  · C major 112 · snare emphasis, brass + bass + percussion · 2 segments
// Space Funk  · E minor 100 · synth bass + clav-ish keys + lead + full kit · 2 segments
// All demos: ≥3 distinct drum-piece rows, all in key, catchy 8-bar structures.

export const STYLES = ['pop', 'funk', 'march', 'chill'];
export function surpriseSegment(song, segId, style, seed);
// Fills segId's clips on existing tracks with in-key generated patterns
// (mulberry32 seeded — deterministic given seed). Adds Kick/Snare/Hat + bass
// + one melodic track if the song lacks them (respect MAX_TRACKS).
// Returns { addedTracks: string[] } (ids+names) so main can toast.
```

### `src/audio.js` (Agent Audio)
```js
export function createEngine({ onProgress } = {});
// → Promise<engine>. onProgress(phase, frac): 'download' | 'decode' | 'ready'
// engine = {
//   ready,                      // Promise<void> — bank loaded
//   ensureContext(),            // idempotent; CALL FROM USER GESTURE (iOS)
//   scheduleNote({ channel, program, pitch, velocity, startSec, durationSec }),
//                               // startSec/durationSec in engine.now() timebase;
//                               // program change deduped per channel
//   setTrackVolume(channel, v), // 0..1
//   setMasterVolume(v),
//   now(),                      // ctx.currentTime
//   dispose()
// }
```
Implementation notes (binding):
- **Task 1 of this slice:** read `vendor/spessasynth/lib/index.js` +
  https://spessasus.github.io/spessasynth_lib to pin the exact API:
  SpessSynth construction options (worklet module URL =
  `vendor/spessasynth/lib/spessasynth_processor.min.js`), bank loading with
  progress, and the event-enqueue surface. Record findings as a comment
  block atop audio.js.
- Font: `fetch('vendor/spessasynth/MuseScore_General.sf3')` with a ReadableStream
  reader for download progress → ArrayBuffer → bank manager.
- **Timing:** if the lib supports enqueuing events with future times, use it;
  otherwise enqueue from a 10 ms polling timer when `now() >= startSec`
  (jitter ≤ 10 ms — acceptable; `ponytail:` comment naming the ceiling).
- Reverb/chorus: expose via SpessaSynth's built-in effects if available
  (master wet ~0.25); otherwise skip effects this pass (note in CREDITS/plan).
- Never construct AudioContext at module scope or before `ensureContext()`.
- Headless verify: engine boots in eval browser (silent ctx OK), font loads,
  `scheduleNote` doesn't throw, `ready` resolves. Audio output itself is
  verified by a human on the real device later — do NOT block on hearing it.

### `src/scheduler.js` (Agent Audio)
```js
export function createTransport({ getSong, engine });
// getSong() → current song (may be swapped by undo/load)
// → transport = {
//   play(), stop(), isPlaying,
//   position(),  // stopped → null; playing →
//                // { segmentId, index, passIndex, segmentCount }  (index = clip index)
//   channelFor(trackIndex, track),  // exported pure helper too:
// }
// export function channelFor(index, track) → number
//   // drum track → 9; melodic → index < 9 ? index : index + 1 (skip 9)
```
Behavior:
- Lookahead loop (25 ms timer, 100 ms horizon): walk segments in rail order;
  per segment: `repeat` passes (loop segments repeat until stop()); per pass:
  per measure: 8 steps; for each track (respect solo: if any track soloed,
  only soloed sound; mute silences): schedule cells via
  `engine.scheduleNote` at `start = playStart + stepIndex * stepDur`
  (`stepDur = 60 / tempo / 2`; tempo read at play() and re-read at each
  segment pass boundary), duration = step (drums) or 0.9× step (melodic).
- Program change per melodic channel sent at play() and at each segment pass
  start (cheap, keeps channel state correct after track edits).
- `position()` drives the playhead (main.js polls in rAF).
- Track add/remove mid-play: rebuild channel map + program changes on next
  pass boundary (no mid-step reschedule — `ponytail:` ceiling comment).
- Tests (fake engine recording `{channel, program, pitch, velocity, start, dur}`):
  tempo math (120 bpm → step 0.25 s), repeat expansion, loop-until-stop,
  solo/mute filtering, channel map (drums→9, melodic skip 9), position
  progression across segment boundary.

### `src/midi.js` (Agent MIDI)
```js
import { BasicMIDI, MIDIBuilder /* names per Task-0 findings; verify */ }
  from '../vendor/spessasynth/core/index.js';

export async function importMidi(arrayBuffer, { snapToScale = false } = {});
// → { song, report: { sourceTracks, rowsCreated, drumRows, truncated, warnings[] } }
// Mapping rules (binding):
// - Channel 9 (0-based) notes → split into rows by DRUM_PIECES:
//   exact gmKey matches make a row; near keys map to nearest piece
//   (35→Kick, 44→Closed Hat, 41/43/47/48→Low/High Tom by range, 57/58→Crash,
//   59→Ride…); unmappable percussion (effects 56+… except Cowbell/Tamb/Maracas)
//   → dropped with warning.
// - Other channels → melodic row, program = track's program-change (default 0),
//   notes → cells. >24 rows total → keep first 24 in file order, warn.
// - Quantize: tempo = first tempo event (default 120); step = 60/tempo/2 s;
//   onset → round(onset/stepDur); multiple notes on one step → highest
//   velocity wins per row (monophonic grid).
// - snapToScale: snap pitches to C-major scale (key detection is out of scope).
// - Bars: time signature from file (default 4/4) → chunk into 4-measure
//   segments; song tempo = file tempo clamped 60..200; key 0, scale major.

export function exportMidi(song);
// → { bytes: Uint8Array, warnings: string[] }  — SMF Type 1
// Expand segments (repeat ×; loop segments expand ONCE); tempo track first;
// melodic rows → channels 0..14 in order (program change at track start;
// notes at step times, velocity from cells); >15 melodic rows → skip extras
// with warning. Drum rows → channel 9, notes = each row's gmKey at its cells.

export function downloadMidi(bytes, filename);  // Blob + <a download> click
```
Tests: export→import round-trip on a fixture song (cells preserved on the
8th-note grid); drum-piece splitting (fixture ch9 events at 36/38/42 → three
rows); quantize midpoint rounding; repeat expansion in export; >15 melodic
truncation warning. Fixtures built with MIDIBuilder (no binary blobs in repo).

### `src/grid.js` + `src/editor.js` + `src/palette.js` (Agent Grid)
```js
// grid.js
export function createGrid({ container, onIntent });
// → {
//   render({ song, activeSegmentId, selection, playhead }),
//     // playhead = { segmentId, index } | null; cells at (active segment,
//     // index) with a cell get .hit flash; column gets .playhead glow
//   setZoom(level),          // 0 small (20px) · 1 medium (32px) · 2 big (48px)
//   scrollToIndex(i, { follow = false }),
//   destroy()
// }
// Intents emitted: { type:'cell-tap'|'cell-remove', trackId, segId, index }
//   { type:'cell-pitch', trackId, segId, index, fromPitch, toPitch }  (drag end)
//   { type:'cell-pitch-preview', trackId, segId, index, pitch }  (live drag,
//     emitted per scale-step change; audition-only, no commit)
//   { type:'cell-open', trackId, segId, index }                        (dbl-tap)
//   { type:'track-header', trackId }                                   (name tap)
//   { type:'track-mute'|'track-solo', trackId }
// Renders ONLY the active segment (rail navigates). Row headers pinned left
// (position: sticky): color dot, emoji+name, mute/solo toggle buttons.
// Measure separators thicker + measure number; beat 1 (step 0 of each
// measure) marked. Melodic cells show note name (e.g. "C4"); drum cells solid.
// Grid markup is owned by grid.js (container is an empty element).

// editor.js — floating popover
export function createPopover({ container });
// → { open({ x, y, kind, pitches, pitch, velocity }),   // pitches = scalePitches
//     close(), onApply(cb), onTrash(cb), destroy() }
// kind 'melodic': horizontal row of in-scale key buttons (labeled, ~2 octaves,
// scrollable) + velocity slider (1..127) + 🗑. kind 'drum': velocity + 🗑 only.
// Close on outside pointerdown / Escape. cb payloads: { pitch?, velocity }.

// palette.js — modal
export function createPalette({ container });
// → { open({ mode, anchorEl, current, onPick, onCancel }), close(), destroy() }
// mode 'sound': tabs 🥁 Drum Kit (12 pieces) | 🎼 Instruments (128 GM grouped
//   by family, filter input) + optional track-name text field.
//   onPick({ sound, name? }).
// mode 'key': 12 key buttons (KEY_NAMES) + 5 scale buttons; onPick({key, scale}).
// mode 'track': add-track picker (same as 'sound' incl. name field);
//   onPick({ sound, name? }).
// current = { kind, program|gmKey } highlights selection.
```
All three: pointer events only, `touch-action: none` on cell surfaces, ARIA
labels on icon buttons, `prefers-reduced-motion` respected (no pulse/flash
animations). Styling in `styles/grid.css` using base.css tokens. Fixtures:
UI agents build plain song objects per the model contract in test pages
(`tests/fixtures.js` is Agent Grid's — other slices must not edit it); real
model integration is verified by the integrator.

### `src/rail.js` + `src/shell.js` (Agent Shell)
```js
// rail.js
export function createRail({ container, onIntent });
// → { render({ song, activeSegmentId }), destroy() }
// Intents: { type:'jump', segId } | { type:'reorder', fromId, toIndex }
//   | { type:'duplicate', id } | { type:'setRepeat', id, n }
//   | { type:'toggleLoop', id } | { type:'insert', afterId }
//   | { type:'remove', id } | { type:'rename', id, name }
//   | { type:'setMeasures', id, measures }
// Chip: color, name, measure count, ↻n badge, ∞ badge when looped.
// Drag to reorder (pointer-based, works on touch); long-press (500 ms) →
// context menu (rename / measures 2|4|8 / repeat 1..8 / loop / duplicate /
// delete). ＋ chip at the end inserts.

// shell.js
export function createShell({ root });
// → {
//   showTitle(), hideTitle(),          // overlay screens
//   titleButtons: { onNew(cb), onContinue(cb), onDemos(cb), onImport(cb),
//                   onSlot(cb) },      // slot panel: list/save/load/delete ×3
//   demosPanel: { open(demos, onPlay, onRemix), close() },
//   toolbar: { setPlaying(bool), setTempo(n), onTempo(cb), setKeyScale({key,scale}),
//              onKeyScale(cb), onSurprise(cb), onUndo(cb), onRedo(cb),
//              setUndoRedo({canUndo, canRedo}), onAddTrack(cb), onExport(cb),
//              onImport(cb), onZoom(cb), setZoom(level), onHome(cb) },
//   toast(msg, kind = 'info'),          // 'info'|'warn'|'error', auto-dismiss 3 s
//   loading: { show(), setProgress(frac, phase), hide() },  // font download
//   sparkles: { start(), stop() },      // canvas bg; no-op under reduced-motion
//   destroy()
// }
// Title screen: "SoundBlocks" neon wordmark, buttons New / Continue / Demos /
// Import MIDI / Slots, "Made by Baba ♥" footer.
// Toolbar (top): ▶/⏸-stop, tempo slider+readout, key+scale button (opens
// palette mode 'key'), 🎲, ↩︎/↪︎, ＋ Track, 💾 Export MIDI, ⤓ Import MIDI,
// zoom −/＋, 🏠 home. All icon buttons ARIA-labeled.
// base.css tokens (binding names): --sb-bg, --sb-panel, --sb-panel-2,
// --sb-border, --sb-text, --sb-muted, --sb-accent, --sb-glow, radii, spacing.
```

### `index.html` (integrator, written before fan-out)
```html
ids are binding: #sparkles (canvas), #title-screen, #toolbar, #grid-container,
#rail-container, #popover-root, #palette-root, #toast-root, #loading-screen
<div id="app"> …all above… </div>
<link rel="stylesheet" href="styles/base.css">   (order: base → shell → grid)
<link rel="stylesheet" href="styles/shell.css">
<link rel="stylesheet" href="styles/grid.css">
<script type="module" src="src/main.js"></script>
file:// guard copied from Ring Runner (shows "serve over HTTP" message).
<meta name="viewport" content="width=device-width, initial-scale=1,
viewport-fit=cover, user-scalable=no">
```

### `src/main.js` (integrator, after slices return)
- App states: `title` → `editor`. Song lives in `history.song`; every UI
  mutation wraps `history.edit(...)` then `renderAll()`.
- `renderAll()` = grid.render + rail.render + toolbar state + debounced
  autosave (1 s) + slot-save of nothing (autosave only).
- Gesture → model → sound: cell-tap → `edit(s => setCell(...))` +
  `engine.scheduleNote` preview at `now()` (immediate audition);
  cell-pitch-preview (during drag) → audition only, no model change;
  cell-pitch (drag end) → ONE `setCell` history entry + preview;
  cell-remove → setCell null. Selection = last-tapped cell, tracked in
  main.js and passed to `grid.render`.
- Transport: create once engine ready; play/stop via toolbar; rAF loop polls
  `transport.position()` → grid playhead (follow-scroll when playing);
  track volume changes → `engine.setTrackVolume(channel, v)`.
- Undo/redo buttons + keyboard: Space play/stop (when not typing in an
  input), Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z / Ctrl+Y, Delete clears selection,
  arrows move cell cursor.
- First user gesture anywhere → `engine.ensureContext()` (iOS unlock).
- Loading screen: engine progress → shell.loading; title screen reachable
  while font downloads (demos playable once ready).
- Import MIDI flow: file input → importMidi → replace song (confirm toast if
  existing unsaved edits: "Import replaces current song" toast with Undo
  affordance = it goes through history.edit so Ctrl+Z restores).
- Surprise: `surpriseSegment(song, activeSegmentId, style, seed)` inside
  history.edit; style cycled by repeated taps (pop→funk→march→chill).
- Export: exportMidi → warnings → toasts → downloadMidi(`${title}.mid`).
- Autosave restore on boot: title screen's Continue enabled iff autosave
  exists; corrupted autosave → ignored (storage returns null).
- Add-track flow: toolbar ＋ → palette mode 'track' → `history.edit(s =>
  addTrack(s, sound))` (catch MAX_TRACKS throw → warning toast).
- Track-header tap → palette mode 'sound' → `history.edit(s =>
  updateTrack(s, id, { sound, name }))`.
- Key/scale: toolbar button → palette mode 'key' → `history.edit` patches
  `song.key`/`song.scale` (no transposition of existing cells).
- Tempo: toolbar slider → `history.edit(s => { s.tempo = n })`.
- Slots: shell slot panel → saveSlot(current) / loadSlot / deleteSlot with
  toasts; loading a slot replaces the song with a FRESH history.
- Demos: onPlay → build demo song, run through the transport as a throwaway
  preview (stay on title screen until stopped); onRemix → load the demo as
  the current song (fresh history) and enter the editor.

## Verification (integrator, after fan-out)

1. Unit tests green: run all `tests/*.test.js` via eval js imports.
2. Headless browser (eval browser, skill `headless-webkit-game-verify`):
   - `http://localhost:8080/games/soundblocks/` standalone: title renders,
     font loads (progress → ready), demo plays (scheduler positions advance,
     no console errors), tap cells mutates model, undo/redo works, rail
     ops work, zoom works.
   - Portal: `http://localhost:8080/?game=soundblocks` — iframe overlay,
     `allow="autoplay"` present, audio starts after in-iframe gesture.
   - iPad-ish viewports 820×1180 + 1180×820: no overflow, ≥28 px targets at
     medium zoom, pinned headers behave.
3. MIDI round-trip in browser: export a demo → re-import → cell grid matches.
4. Cover screenshot → `assets/img/covers/soundblocks.jpg` (mid-play moment,
   portal convention); registry.json entry (slug `soundblocks`, title
   **SoundBlocks**, creator **Baba**, tags `["music","creative","2d","all-ages"]`).
5. `nginx.conf`: `location ~* \.(sf3|wasm)$ { expires 30d; add_header
   Cache-Control "public, immutable"; }` (+ vendor js).
6. Commit via eval `commit` namespace (per-slice commits already landed
   during fan-out; final: portal + registry + nginx + cover).
7. Human pass (user): real iPad + real audio — font size, voice count, CPU,
   loudness balance. Not blocking commit; feedback lands as plan Rev 2.

## Rollout

- Task 0 (vendor + smoke test) — integrator, solo, BEFORE fan-out.
- ONE parallel `task` batch (5 agents, disjoint files per table):
  **Core** (model/storage/presets) ∥ **Audio** (audio/scheduler) ∥
  **MIDI** (midi) ∥ **Grid** (grid/editor/palette + tests/fixtures) ∥
  **Shell** (rail/shell/base.css/shell.css).
  Each agent: implement → own tests green → commit its files only.
- Integrator: index.html + main.js, fix cross-slice drift, verification 1–6.
- Known risks (from research): spessasynth_lib enqueue/timing API unverified
  (Audio slice Task 1 pins it); 38 MB font decode RAM on iPad (human pass);
  first-visit 38 MB download (loading screen + nginx caching mitigate).