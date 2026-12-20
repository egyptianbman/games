// SoundBlocks — localStorage persistence. NEVER throws: private-mode Safari
// and headless Bun (no localStorage) must both degrade to null/no-op.
// Keys: 'soundblocks:autosave', 'soundblocks:library'. Legacy 'soundblocks:slot:1..3'
// migrate into library entries on the first library call. No debouncing here
// (main.js debounces autosave).

const AUTO_KEY = 'soundblocks:autosave';
const LIB_KEY = 'soundblocks:library';
const LIB_CAP = 20;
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

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLibrary() {
  const store = ls();
  if (!store) return null;
  try {
    const raw = store.getItem(LIB_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return null;
    return arr.filter((e) => e && typeof e === 'object' && typeof e.id === 'string' && e.song);
  } catch {
    return null;
  }
}

function writeLibrary(entries) {
  const store = ls();
  if (!store) return false;
  try {
    store.setItem(LIB_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false; // quota exceeded, etc.
  }
}

// Legacy slot keys → library entries named 'Slot n'. Idempotent: no-op once
// the library key exists or no slot keys remain.
function migrateLegacySlots() {
  const store = ls();
  if (!store) return;
  try {
    if (store.getItem(LIB_KEY)) return;
    const entries = [];
    const slots = [];
    for (let n = 1; n <= 3; n += 1) {
      const payload = readMeta(slotKey(n));
      if (payload && payload.song) {
        entries.push({
          id: newId(),
          name: `Slot ${n}`,
          savedAt: typeof payload.savedAt === 'number' ? payload.savedAt : Date.now(),
          song: payload.song,
        });
        slots.push(n);
      }
    }
    // delete legacy slots ONLY after the library write succeeds (quota-safe)
    if (entries.length && writeLibrary(entries)) for (const n of slots) store.removeItem(slotKey(n));
  } catch {
    // best-effort; library fns still degrade to empty
  }
}

export function listLibrary() {
  migrateLegacySlots();
  const lib = readLibrary();
  if (!lib) return [];
  return lib.slice().sort((a, b) => b.savedAt - a.savedAt);
}

// Upsert by name: saving the same name again replaces the old entry.
// Returns { ok, dropped } — dropped > 0 means the 20-entry cap evicted songs.
export function saveLibrarySong(name, song) {
  migrateLegacySlots();
  if (!song) return { ok: false, dropped: 0 };
  const lib = readLibrary() || [];
  const entry = {
    id: newId(),
    name: String(name || '').trim() || 'Untitled',
    savedAt: Date.now(),
    song,
  };
  const next = [entry, ...lib.filter((e) => e.name !== entry.name)]
    .sort((a, b) => b.savedAt - a.savedAt);
  const dropped = Math.max(0, next.length - LIB_CAP);
  return { ok: writeLibrary(next.slice(0, LIB_CAP)), dropped };
}

export function loadLibrarySong(id) {
  migrateLegacySlots();
  const lib = readLibrary();
  if (!lib) return null;
  const entry = lib.find((e) => e.id === id);
  return entry ? entry.song : null;
}

export function renameLibrarySong(id, name) {
  const lib = readLibrary();
  if (!lib) return false;
  const entry = lib.find((e) => e.id === id);
  if (!entry) return false;
  const next = String(name || '').trim();
  if (!next || next === entry.name) return next === entry.name;
  entry.name = next;
  return writeLibrary(lib);
}

export function deleteLibrarySong(id) {
  const lib = readLibrary();
  if (!lib) return false;
  const next = lib.filter((e) => e.id !== id);
  if (next.length === lib.length) return false;
  return writeLibrary(next);
}
