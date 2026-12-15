// SoundBlocks — localStorage persistence. NEVER throws: private-mode Safari
// and headless Bun (no localStorage) must both degrade to null/no-op.
// Keys: 'soundblocks:autosave', 'soundblocks:slot:1..3'. No debouncing here
// (main.js debounces autosave).

const AUTO_KEY = 'soundblocks:autosave';
const slotKey = (n) => `soundblocks:slot:${n}`;

function ls() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null; // private-mode Safari throws on property ACCESS
  }
}

function write(key, song) {
  const store = ls();
  if (!store || !song) return false;
  try {
    store.setItem(key, JSON.stringify({ savedAt: Date.now(), song }));
    return true;
  } catch {
    return false; // quota exceeded, etc.
  }
}

function read(key) {
  const store = ls();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    return payload && typeof payload === 'object' && payload.song ? payload.song : null;
  } catch {
    return null;
  }
}

function readMeta(key) {
  const store = ls();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

export function saveAutosave(song) {
  return write(AUTO_KEY, song);
}

export function loadAutosave() {
  return read(AUTO_KEY);
}

export function saveSlot(n, song) {
  if (!Number.isInteger(n) || n < 1 || n > 3) return false;
  return write(slotKey(n), song);
}

export function loadSlot(n) {
  if (!Number.isInteger(n) || n < 1 || n > 3) return null;
  return read(slotKey(n));
}

export function listSlots() {
  const out = [];
  for (let n = 1; n <= 3; n += 1) {
    const payload = readMeta(slotKey(n));
    out.push(payload && payload.song && typeof payload.song.title === 'string'
      ? { n, title: payload.song.title, savedAt: payload.savedAt }
      : null);
  }
  return out;
}

export function deleteSlot(n) {
  const store = ls();
  if (!store || !Number.isInteger(n) || n < 1 || n > 3) return false;
  try {
    store.removeItem(slotKey(n));
    return true;
  } catch {
    return false;
  }
}