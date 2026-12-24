// Fully procedural WebAudio sound: cheerful UI blips, juicy packing sounds,
// a toy-truck engine hum, a friendly horn and a gentle looping tune.
// Nothing to download, and every call safely no-ops before the first gesture.

import { STORAGE_KEYS } from './config.js';

function readMuted() {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.muted) === '1';
  } catch {
    return false;
  }
}

function writeMuted(muted) {
  try {
    window.localStorage.setItem(STORAGE_KEYS.muted, muted ? '1' : '0');
  } catch {
    /* storage unavailable — keep session-only mute */
  }
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let sfxBus = null;
  let musicBus = null;
  let noiseBuffer = null;
  let engine = null;
  let muted = readMuted();
  let musicRequested = false;
  let musicTimer = null;
  let nextNoteTime = 0;
  let step = 0;
  let unlocked = false;

  function unlock() {
    if (unlocked) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
    } catch {
      return;
    }
    unlocked = true;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.95;
    sfxBus.connect(master);

    musicBus = ctx.createGain();
    musicBus.gain.value = 0.0;
    musicBus.connect(master);

    // white-noise buffer for percussive blips
    const len = Math.floor(ctx.sampleRate * 1.0);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    buildEngine();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (musicRequested) startMusicScheduler();
  }

  function buildEngine() {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 62;
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 31;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(sfxBus);
    osc.start();
    osc2.start();
    engine = { osc, osc2, filter, gain, target: 0, ratio: 0 };
  }

  /* ------------------------------------------------------------
     Building blocks
     ------------------------------------------------------------ */
  function tone(freq, dur, opts = {}) {
    if (!ctx) return;
    const {
      type = 'sine', gain = 0.2, slideTo = null, attack = 0.006,
      when = 0, bus = sfxBus, detune = 0,
    } = opts;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    osc.detune.value = detune;
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(attack, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(bus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function noise(dur, opts = {}) {
    if (!ctx || !noiseBuffer) return;
    const {
      gain = 0.2, type = 'lowpass', freq = 1200, freqEnd = null, q = 0.8,
      when = 0, bus = sfxBus,
    } = opts;
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    src.start(t0, Math.random() * 0.4, dur + 0.05);
  }

  /* ------------------------------------------------------------
     Sound effects
     ------------------------------------------------------------ */
  const SFX = {
    click() {
      tone(680, 0.07, { type: 'triangle', gain: 0.14 });
      tone(1020, 0.05, { type: 'sine', gain: 0.07, when: 0.02 });
    },
    pickup() {
      tone(520, 0.1, { type: 'triangle', gain: 0.18, slideTo: 760 });
      tone(880, 0.12, { type: 'sine', gain: 0.12, when: 0.08 });
    },
    pack() {
      tone(210, 0.14, { type: 'sine', gain: 0.28, slideTo: 105 });
      noise(0.07, { gain: 0.14, freq: 900 });
      tone(660, 0.1, { type: 'triangle', gain: 0.12, when: 0.04 });
    },
    seal() {
      noise(0.36, { gain: 0.16, type: 'bandpass', freq: 2400, freqEnd: 520, q: 1.4 });
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone(f, 0.2, { type: 'triangle', gain: 0.16, when: 0.16 + i * 0.075 });
      });
    },
    roll() {
      noise(0.6, { gain: 0.09, type: 'bandpass', freq: 320, freqEnd: 520, q: 1.0 });
      tone(130, 0.55, { type: 'sawtooth', gain: 0.055, slideTo: 190 });
    },
    grab() {
      tone(360, 0.1, { type: 'triangle', gain: 0.18, slideTo: 540 });
      tone(900, 0.1, { type: 'sine', gain: 0.1, when: 0.07 });
    },
    horn() {
      for (const detune of [-6, 6]) {
        tone(392, 0.42, { type: 'square', gain: 0.075, attack: 0.02, detune });
        tone(523.25, 0.42, { type: 'triangle', gain: 0.11, attack: 0.02, detune });
      }
    },
    spawn() {
      [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone(f, 0.26, { type: 'triangle', gain: 0.15, when: i * 0.065 });
      });
    },
    crash() {
      noise(0.38, { gain: 0.42, freq: 720, freqEnd: 160 });
      tone(170, 0.32, { type: 'sawtooth', gain: 0.26, slideTo: 48 });
      tone(90, 0.24, { type: 'sine', gain: 0.3, slideTo: 45 });
    },
    hurt() {
      tone(340, 0.34, { type: 'sawtooth', gain: 0.14, slideTo: 150 });
      tone(250, 0.28, { type: 'triangle', gain: 0.14, slideTo: 120, when: 0.06 });
    },
    deliver() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => tone(f, 0.34, { type: 'triangle', gain: 0.17, when: i * 0.09 }));
      [523.25, 659.25, 783.99].forEach((f) => tone(f, 0.85, { type: 'sine', gain: 0.075, when: 0.48, attack: 0.04 }));
      noise(0.5, { gain: 0.05, type: 'highpass', freq: 4200, when: 0.46 });
    },
    fail() {
      [392, 329.63, 261.63, 196].forEach((f, i) => {
        tone(f, 0.32, { type: 'triangle', gain: 0.17, when: i * 0.19, slideTo: f * 0.94 });
      });
      noise(0.3, { gain: 0.08, freq: 400, when: 0.62 });
    },
    star() {
      tone(1318.5, 0.24, { type: 'triangle', gain: 0.13 });
      tone(1568, 0.26, { type: 'sine', gain: 0.08, when: 0.05 });
    },
    unload() {
      tone(300, 0.14, { type: 'sine', gain: 0.2, slideTo: 140 });
      noise(0.08, { gain: 0.1, freq: 700 });
    },
    step() {
      noise(0.045, { gain: 0.055, freq: 420 });
    },
  };

  function play(name) {
    if (!unlocked) return;
    const fn = SFX[name];
    if (fn) {
      try { fn(); } catch { /* audio must never break gameplay */ }
    }
  }

  /* ------------------------------------------------------------
     Engine
     ------------------------------------------------------------ */
  function setEngine(active, ratio = 0, throttle = 0) {
    if (!engine) return;
    const t = ctx.currentTime;
    const r = Math.max(0, Math.min(1.2, ratio));
    const target = active ? 0.028 + r * 0.038 + (throttle ? 0.012 : 0) : 0;
    engine.gain.gain.setTargetAtTime(target, t, 0.08);
    const freq = 56 + r * 92 + (throttle ? 7 : 0);
    engine.osc.frequency.setTargetAtTime(freq, t, 0.09);
    engine.osc2.frequency.setTargetAtTime(freq * 0.5, t, 0.09);
    engine.filter.frequency.setTargetAtTime(280 + r * 1050 + (throttle ? 180 : 0), t, 0.09);
  }

  /* ------------------------------------------------------------
     Gentle looping tune (soft plucks + bass, 4-chord loop)
     ------------------------------------------------------------ */
  const BEAT = 0.46;
  // chord roots: C, Am, F, G (each 8 eighth-notes)
  const CHORDS = [
    { bass: 130.81, notes: [523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33] },
    { bass: 110.0, notes: [440.0, 523.25, 659.25, 523.25, 783.99, 659.25, 523.25, 493.88] },
    { bass: 87.31, notes: [349.23, 440.0, 523.25, 440.0, 659.25, 523.25, 440.0, 392.0] },
    { bass: 98.0, notes: [392.0, 493.88, 587.33, 493.88, 783.99, 659.25, 587.33, 493.88] },
  ];
  const MELODY = [
    0, 2, 1, 3, 2, -1, 1, 2,
    0, 2, 3, 1, 2, -1, 0, 1,
    2, 1, 3, 2, 1, -1, 2, 3,
    1, 2, 3, 2, 1, 0, 2, -1,
  ];
  const MELODY_HI = [659.25, 783.99, 880.0, 1046.5];

  function scheduler() {
    if (!ctx || !musicRequested) return;
    while (nextNoteTime < ctx.currentTime + 0.35) {
      const chordIndex = Math.floor(step / 8) % CHORDS.length;
      const chord = CHORDS[chordIndex];
      const inBar = step % 8;
      const when = Math.max(0, nextNoteTime - ctx.currentTime);
      // bass on beats 1 and 3
      if (inBar === 0 || inBar === 4) {
        tone(chord.bass, BEAT * 1.7, { type: 'sine', gain: 0.12, when, attack: 0.02, bus: musicBus });
      }
      // soft chord pad on bar start
      if (inBar === 0) {
        chord.notes.slice(0, 3).forEach((f) => tone(f / 2, BEAT * 7.2, { type: 'sine', gain: 0.028, when, attack: 0.35, bus: musicBus }));
      }
      // plucky melody
      const m = MELODY[(step % MELODY.length)];
      if (m >= 0) {
        const pattern = step % 32;
        const hi = pattern >= 8 && pattern < 16 || pattern >= 24;
        const f = hi ? MELODY_HI[m] : chord.notes[inBar];
        tone(f, BEAT * (hi ? 0.9 : 1.25), { type: 'triangle', gain: 0.055, when, attack: 0.008, bus: musicBus });
      } else if (inBar % 4 === 3) {
        // tiny sparkle pickup
        tone(MELODY_HI[2], BEAT * 0.5, { type: 'sine', gain: 0.03, when, bus: musicBus });
      }
      nextNoteTime += BEAT / 2;
      step++;
    }
  }

  function startMusicScheduler() {
    if (musicTimer !== null) return;
    nextNoteTime = ctx.currentTime + 0.12;
    musicTimer = window.setInterval(scheduler, 120);
  }

  function setMusic(on) {
    musicRequested = !!on;
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(on ? 0.85 : 0.0, ctx.currentTime, 0.25);
    if (on) startMusicScheduler();
  }

  function setMuted(value) {
    muted = !!value;
    writeMuted(muted);
    if (ctx && master) {
      master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.03);
    }
    return muted;
  }

  function toggleMuted() {
    return setMuted(!muted);
  }

  return {
    unlock,
    play,
    setEngine,
    setMusic,
    setMuted,
    toggleMuted,
    get muted() { return muted; },
    get ready() { return unlocked; },
  };
}
