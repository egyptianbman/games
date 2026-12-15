# SoundBlocks — Music Sequencer Game (Design)

Date: 2026-12-14 · Status: draft · Maker: Baba

## Purpose
A neon 2D step-sequencer for the Vibes family arcade. Rows are free tracks,
columns are beats; tap cells to place notes, arrange segments into long songs,
repeat/duplicate parts, save locally, and export/import MIDI. Scale-locked so
random tapping always sounds musical (kids), with note-level precision for
adults. Playable on iPad (touch) and desktop (mouse); runs standalone and
inside the portal's iframe overlay.

## Layout
```
games/soundblocks/
  index.html            # no build step, plain ES modules
  vendor/soundblock/    # soundfont player + .sf2 asset + CREDITS.md
  src/                  # ES modules:
                        #   main, model, grid, editor, palette,
                        #   audio, scheduler, midi, storage,
                        #   presets, surprise, ui
  styles/main.css
```
Self-contained like Ring Runner / Purrfect Stack; `file://` guard (ES modules
need HTTP).

## Data model
```
song      = { title, tempo (60–200, default 120), key (C–B),
              scale (major|minor|pentatonic|blues|chromatic),
              tracks[], segments[], version }
segment   = { name, color, measures (2|4|8), repeat (1..8), loop: bool }
measure   = 4/4 time, 8 steps (eighth notes) per measure
track     = { id, name, color, volume, mute, solo,
              sound: {kind:'gm', program} | {kind:'drum', gmKey, label},
              clips: per segment → grid of cells }
cell      = null | { pitch (midi), velocity (1–127) }
```
The song **is** the multi-dimensional array: `song[track][segment][measure][step]`.
Drum tracks ignore pitch (hit = trigger the track's GM percussion key).

## Tracks & sounds
- Up to **24 tracks**, vertically scrollable; row headers (name, sound,
  mute/solo, volume, color) pinned left.
- Each track independently picks its sound: **any of the 128 General-MIDI
  instruments** or **one of 12 drum-kit pieces** (kick, snare, clap, closed
  hat, open hat, low tom, high tom, crash, ride, shaker, cowbell, tambourine).
- **Duplicates allowed**: two piano tracks (chords + melody), sub + pluck
  bass, layered leads — tracks are free.
- Per-track color auto-assigned from a neon palette; per-track volume;
  mute/solo per track.

## Grid & editing
Gestures (pointer events, unified mouse/touch):
1. **Tap empty cell** → note appears at the track's current pitch (remembered
   per track, starts at scale root); sounds immediately.
2. **Tap lit cell** → note removed. (Drum tracks: pure on/off toggle.)
3. **Drag cell vertically** → pitch steps through the selected scale, heard
   as it moves.
4. **Double-tap cell** → popover: in-scale piano-style key row, velocity
   slider, trash. (Drum tracks: velocity only.)

Chrome:
- Row header: tap name → sound palette (drum-kit pieces + GM families,
  searchable list of all 128) + rename; speaker icon = mute; ＋/－ add/remove
  track.
- **Key & scale selector** (global): default C major. Changing key/scale does
  NOT transpose existing cells (cells store absolute pitch) — it changes what
  new taps snap to, the popover's note row, and the generators.
- **🎲 Surprise me**: generates a random in-key segment from style templates
  (pop / funk / march / chill: drum groove + bass pattern + melodic motif),
  replacing the current segment's clips — instant fun for kids.
- **Undo/redo**: ~20-step stack, buttons + Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z (or
  Ctrl+Y).
- Selection: last-tapped cell highlighted; Delete/Backspace clears it.

### Scrolling & zoom
- Vertical: tracks (scroll with pinned headers).
- Horizontal: time within the current segment (16–64 steps). Measure
  boundaries drawn thicker with a step counter; beat 1 marked.
- During playback the view **auto-follows the playhead**.
- **Segment rail** (bottom): whole-song overview — chips are tap-to-jump,
  drag-to-reorder, ✦ duplicate, ↻ repeat count (1–8), ＋ insert, long-press
  delete. Keeps horizontal scroll bounded to one segment.
- **3-step zoom** (small/medium/big cells); medium ≥28px tap targets; big
  for small fingers.

## Playback
- Lookahead WebAudio scheduler (25 ms timer, ~100 ms lookahead) for tight
  timing; playhead UI synced via rAF.
- Order: segments in rail order; each segment plays its tracks' clips for
  `repeat` passes; `loop` segments repeat until Stop (jam mode).
- Space = play/stop.

## Sound engine
- **SpessaSynth** (vendored, Apache-2.0): pure-JS SF2/SF3/DLS synth
  (`spessasynth_core`) + WebAudio wrapper (`spessasynth_lib`, bundles the
  AudioWorklet processor). No WASM → no cross-origin isolation → safe inside
  the portal iframe and on iOS.
- Font: **MuseScore_General.sf3** (38 MB, MIT) — full 128-program GM set,
  Vorbis-compressed samples. First visit downloads once behind an animated
  loading screen with progress; browser-cached afterwards; nginx serves
  vendor assets with long `Cache-Control`.
- GM programs map 1:1 to track sounds; drum tracks map to GM percussion
  keys.
- **Channels**: in-app playback uses SpessaSynth's unlimited channels
  (melodic tracks get distinct channels; all drum tracks share the GM
  percussion channel). MIDI *export* follows the 16-channel SMF convention:
  melodic tracks → channels 0–14 (first 15), all drum tracks → channel 10;
  excess melodic tracks are skipped with a toast.
- Global effects: SpessaSynth reverb/chorus (master wet) + per-track volume;
  master gain staging keeps 24 voices clean.
- iOS: AudioContext created/resumed only inside the first user gesture;
  never await resume() during init.

### Vendor assets
- `vendor/spessasynth/` — spessasynth_core@4.4.16 dist ESM (index.js +
  rolldown runtime, ~1.7 MB) + spessasynth_lib@4.4.13 dist (index.js +
  spessasynth_processor.min.js, ~0.9 MB) + Apache-2.0 LICENSE.
- `vendor/MuseScore_General.sf3` — 38 MB from
  https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/
  (mirror: download.musescore.com/pub/musescore/soundfont/MuseScore_General/).
- `vendor/ATTRIBUTION.md` — MuseScore_General MIT credit block (Frank Wen,
  Michael Cowgill, S. Christian Collins, MuseScore contributors) + MIT text.

## MIDI in / out
- **Export**: song flattened through segment repeats (`loop` segments expand
  once) → **SMF Type 1**: tempo track, one track per SoundBlocks track;
  melodic tracks carry their GM program (program change at track start);
  drum tracks write channel-10 notes at the matching GM percussion keys.
  Download as `.mid`.
- **Import**: upload `.mid` (SMF 0/1/2) →
  - channel-10 tracks **split into one row per drum piece** (kick, snare,
    hats, …) so imports land in the free-track model;
  - other tracks map by GM program (first 24 tracks; toast if truncated);
  - notes quantized to the 8th-note grid, nearest step; optional scale-snap
    toggle; tempo & time signature taken from the file;
  - bars auto-chunked into 4-measure segments;
  - result toast: "Imported N tracks → M rows". Fully editable afterward.
- SMF read/write is handled by the **vendored SpessaSynth core**
  (`BasicMIDI.fromArrayBuffer`, `MIDIBuilder`/`writeMIDI`) — no hand-rolled
  parser; project code owns only quantization, drum-piece splitting, and
  track mapping.

## Saving
- **Autosave** (debounced ~1 s) to `localStorage["soundblocks:autosave"]`.
- **3 named slots** `soundblocks:slot:1..3` with save/load/delete.
- Title screen: New song · Continue (autosave) · Slots · Import MIDI · Demos.
- Model serialized as-is (JSON) with a `version` field for migrations.

## Starter content
4 built-in demo songs (JSON in `src/presets`), each showcasing multi-track
drums + layered melody: **Happy Loop**, **Lo-fi Chill**, **Epic March**,
**Space Funk**. ▶ plays them; **Remix this** loads into the editor.

## Accessibility & platforms
- Pointer events only; `touch-action: none`; `viewport-fit=cover` + safe-area
  insets; devicePixelRatio capped at 2; no hover-dependent UI.
- ARIA labels on all icon buttons; `prefers-reduced-motion` disables the
  sparkle/pulse animations.
- Keyboard: Space play/stop, Ctrl/Cmd+Z / Shift+Z / Y undo-redo, Delete
  clears selection, arrows move the cell cursor (desktop).
- iPad and desktop are the sweet spots; phone usable (scrolling + zoom).

## Visual direction
Neon-on-dark matching the portal: deep-navy stage; each track a glow color
(cyan/magenta/lime/amber/violet…); rounded cells that pop and flash when the
playhead hits them; scanline playhead; wiggly rail chips; subtle sparkle
canvas behind the grid (disabled under reduced-motion). Header:
"SoundBlocks · Made by Baba ♥". System font stack only (no external fonts).

## Portal integration
Registry entry in `registry.json`: slug `soundblocks`, title **SoundBlocks**,
creator **Baba**, tags `["music","creative","2d","all-ages"]`, cover
`assets/img/covers/soundblocks.jpg` (headless screenshot after build), url
`games/soundblocks/index.html`.
- Portal overlay iframe (`assets/js/portal.js`) must gain `allow="autoplay"`
  so audio can start inside the iframe.
- `nginx.conf`: long `Cache-Control`/`Expires` for `vendor/` assets (the
  38 MB `.sf3` especially) so repeat visits start instantly.

## Scope cuts (YAGNI)
No audio recording; no sheet-music view; no custom soundfont upload; no JSON
song export (MIDI covers sharing); no social/multiplayer; no swing; no
metronome; no segment split/merge ops beyond import chunking; no per-step
drum rolls beyond velocity.

## Performance notes
- 24 tracks × 64 steps scheduling is trivial for the lookahead scheduler.
- SpessaSynth renders per note; the 38 MB sf3 is Vorbis-decoded into memory
  once at load — watch iPad RAM/voice-count during the real-device pass.
- Sparkle canvas: capped particle count, paused when tab hidden.