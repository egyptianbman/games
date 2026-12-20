// SoundBlocks storage tests — plain script, throws on failure.
// Bun (no localStorage by default): every function must return null/no-op,
// never throw. Then a fake localStorage proves round-trips + corruption handling.
import { strict as assert } from 'node:assert';
import {
  saveAutosave, loadAutosave,
  listLibrary, saveLibrarySong, loadLibrarySong, renameLibrarySong, deleteLibrarySong,
} from '../src/storage.js';
import { createSong, addTrack, setCell, serializeSong, deserializeSong } from '../src/model.js';

// arrays from imported modules trip Bun's strict deepEqual — compare via JSON
const jsonEq = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

function fixture() {
  const song = createSong({ title: 'Saved Song', tempo: 90 });
  const seg = song.segments[0];
  const t = addTrack(song, seg.id, { kind: 'gm', program: 0 });
  setCell(song, seg.id, t.id, 0, { pitch: 60, velocity: 100 });
  return song;
}

const hadLS = 'localStorage' in globalThis;
const savedLS = globalThis.localStorage;

// ---------- no localStorage (Bun default): never throws ----------
{
  delete globalThis.localStorage;
  assert.equal(saveAutosave(fixture()), false);
  assert.equal(loadAutosave(), null);
  jsonEq(listLibrary(), []);
  assert.equal(saveLibrarySong('x', fixture()).ok, false);
  assert.equal(loadLibrarySong('nope'), null);
  assert.equal(renameLibrarySong('nope', 'y'), false);
  assert.equal(deleteLibrarySong('nope'), false);
  assert.equal(saveAutosave(null), false);
}

// ---------- fake localStorage: round-trip ----------
{
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  const song = fixture();
  assert.equal(saveAutosave(song), true);
  const back = loadAutosave();
  assert.equal(back.title, 'Saved Song');
  jsonEq(back, JSON.parse(JSON.stringify(song)));

  // library CRUD round-trip
  const r1 = saveLibrarySong('Alpha', song);
  assert.equal(r1.ok, true);
  assert.equal(r1.dropped, 0);
  const r2 = saveLibrarySong('Beta', fixture());
  assert.equal(r2.ok, true);
  let lib = listLibrary();
  assert.equal(lib.length, 2);
  assert.equal(lib[0].name, 'Beta'); // newest first
  assert.equal(lib[1].name, 'Alpha');
  const alpha = lib[1];
  assert.equal(typeof alpha.id, 'string');
  assert.equal(typeof alpha.savedAt, 'number');
  jsonEq(loadLibrarySong(alpha.id), JSON.parse(JSON.stringify(song)));
  assert.equal(loadLibrarySong('missing'), null);

  // rename
  assert.equal(renameLibrarySong(alpha.id, 'Renamed'), true);
  assert.equal(listLibrary().find((e) => e.id === alpha.id).name, 'Renamed');
  assert.equal(renameLibrarySong('missing', 'x'), false);

  // upsert by name replaces (new id), no duplicate
  saveLibrarySong('Renamed', fixture());
  const renamed = listLibrary().find((e) => e.name === 'Renamed');
  assert.equal(listLibrary().length, 2);
  assert.notEqual(renamed.id, alpha.id);

  // delete
  assert.equal(deleteLibrarySong(renamed.id), true);
  assert.equal(deleteLibrarySong(renamed.id), false);
  assert.equal(listLibrary().length, 1);

  // cap: 20 newest-wins, dropped flag counts evictions
  let lastDropped = 0;
  for (let i = 0; i < 22; i += 1) {
    lastDropped = saveLibrarySong(`Song ${i}`, song).dropped;
  }
  lib = listLibrary();
  assert.equal(lib.length, 20);
  assert.equal(lib[0].name, 'Song 21');
  assert.equal(lib[19].name, 'Song 2');
  assert.equal(lastDropped, 1); // 1 pre-existing entry + 22 saves → 1 eviction

  // track ORDER survives save+load (slot + autosave), through the model
  // validation pass too — regression pin for "re-loading changes order".
  {
    const ordered = createSong({ title: 'Order' });
    const progs = [48, 32, 0];
    const ids = progs.map((p) => addTrack(ordered, ordered.segments[0].id, { kind: 'gm', program: p }).id);
    saveAutosave(ordered);
    saveLibrarySong('Order', ordered);
    for (const back of [loadAutosave(), loadLibrarySong(listLibrary()[0].id)]) {
      jsonEq(back.segments[0].tracks.map((t) => t.id), ids);
      jsonEq(back.segments[0].tracks.map((t) => t.sound.program), progs);
      const validated = deserializeSong(serializeSong(back));
      jsonEq(validated.segments[0].tracks.map((t) => t.id), ids, 'validation keeps order');
    }
  }

  // corrupt payloads → null, no throw
  store.set('soundblocks:library', '{not json');
  jsonEq(listLibrary(), []);
  store.set('soundblocks:library', JSON.stringify([{ junk: true }, { id: 'a', song: fixture() }]));
  assert.equal(listLibrary().length, 1); // malformed entries filtered out
  store.set('soundblocks:autosave', '[]');
  assert.equal(loadAutosave(), null);

  // throwing storage (private-mode Safari simulation): every fn swallows
  globalThis.localStorage = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); },
  };
  assert.equal(saveAutosave(song), false);
  assert.equal(loadAutosave(), null);
  jsonEq(listLibrary(), []);
  assert.equal(saveLibrarySong('x', song).ok, false);
  assert.equal(loadLibrarySong('a'), null);
  assert.equal(renameLibrarySong('a', 'b'), false);
  assert.equal(deleteLibrarySong('a'), false);
}

// ---------- legacy slot migration ----------
{
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const song = fixture();
  for (const n of [1, 2, 3]) {
    store.set(`soundblocks:slot:${n}`, JSON.stringify({ savedAt: 1000 + n, song }));
  }
  const lib = listLibrary();
  assert.equal(lib.length, 3);
  jsonEq(lib.map((e) => e.name), ['Slot 3', 'Slot 2', 'Slot 1']); // newest savedAt first
  for (const n of [1, 2, 3]) {
    assert.equal(store.has(`soundblocks:slot:${n}`), false, `slot ${n} deleted`);
  }
  jsonEq(loadLibrarySong(lib[0].id), JSON.parse(JSON.stringify(song)));
  // idempotent: second call changes nothing
  assert.equal(listLibrary().length, 3);

  // migration does NOT clobber an existing library
  store.clear();
  store.set('soundblocks:library', JSON.stringify([{ id: 'keep', name: 'Keep', savedAt: 5, song }]));
  store.set('soundblocks:slot:1', JSON.stringify({ savedAt: 9, song }));
  assert.equal(listLibrary().length, 1);
  assert.equal(store.has('soundblocks:slot:1'), true); // untouched, library wins
}

// restore env for other test files in the same kernel
if (hadLS) globalThis.localStorage = savedLS;
else delete globalThis.localStorage;

console.log('storage.test.js: OK');