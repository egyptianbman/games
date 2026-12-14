// Purrfect Stack — audio slice: WebAudio over assets/audio/*.mp3 (all CC0,
// see assets/audio/CREDITS.md). Lazy init on first user gesture (iOS).
const MEOWS = [
  'meow-a', 'meow-d', 'meow-f', 'meow-g', 'meow-short',
  'meow-small', 'meow-high', 'meow-begging', // meow-food dropped: noisy source rec
];
const ALL = [...MEOWS, 'purr-loop'];

const MUTE_KEY = 'purrfect-stack.muted';
const MASTER_GAIN = 0.65;
const PURR_GAIN = 0.25;
const FADE = 0.3;

export function createAudio() {
  let ctx = null;
  let master = null;
  const buffers = new Map();
  let purrSrc = null;
  let purrGain = null;
  let warned = false;

  let muted = false;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch { /* private mode */ }

  async function loadBuffer(name) {
    const url = new URL(`../assets/audio/${name}.mp3`, import.meta.url);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      buffers.set(name, buf);
    } catch (err) {
      if (!warned) {
        warned = true;
        console.warn(`[purrfect-stack] audio unavailable, continuing silent:`, err);
      }
    }
  }

  async function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        console.warn('[purrfect-stack] WebAudio unsupported, continuing silent.');
        return;
      }
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_GAIN;
      master.connect(ctx.destination);
      await Promise.all(ALL.map(loadBuffer));
    }
    // resume() may not settle without a gesture — never block the caller on it.
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  const lastAt = new Map();
  let voices = 0;

  function play(name) {
    if (!ctx) return;
    const buf = buffers.get(name);
    if (!buf) {
      if (!warned) {
        warned = true;
        console.warn(`[purrfect-stack] missing sound "${name}", continuing silent.`);
      }
      return;
    }
    const now = ctx.currentTime;
    if (now - (lastAt.get(name) ?? -1) < 0.2) return; // debounce repeats
    if (voices >= 3) return;                          // polyphony cap
    lastAt.set(name, now);
    voices++;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    const dur = buf.duration;
    const fadeOut = Math.min(0.08, dur * 0.4);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.01); // click-free onset
    gain.gain.setValueAtTime(1, now + Math.max(0.01, dur - fadeOut));
    gain.gain.linearRampToValueAtTime(0, now + dur);  // click-free tail
    src.connect(gain).connect(master);
    src.onended = () => { voices--; };
    src.start();
  }

  function playRandomMeow() {
    play(MEOWS[Math.floor(Math.random() * MEOWS.length)]);
  }

  function startPurr() {
    if (!ctx || purrSrc) return;
    const buf = buffers.get('purr-loop');
    if (!buf) return;
    purrSrc = ctx.createBufferSource();
    purrSrc.buffer = buf;
    purrSrc.loop = true;
    purrGain = ctx.createGain();
    purrGain.gain.setValueAtTime(0, ctx.currentTime);
    purrGain.gain.linearRampToValueAtTime(PURR_GAIN, ctx.currentTime + FADE);
    purrSrc.connect(purrGain).connect(master);
    purrSrc.start();
  }

  function stopPurr() {
    if (!ctx || !purrSrc) return;
    const src = purrSrc;
    const gain = purrGain;
    purrSrc = null;
    purrGain = null;
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + FADE);
    src.stop(t + FADE);
  }

  function setMuted(value) {
    muted = !!value;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch { /* private mode */ }
    if (master) master.gain.value = muted ? 0 : MASTER_GAIN;
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  return {
    unlock,
    play,
    playRandomMeow,
    startPurr,
    stopPurr,
    setMuted,
    toggleMute,
    get muted() { return muted; },
  };
}