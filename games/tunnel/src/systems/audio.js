import { CONFIG } from '../config.js';

// Everything here is generated at runtime: oscillators, one white-noise buffer
// and biquad filters. No files, no network.
export function createAudio() {
  const cfg = CONFIG.audio;
  const eng = cfg.engine;
  const passCfg = cfg.pass;

  let ctx = null;
  let master = null;
  let noise = null;
  let engine = null;          // { gain, filter, osc, sub }
  let engineRunning = false;
  let liveVoices = 0;
  let muted = !cfg.enabled;
  let disposed = false;

  function live() {
    return !disposed && ctx !== null && master !== null;
  }

  function resume() {
    if (ctx.state !== 'suspended') return;
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  }

  function makeNoise() {
    const frames = Math.max(1, Math.ceil(ctx.sampleRate * cfg.crash.duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // Engine voice: two slightly detuned triangles give a wide, smooth body, and a
  // quiet high sine partial adds electric sheen. There is deliberately no sub
  // oscillator — a low sine octave is the strongest single cue for combustion,
  // and it is what made the previous voice read as a motorcycle.
  function buildEngine() {
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = eng.filterBase;
    // Low Q: any resonance here turns the sweep into an audible honk.
    filter.Q.value = 0.6;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = eng.baseFreq;

    const wide = ctx.createOscillator();
    wide.type = 'triangle';
    wide.frequency.value = eng.baseFreq;
    wide.detune.value = eng.detuneCents;

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = eng.shimmerGain;
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.value = eng.baseFreq * eng.shimmerRatio;

    osc.connect(filter);
    wide.connect(filter);
    filter.connect(gain);
    // The shimmer bypasses the lowpass so the sheen survives at low throttle.
    shimmer.connect(shimmerGain);
    shimmerGain.connect(gain);
    gain.connect(master);

    osc.start();
    wide.start();
    shimmer.start();

    engine = { gain, filter, osc, wide, shimmer, shimmerGain };
  }

  function claimVoice() {
    if (liveVoices >= cfg.maxVoices) return false;
    liveVoices++;
    return true;
  }

  function releaseVoice(nodes) {
    return () => {
      liveVoices = Math.max(0, liveVoices - 1);
      for (let i = 0; i < nodes.length; i++) nodes[i].disconnect();
    };
  }

  // Short pitched blip with a percussive envelope. Perfect rings get the higher
  // frequency and the brighter waveform, so a streak audibly climbs.
  function blip(freq, level, duration, type) {
    if (!claimVoice()) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
    osc.onended = releaseVoice([osc, gain]);
  }

  function unlock() {
    if (disposed || !cfg.enabled) return;
    if (!ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      try {
        ctx = new Ctor();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : cfg.masterVolume;
        master.connect(ctx.destination);
        noise = makeNoise();
        buildEngine();
      } catch {
        // No WebAudio (or it refused): stay silent rather than break the loop.
        ctx = null;
        master = null;
        noise = null;
        engine = null;
        return;
      }
    }
    resume();
  }

  function rampEngine(target) {
    engine.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
  }

  function startEngine() {
    if (!live()) return;
    engineRunning = true;
    resume();
    rampEngine(eng.gain);
  }

  function stopEngine() {
    if (!live()) return;
    engineRunning = false;
    rampEngine(0.0001);
  }

  // Called every frame: modulate the three oscillator frequencies and the filter,
  // never touch the node graph. setTargetAtTime keeps the ramp smooth without
  // piling up scheduled events.
  function setEngine(speed, boost) {
    if (!live() || !engineRunning) return;
    const t = ctx.currentTime;
    const freq = eng.baseFreq + speed * eng.freqPerSpeed + (boost ? eng.boostFreq : 0);
    const cutoff = eng.filterBase + speed * eng.filterPerSpeed;
    engine.osc.frequency.setTargetAtTime(freq, t, 0.05);
    engine.wide.frequency.setTargetAtTime(freq, t, 0.05);
    engine.shimmer.frequency.setTargetAtTime(freq * eng.shimmerRatio, t, 0.05);
    engine.filter.frequency.setTargetAtTime(cutoff, t, 0.05);
  }

  function playPass(tier) {
    if (!live() || muted) return;
    if (tier === 'clip') {
      // Dull thud: low, dark, short — distinct from the ring blips by pitch.
      blip(passCfg.clipFreq, passCfg.gain, passCfg.duration, 'triangle');
      return;
    }
    const perfect = tier === 'perfect';
    blip(
      perfect ? passCfg.perfectFreq : passCfg.baseFreq,
      passCfg.gain,
      passCfg.duration,
      perfect ? 'triangle' : 'sine',
    );
  }

  function playCrash() {
    if (!live() || muted) return;
    if (!claimVoice()) return;
    const c = cfg.crash;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(c.filterStart, t);
    filter.frequency.exponentialRampToValueAtTime(c.filterEnd, t + c.duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(c.gain * c.noiseLevel, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + c.duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t);
    src.stop(t + c.duration);
    src.onended = releaseVoice([src, filter, gain]);
  }

  // Muting rides the master gain, so it is instant, reversible and never stops
  // the engine nodes (which would cost a ramp and a rebuild on unmute).
  function setMuted(next) {
    muted = !!next;
    if (!live()) return;
    master.gain.setTargetAtTime(muted ? 0 : cfg.masterVolume, ctx.currentTime, 0.01);
  }

  function isMuted() {
    return muted;
  }

  function dispose() {
    disposed = true;
    engineRunning = false;
    if (!ctx) return;
    try {
      if (engine) {
        engine.osc.stop();
        engine.wide.stop();
        engine.shimmer.stop();
        engine.osc.disconnect();
        engine.wide.disconnect();
        engine.shimmer.disconnect();
        engine.shimmerGain.disconnect();
        engine.filter.disconnect();
        engine.gain.disconnect();
      }
      master.disconnect();
      ctx.close();
    } catch {
      // Already closed, or the context never started.
    }
    ctx = null;
    master = null;
    noise = null;
    engine = null;
  }

  return {
    unlock,
    startEngine,
    stopEngine,
    setEngine,
    playPass,
    playCrash,
    setMuted,
    isMuted,
    dispose,
  };
}