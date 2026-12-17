// SoundBlocks storage tests — plain script, throws on failure.
// Bun (no localStorage by default): every function must return null/no-op,
// never throw. Then a fake localStorage proves round-trips + corruption handling.
import { strict as assert } from 'node:assert';
import {
  saveAutosave, loadAutosave, saveSlot, loadSlot, listSlots, deleteSlot,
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
  assert.equal(saveSlot(1, fixture()), false);
  assert.equal(loadSlot(1), null);
  jsonEq(listSlots(), [null, null, null]);
  assert.equal(deleteSlot(1), false);
  // invalid slot numbers: no throw
  for (const n of [0, 4, -1, 1.5, NaN, '1', null]) {
    assert.equal(saveSlot(n, fixture()), false);
    assert.equal(loadSlot(n), null);
    assert.equal(deleteSlot(n), false);
  }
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

  assert.equal(saveSlot(1, song), true);
  assert.equal(saveSlot(3, fixture()), true);
  assert.equal(loadSlot(1).title, 'Saved Song');
  assert.equal(loadSlot(2), null);
  assert.equal(loadSlot(3).title, 'Saved Song');

  const slots = listSlots();
  assert.equal(slots.length, 3);
  assert.equal(slots[0].n, 1);
  assert.equal(slots[0].title, 'Saved Song');
  assert.equal(typeof slots[0].savedAt, 'number');
  assert.equal(slots[1], null);
  assert.equal(slots[2].title, 'Saved Song');

  assert.equal(deleteSlot(1), true);
  assert.equal(loadSlot(1), null);
  assert.equal(listSlots()[0], null);

  // track ORDER survives save+load (slot + autosave), through the model
  // validation pass too — regression pin for "re-loading changes order".
  {
    const ordered = createSong({ title: 'Order' });
    const progs = [48, 32, 0];
    const ids = progs.map((p) => addTrack(ordered, ordered.segments[0].id, { kind: 'gm', program: p }).id);
    saveAutosave(ordered);
    saveSlot(1, ordered);
    for (const back of [loadAutosave(), loadSlot(1)]) {
      jsonEq(back.segments[0].tracks.map((t) => t.id), ids);
      jsonEq(back.segments[0].tracks.map((t) => t.sound.program), progs);
      const validated = deserializeSong(serializeSong(back));
      jsonEq(validated.segments[0].tracks.map((t) => t.id), ids, 'validation keeps order');
    }
  }

  // corrupt payloads → null, no throw
  store.set('soundblocks:slot:2', '{not json');
  assert.equal(loadSlot(2), null);
  store.set('soundblocks:slot:2', JSON.stringify({ junk: true }));
  assert.equal(loadSlot(2), null);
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
  assert.equal(saveSlot(1, song), false);
  assert.equal(loadSlot(1), null);
  jsonEq(listSlots(), [null, null, null]);
  assert.equal(deleteSlot(1), false);
}

// restore env for other test files in the same kernel
if (hadLS) globalThis.localStorage = savedLS;
else delete globalThis.localStorage;

console.log('storage.test.js: OK');