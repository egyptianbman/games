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
//   chain = buildMasterChain(ctx, synth);          // master FX chain (below)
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
// MASTER FX: buildMasterChain() — masterGain → {DynamicsCompressor → +6 dB
// make-up → compBus | dryBus} → destination, plus a post-master reverb send
// (sendGain → ConvolverNode with a generated decaying-noise IR → destination).
// Compressor is ON by default; setCompressorEnabled(false) cross-fades to the
// dry bus (true bypass). Reverb send defaults to 0 — no audible change until
// the user moves it. The SAME builder wires the offline render's graph.
//
// OFFLINE RENDER: renderSong(song) reuses scheduler.js's createTransport as
// the event walker over an OfflineAudioContext (see renderSongOffline below).
//
// iOS: the AudioContext is created suspended; the worklet cannot process while
// suspended, so `ready` may only resolve after the first user gesture calls
// ensureContext(). main.js calls ensureContext() on first gesture anywhere.

import { WorkletSynthesizer, audioBufferToWav } from '../vendor/spessasynth/lib/index.js';
import { STEPS_PER_MEASURE, stepSeconds } from './model.js';
import { createTransport } from './scheduler.js';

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

const RENDER_SR = 44100;
const RENDER_TAIL_S = 3; // reverb tail + last note release past the final step

/** Stereo exponentially decaying noise IR, scaled so convolving at send=1
 *  adds `targetWet` times the dry level (wet rms ≈ dry rms × targetWet).
 *  normalize=false + manual scale keeps the level engine-predictable. */
function makeRoomIR(c, targetWet) {
  const len = Math.max(1, Math.round(c.sampleRate * 1.5));
  const fade = Math.round(c.sampleRate * 0.01);
  const buf = c.createBuffer(2, len, c.sampleRate);
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.getChannelData(1);
  let energy = 0;
  for (let i = 0; i < len; i += 1) {
    const v = (Math.random() * 2 - 1) * (1 - i / len) ** 3 * (i < fade ? i / fade : 1);
    ch0[i] = v;
    ch1[i] = v * 0.9; // slight decorrelation between ears
    energy += v * v * 1.81;
  }
  const scale = targetWet / Math.sqrt(energy / 2);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = ch === 0 ? ch0 : ch1;
    for (let i = 0; i < len; i += 1) d[i] *= scale;
  }
  return buf;
}

/** Master FX chain, shared by the live context and offline renders:
 *  masterGain → {compressor → make-up → compBus | dryBus} → destination,
 *  plus a post-master reverb send (send → convolver → destination).
 *  Buses init to the default compressor-ON state so boot never double-sums
 *  dry+comp; make-up is balanced against dry so toggling changes tone,
 *  not level. Reverb IR is self-scaled (normalize off) so send adds a
 *  predictable wet level on every engine. */
export function buildMasterChain(c, source) {
  const masterGain = c.createGain();
  source.connect(masterGain);
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 3;
  comp.knee.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.25;
  const makeup = c.createGain();
  makeup.gain.value = 1; // balanced against the dry bus (measured, no clip)
  const compBus = c.createGain();
  const dryBus = c.createGain();
  compBus.gain.value = 1; // default state: compressor on
  dryBus.gain.value = 0;
  masterGain.connect(comp);
  comp.connect(makeup);
  makeup.connect(compBus);
  compBus.connect(c.destination);
  masterGain.connect(dryBus);
  dryBus.connect(c.destination);
  // post-master reverb send; IR scaled so send=1 adds ~40% wet level
  const send = c.createGain(); // default 0: no audible reverb until moved
  const conv = c.createConvolver();
  conv.normalize = false;
  conv.buffer = makeRoomIR(c, 0.4);
  masterGain.connect(send);
  send.connect(conv);
  conv.connect(c.destination);
  return {
    masterGain,
    setReverbSend(v) { send.gain.value = Math.min(1, Math.max(0, v)); },
    setCompressorEnabled(on) {
      compBus.gain.value = on ? 1 : 0;
      dryBus.gain.value = on ? 0 : 1;
    },
  };
}

/** Program/bank select sender with per-channel dedupe, bound to one synth
 *  target (shared by the live engine and the offline render's facade). */
function programSender(target) {
  const lastProgram = new Map(); // channel → program last sent
  const lastBank = new Map();    // channel → {msb,lsb} bank-select last sent
  return (channel, program, bank, timeOpts) => {
    const b = bank || { msb: 0, lsb: 0 };
    const prevBank = lastBank.get(channel);
    if (!prevBank || prevBank.msb !== b.msb || prevBank.lsb !== b.lsb) {
      lastBank.set(channel, bank || null);
      lastProgram.delete(channel); // a program change must follow any bank switch
      if (bank || prevBank) { // never-banked channels skip the one-time 0,0 reset
        target.sendMessage?.([0xb0 | channel, 0, b.msb], undefined, timeOpts);
        target.sendMessage?.([0xb0 | channel, 32, b.lsb], undefined, timeOpts);
      }
    }
    if (program !== undefined && program !== null
        && lastProgram.get(channel) !== program) {
      lastProgram.set(channel, program);
      target.programChange(channel, program, timeOpts);
    }
  };
}

/**
 * Offline WAV render. The live transport walks the song (scope 'song': every
 * segment in order, repeat passes, swing, ramps/legato/ties all included);
 * a LOOP segment renders its `repeat` passes because offline can't loop
 * forever. Returns a 16-bit PCM WAV Blob at 44.1 kHz. Replicates the current
 * master volume / reverb send / compressor state.
 */
async function renderSongOffline(song, { masterVolume, reverbSend, compressorOn }) {
  const src = song || {};
  const segments = Array.isArray(src.segments) ? src.segments : [];
  const target = {
    ...src,
    segments: segments.map((s) => (s.loop ? { ...s, loop: false } : s)),
  };
  let total = 0;
  for (const s of segments) total += s.repeat * s.measures * STEPS_PER_MEASURE * stepSeconds(s);

  const octx = new OfflineAudioContext(2, Math.max(1, Math.ceil((total + RENDER_TAIL_S) * RENDER_SR)), RENDER_SR);
  await octx.audioWorklet.addModule(WORKLET_MODULE_URL);
  const osynth = new WorkletSynthesizer(octx, {
    eventsEnabled: false,
    convolverMode: false,
    decodedSampleBudget: DECODED_SAMPLE_BUDGET,
  });
  const ochain = buildMasterChain(octx, osynth);
  ochain.masterGain.gain.value = masterVolume;
  ochain.setReverbSend(reverbSend);
  ochain.setCompressorEnabled(compressorOn);
  // Fresh font copy — the live buffer was transferred (detached) into its worklet.
  await osynth.soundBankManager.addSoundBank(await fetchSf3(), 'main');

  // Facade engine: the transport believes it is live. now() reports 0 once (so
  // a song-scope play back-dates passStart to 0), then jumps past the end so
  // the first tick schedules the ENTIRE song synchronously; the huge latency
  // keeps the live cursor from ever "hearing" the end and stopping the walk.
  let nowCalls = 0;
  const oSendProgram = programSender(osynth);
  const facade = {
    now() { return nowCalls++ === 0 ? 0 : total + 1; },
    get outputLatency() { return 1e9; },
    stopAll() {},
    scheduleNote({ channel, program, pitch, velocity, startSec, durationSec, bank }) {
      oSendProgram(channel, program, bank, { time: startSec });
      if (pitch === undefined || pitch === null) return;
      osynth.noteOn(channel, pitch, velocity, { time: startSec });
      osynth.noteOff(channel, pitch, { time: startSec + durationSec });
    },
  };
  const transport = createTransport({ getSong: () => target, engine: facade });
  transport.play({ scope: 'song' }); // posts every note into the worklet's queue
  transport.stop();                  // kill the timer; facade stopAll keeps voices

  // Delivery proof: port messages are FIFO, so the snapshot response can only
  // arrive after every note message above has been processed by the worklet
  // (future-timed notes now sit in its event queue, flushed sample-accurate
  // as the render clock advances). Chromium may otherwise finish the offline
  // render before delivering port messages → silent file.
  let timer = null;
  try {
    await Promise.race([
      osynth.getSnapshot(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(
          'renderSong: audio worklet did not accept the scheduled events')), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }

  const buf = await octx.startRendering();
  return audioBufferToWav(buf, {
    format: 's16le',
    normalizeAudio: false, // honest levels; the master compressor guards clipping
    loopStart: undefined,
    loopEnd: undefined,
    metadata: {},
  });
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
  let chain = null;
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
    chain = buildMasterChain(ctx, synth);
  } catch (e) {
    console.warn('[soundblocks] audio unavailable — running silent', e);
    synth = null;
    chain = null;
  }
  const silent = !synth;

  const sendProgram = programSender(synth);
  const trackVolumes = new Map(); // channel → desired 0..1 gain
  // Master-bus state, mirrored into offline renders by renderSong().
  let masterVolume = 1;
  let reverbSend = 0;      // default 0: no audible change until the user moves it
  let compressorOn = true; // default on

  const nowSec = () => (ctx ? ctx.currentTime : 0);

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
      masterVolume = v;
      if (chain) chain.masterGain.gain.value = v;
    },

    /** Reverb send 0..1 (post-masterGain → convolver → destination). Default 0. */
    setReverbSend(v) {
      reverbSend = Math.min(1, Math.max(0, Number(v) || 0));
      if (chain) chain.setReverbSend(reverbSend);
    },

    /** Master compressor on/off (default on; off = true bypass via the dry bus). */
    setCompressorEnabled(on) {
      compressorOn = !!on;
      if (chain) chain.setCompressorEnabled(compressorOn);
    },

    /** Whole-song offline render → 16-bit PCM WAV Blob (44.1 kHz). Rejects on
     *  a silent engine. Loop segments render their `repeat` passes. */
    async renderSong(song) {
      if (silent) throw new Error('renderSong: audio engine is silent — WebAudio unavailable');
      return renderSongOffline(song, { masterVolume, reverbSend, compressorOn });
    },

    dispose() {
      if (synth) { try { synth.destroy(); } catch { /* already destroyed */ } }
      if (ctx) ctx.close().catch(() => {});
    },
  };
  return engine;
}
