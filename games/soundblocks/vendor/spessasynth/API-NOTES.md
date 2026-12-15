# SpessaSynth API notes (verified 2026-12-15, Task 0)

Facts below were verified against the vendored `dist` files + `.d.ts` typings
(core@4.4.16, lib@4.4.13) and a Bun smoke test that loaded the real sf3.
Implementation slices must code against THIS file, and may dig into
`index.d.ts` / https://spessasus.github.io/spessasynth_lib for anything not
covered here.

## Layout

```
vendor/spessasynth/
  core/index.js                  ESM, imports rewritten to ./deps
  core/rolldown-runtime-D8jQpDG7.js
  core/index.d.ts                typings (323 KB — the API reference)
  lib/index.js                   ESM, imports core via ../core/index.js
  lib/index.d.ts                 typings (75 KB)
  lib/spessasynth_processor.min.js  NOT referenced by name anywhere in
                                    lib/index.js (playback worklet code is
                                    INLINED as a template string and
                                    registered via Blob URL —
                                    getPlaybackWorkletURL →
                                    URL.createObjectURL). Kept for now;
                                    Audio slice may delete after confirming.
  deps/fflate.js                 fflate@0.8.3 esm/browser.js (inflateSync)
  deps/stb-vorbis.js             stb-vorbis@0.0.8 — BASE64-EMBEDDED
                                 single-threaded WASM (StbVorbis). SF3 Vorbis
                                 decoding depends on it. Baseline WASM only:
                                 no threads, no SharedArrayBuffer, no
                                 cross-origin isolation → iframe-safe.
  MuseScore_General.sf3          39,900,972 bytes
```

## core (platform-agnostic) — verified exports

```js
import { SoundBankLoader, BasicMIDI, MIDIBuilder, MIDIUtils,
         MIDI_DRUM_CHANNEL /* = 9 */, SpessaSynthProcessor,
         SpessaSynthSequencer } from "../core/index.js";

// Bank loading (SYNC parse; smoke test: 309 presets / 1246 samples / 616 ms
// for the full sf3 under Bun):
const bank = SoundBankLoader.fromArrayBuffer(arrayBuffer, options?);
// bank.presets: BasicPreset[]  (preset[0].name === "Grand Piano")
// bank.samples: BasicSample[];  bank.soundBankInfo

// MIDI file parsing (THROWS SyntaxError on invalid header — by design):
const midi = BasicMIDI.fromArrayBuffer(arrayBuffer, fileName?);
// MIDIBuilder extends BasicMIDI — file WRITING (export path).
// MIDIUtils, MIDIControllers, MIDIMessage/MIDIMessageTypes, MIDITrack,
// MIDIChannel, SoundBankCloner also exported (see core/index.d.ts).
```

## lib (WebAudio) — verified exports

```js
import { BasicSynthesizer, WorkletSynthesizer, WorkerSynthesizer,
         SoundBankManager, Sequencer, MIDIData, audioBufferToWav,
         DEFAULT_SYNTH_CONFIG } from "../lib/index.js";
```

### BasicSynthesizer (abstract; both concrete synths extend it)
```js
synth.soundBankManager   // readonly SoundBankManager
synth.midiChannels       // readonly LibMIDIChannel[]
synth.currentTime        // getter — synth timebase (scheduling reference)
synth.noteOn(channel, midiNote, velocity, eventOptions?)
synth.noteOff(channel, midiNote, eventOptions?)
synth.sendMessage(bytesIterable, channelOffset?, eventOptions?)
```

### Scheduling — sample-accurate by design
```js
// SynthMethodOptions (core): { time: number }
//   "The SpessaSynthProcessor.currentTime when the event should execute, in
//    seconds." → eventOptions = { time: futureSec } gives the lookahead
//   scheduler native timed delivery. NO polling fallback needed.
synth.noteOn(ch, pitch, vel, { time: ctxNow + 0.1 });
synth.noteOff(ch, pitch, { time: ctxNow + 0.1 + duration });
```

### Bank loading (lib path, async + progress-less promise)
```js
// SoundBankManager:
await synth.soundBankManager.addSoundBank(arrayBuffer, "main", bankOffset?);
// For download progress: fetch the .sf3 with a ReadableStream reader yourself,
// report fractions, then hand the assembled ArrayBuffer here (or to
// SoundBankLoader + manager as the lib flow requires — check d.ts).
```

### Concrete synths — OPEN QUESTION for the Audio slice (Task 1)
- `WorkletSynthesizer(context: BaseAudioContext, config?: Partial<SynthConfig>)`
- `WorkerSynthesizer(context, workerPostMessage: Worker.prototype.postMessage,
  config?)` — d.ts example builds `new Worker(new URL("worker.js",
  import.meta.url))`, but NO worker.js ships in dist and lib/index.js contains
  no `new Worker(` — figure out the intended worker sourcing (docs site or
  d.ts) OR use WorkletSynthesizer if self-contained. Decide, then record the
  choice + exact construction snippet at the top of src/audio.js.

### SynthConfig (all optional via Partial)
```js
{ audioNodeCreators?, eventsEnabled, convolverMode, decodedSampleBudget }
// decodedSampleBudget = max decoded sample data kept (bytes); LRU-evicted
// beyond that. THE iPad RAM knob — start ~64–128 MB, tune on device.
```

## Smoke test (passed 2026-12-15, Bun)
```js
const core = await import(".../core/index.js");
const bank = core.SoundBankLoader.fromArrayBuffer(sf3ArrayBuffer);
// → presets: 309, samples: 1246, MIDI_DRUM_CHANNEL: 9
```
WebAudio instantiation is NOT testable under Bun — Audio slice verifies in
the eval browser (headless WebKit): engine boots, `ready` resolves,
`scheduleNote` doesn't throw. Never `await ctx.resume()` outside a user
gesture (iOS: it never settles).

## Channel conventions (project-level, binding)
- In-app playback: drum tracks → channel 9 (GM percussion); melodic tracks →
  distinct channels skipping 9 (SpessaSynth supports unlimited channels).
- MIDI export: melodic → channels 0–14 (first 15 melodic rows), all drum
  rows → channel 9.