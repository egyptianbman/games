// SoundBlocks — SpessaSynth engine wrapper.
//
// ── SYNTHESIZER DECISION (pinned 2026-12-15, verified against vendored dist
//    AND a headless-WebKit boot check) ──
// CHOICE: WorkletSynthesizer (lib/index.d.ts:2000, lib/index.js:3466).
// WHY: its AudioWorklet processor is the vendored
// `lib/spessasynth_processor.min.js` (registers "spessasynth-worklet-processor",
// the exact name WorkletSynthesizer requests) — one static same-origin file,
// no build step. WorkerSynthesizer was ruled out: it needs a Worker script
// (no worker.js ships in the dist; lib/index.js has no `new Worker(`); the
// Blob-inlined worklet (getPlaybackWorkletURL, lib/index.js:2568) is only its
// plumbing — the processor-side core (WorkerSynthesizerCore) would still have
// to live in a hand-vendored worker file. WorkletSynthesizer = one addModule
// + one constructor call.
// EXACT CONSTRUCTION (verified):
//
//   const ctx = new AudioContext({ latencyHint: 'interactive' }); // created here; resumed ONLY
//                                                 // in a user gesture (iOS)
//   await ctx.audioWorklet.addModule(
//     new URL('../vendor/spessasynth/lib/spessasynth_processor.min.js', import.meta.url));
//   const synth = new WorkletSynthesizer(ctx, {
//     eventsEnabled: false,                        // no SynthEventHandler consumers
//     convolverMode: false,
//     decodedSampleBudget: 96 * 1024 * 1024,       // iPad RAM knob (see below)
//   });
//   synth.connect(masterGain); masterGain.connect(ctx.destination);
//   await synth.soundBankManager.addSoundBank(sf3Buffer, 'main');
//
// decodedSampleBudget = 96 MB: SynthConfig's LRU ceiling on decoded PCM bytes
// (lib/index.d.ts:276-285; default Infinity keeps everything). The full sf3
// decodes to several hundred MB of PCM — on an iPad that's the difference
// between fits and jetsam. Beyond the budget, least-recently-played samples are
// evicted and re-decoded on demand (Vorbis decode is fast enough for 8th-note
// step sequencer material). ~96 MB is the plan's suggested mid-point (64–128);
// tune on device per API-NOTES.
//
// TIMING: SpessaSynth natively delivers events at future SynthMethodOptions.time
// (sample-accurate, worklet clock = ctx.currentTime timebase). NO polling
// fallback needed — scheduler.js hands future startSec straight through.
//
// REVERB: skipped this pass. SpessaSynth has built-in GS reverb (controller-
// driven), but exposing "master wet ~0.25" needs controller wiring we don't
// consume yet; plan explicitly allows skipping (noted for CREDITS/plan).
//
// iOS: the AudioContext is created suspended; the worklet cannot process while
// suspended, so `ready` may only resolve after the first user gesture calls
// ensureContext(). main.js calls ensureContext() on first gesture anywhere.

import { WorkletSynthesizer } from '../vendor/spessasynth/lib/index.js';

const SF3_URL = new URL('../vendor/spessasynth/MuseScore_General.sf3', import.meta.url);
const WORKLET_MODULE_URL = new URL('../vendor/spessasynth/lib/spessasynth_processor.min.js', import.meta.url);
const DECODED_SAMPLE_BUDGET = 96 * 1024 * 1024;

async function fetchSf3(onProgress) {
  const res = await fetch(SF3_URL);
  if (!res.ok) throw new Error(`font fetch failed: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total > 0 && onProgress) onProgress('download', received / total);
  }
  const buf = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  return buf.buffer;
}

/**
 * Create the audio engine. Fetches the sound font with progress, boots the
 * synth, and resolves immediately — `ready` resolves once the bank is decoded.
 * @param {{ onProgress?: (phase: 'download'|'decode'|'ready', frac: number) => void }} opts
 * @returns {Promise<engine>}
 */
export async function createEngine({ onProgress } = {}) {
  // AudioWorklet can be missing (older Blink/WebView) or blocked. Then we
  // return a SILENT engine: the app stays fully usable, scheduling is a
  // no-op. Never throw — a boot failure here must not kill main.js's
  // top-level await.
  let ctx = null;
  let synth = null;
  let masterGain = null;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' }); // never resumed here — see ensureContext()
    // WorkletSynthesizer requires its processor registered in THIS context
    // before the AudioWorkletNode is constructed. addModule works on a
    // suspended context (module load needs no audio thread).
    await ctx.audioWorklet.addModule(WORKLET_MODULE_URL);
    synth = new WorkletSynthesizer(ctx, {
      eventsEnabled: false,
      convolverMode: false,
      decodedSampleBudget: DECODED_SAMPLE_BUDGET,
    });
    masterGain = ctx.createGain();
    synth.connect(masterGain);
    masterGain.connect(ctx.destination);
  } catch (e) {
    console.warn('[soundblocks] audio unavailable — running silent', e);
    synth = null;
    masterGain = null;
  }
  const silent = !synth;

  const lastProgram = new Map();  // channel → program last sent (dedupe)
  const lastBank = new Map();  // channel → {msb,lsb} bank-select last sent (dedupe)
  const trackVolumes = new Map(); // channel → desired 0..1 gain

  const nowSec = () => (ctx ? ctx.currentTime : 0);

  /** Program/bank select with per-channel dedupe (shared by scheduleNote and noteOn). */
  function sendProgram(channel, program, bank, timeOpts) {
    const b = bank || { msb: 0, lsb: 0 };
    const prevBank = lastBank.get(channel);
    if (!prevBank || prevBank.msb !== b.msb || prevBank.lsb !== b.lsb) {
      lastBank.set(channel, bank || null);
      lastProgram.delete(channel); // a program change must follow any bank switch
      if (bank || prevBank) { // never-banked channels skip the one-time 0,0 reset
        synth.sendMessage?.([0xb0 | channel, 0, b.msb], undefined, timeOpts);
        synth.sendMessage?.([0xb0 | channel, 32, b.lsb], undefined, timeOpts);
      }
    }
    if (program !== undefined && program !== null
        && lastProgram.get(channel) !== program) {
      lastProgram.set(channel, program);
      synth.programChange(channel, program, timeOpts);
    }
  }

  function applyTrackVolume(channel) {
    if (silent) return;
    const v = trackVolumes.get(channel);
    const ch = synth.midiChannels[channel];
    // midiChannels entries are created asynchronously by the core's
    // "channelAdded" event; re-apply from scheduleNote once the channel exists.
    if (v !== undefined && ch && ch.systemParameters.gain !== v) {
      ch.setSystemParameter('gain', v);
    }
  }

  const ready = silent ? Promise.resolve() : (async () => {
    const buffer = await fetchSf3(onProgress);
    if (onProgress) onProgress('decode', 0); // addSoundBank gives no decode progress
    await synth.soundBankManager.addSoundBank(buffer, 'main');
    if (onProgress) onProgress('ready', 1);
  })();
  ready.catch(() => {}); // unhandled-rejection guard; callers of createEngine still see it via engine.ready

  const engine = {
    silent,
    ready,

    /** Idempotent; CALL FROM A USER GESTURE (iOS). Never awaited during init. */
    ensureContext() {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },

    /** ctx.currentTime — the timebase for scheduleNote startSec/durationSec. */
    now() {
      return nowSec();
    },

    /**
     * Speaker latency in seconds: delay between a note's scheduled time and
     * it reaching the speakers. RUNTIME-MEASURED (PipeWire can report
     * 50–200 ms); visuals compensate with it so highlight matches heard audio.
     */
    get outputLatency() {
      return ctx ? (ctx.outputLatency || ctx.baseLatency || 0) : 0;
    },

    /**
     * Schedule a note (and optional program change) at future engine time.
     * pitch/velocity omitted → control-only event (program change only).
     * program is deduped per channel: sent only when it differs from the last
     * program sent on that channel.
     */
    scheduleNote({ channel, program, pitch, velocity, startSec, durationSec, bank }) {
      if (silent) return;
      sendProgram(channel, program, bank, { time: startSec });
      if (pitch === undefined || pitch === null) return;
      synth.noteOn(channel, pitch, velocity, { time: startSec });
      synth.noteOff(channel, pitch, { time: startSec + durationSec });
      applyTrackVolume(channel);
    },

    /**
     * LIVE note: starts at ctx.currentTime and SUSTAINS until noteOff() —
     * no scheduled note-off. For immediate playing (rec-mode keys/MIDI,
     * audition); recorded-cell playback keeps using scheduleNote().
     */
    noteOn({ channel, program, pitch, velocity, bank }) {
      if (silent) return;
      sendProgram(channel, program, bank, { time: nowSec() });
      if (pitch === undefined || pitch === null) return;
      synth.noteOn(channel, pitch, velocity, { time: nowSec() });
      applyTrackVolume(channel);
    },

    /** Release a live noteOn voice (immediate). */
    noteOff({ channel, pitch }) {
      if (silent) return;
      synth.noteOff(channel, pitch, { time: nowSec() });
    },

    /**
     * Panic: kill all ringing voices immediately. NOTE: the core does not
     * clear its future-event queue, so notes already scheduled within the
     * transport's ≤HORIZON window still fire — transport.stop() clears the
     * timer first, bounding the tail to one horizon.
     */
    stopAll() {
      if (silent) return;
      try { synth?.stopAll(true); } catch { /* already destroyed */ }
    },

    /** 0..1 channel gain (applied when the channel exists; sticky until then). */
    setTrackVolume(channel, v) {
      trackVolumes.set(channel, v);
      applyTrackVolume(channel);
    },

    setMasterVolume(v) {
      if (masterGain) masterGain.gain.value = v;
    },

    dispose() {
      if (synth) { try { synth.destroy(); } catch { /* already destroyed */ } }
      if (ctx) ctx.close().catch(() => {});
    },
  };
  return engine;
}
