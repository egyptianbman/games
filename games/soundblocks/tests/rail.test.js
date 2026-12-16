// SoundBlocks — rail.test.js: pure logic only (no DOM). Run with Bun:
//   await import('/home/beshoy/junk/games/games/soundblocks/tests/rail.test.js')

import { strict as assert } from 'node:assert';
import { computeDropIndex, modelIndexFor, menuActions, tempoBadge } from '../src/rail.js';
import {
  moveSegment, setSegmentMeasures, setSegmentRepeat, setSegmentLoop,
  duplicateSegment, insertSegment, removeSegment, renameSegment,
} from '../src/model.js';

// ---------- inline fixture (Grid's fixtures.js is NOT imported) ----------

const seg = (id, name, extra = {}) => ({
  id, name, color: '#4dc9ff', measures: 4, repeat: 1, loop: false, ...extra,
});

const fixtureSong = () => ({
  version: 1,
  title: 'Test',
  tempo: 120,
  key: 0,
  scale: 'major',
  tracks: [],
  segments: [seg('a', 'Intro'), seg('b', 'Verse'), seg('c', 'Chorus')],
  activeSegmentId: 'a',
});

// apply a rail intent to a song exactly like main.js would
function apply(song, intent) {
  switch (intent.type) {
    case 'reorder': return moveSegment(song, intent.fromId, intent.toIndex);
    case 'setMeasures': return setSegmentMeasures(song, intent.id, intent.measures);
    case 'setRepeat': return setSegmentRepeat(song, intent.id, intent.n);
    case 'toggleLoop': {
      const s = song.segments.find((x) => x.id === intent.id);
      return setSegmentLoop(song, intent.id, !s.loop);
    }
    case 'duplicate': return duplicateSegment(song, intent.id);
    case 'insert': return insertSegment(song, intent.afterId);
    case 'remove': return removeSegment(song, intent.id);
    case 'rename': return renameSegment(song, intent.id, intent.name);
    case 'jump': return; // no model change
    case 'play-section': return; // no model change (transport only)
    case 'section-tempo': {
      const s = song.segments.find((x) => x.id === intent.segId);
      return (s.tempo = intent.tempo > 0 ? intent.tempo : 0);
    }
    default: assert.fail(`unknown intent ${intent.type}`);
  }
}

// ---------- computeDropIndex ----------

{
  const rects = [
    { left: 0, width: 100 },
    { left: 100, width: 100 },
    { left: 200, width: 100 },
  ];
  assert.equal(computeDropIndex(rects, -50), 0, 'left of everything → 0');
  assert.equal(computeDropIndex(rects, 40), 0, 'left half of chip 0 → 0');
  assert.equal(computeDropIndex(rects, 60), 1, 'right half of chip 0 → 1');
  assert.equal(computeDropIndex(rects, 150), 2, 'right half of chip 1 → 2');
  assert.equal(computeDropIndex(rects, 260), 3, 'right of everything → n');
  assert.equal(computeDropIndex([], 10), 0, 'empty row → 0');
}

// ---------- modelIndexFor (drop slot → post-removal index) ----------

{
  assert.equal(modelIndexFor(0, 3), 2, 'drag first to last slot shifts down');
  assert.equal(modelIndexFor(2, 0), 0, 'drag last to front unchanged');
  assert.equal(modelIndexFor(1, 1), 1, 'no-op slot');
  assert.equal(modelIndexFor(1, 2), 1, 'swap with next neighbor → same index');
}

// ---------- reorder: intent emission + resulting new order ----------

{
  const song = fixtureSong();
  // user drags 'a' (index 0) to the far-right slot (dropIndex 3)
  const fromIndex = song.segments.findIndex((s) => s.id === 'a');
  const dropIndex = computeDropIndex(
    [{ left: 0, width: 100 }, { left: 100, width: 100 }, { left: 200, width: 100 }],
    260,
  );
  const intent = {
    type: 'reorder',
    fromId: 'a',
    toIndex: modelIndexFor(fromIndex, dropIndex),
  };
  assert.deepEqual(intent, { type: 'reorder', fromId: 'a', toIndex: 2 });
  apply(song, intent);
  assert.deepEqual(song.segments.map((s) => s.id), ['b', 'c', 'a'], 'new order after reorder');
}

// ---------- menuActions payloads ----------

{
  const s = seg('x', 'Verse', { measures: 4 });
  const acts = menuActions(s);
  const byType = (t) => acts.filter((a) => a.intent.type === t).map((a) => a.intent);

  // measures: 2|4|8 with exact payload
  assert.deepEqual(byType('setMeasures'), [
    { type: 'setMeasures', id: 'x', measures: 2 },
    { type: 'setMeasures', id: 'x', measures: 4 },
    { type: 'setMeasures', id: 'x', measures: 8 },
  ]);

  // repeat 1..8
  assert.deepEqual(byType('setRepeat'), [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    type: 'setRepeat', id: 'x', n,
  })));

  // loop / duplicate / delete
  assert.deepEqual(byType('toggleLoop'), [{ type: 'toggleLoop', id: 'x' }]);
  assert.deepEqual(byType('duplicate'), [{ type: 'duplicate', id: 'x' }]);
  assert.deepEqual(byType('remove'), [{ type: 'remove', id: 'x' }]);

  // rename carries name=null (DOM layer prompts)
  const renames = byType('rename');
  assert.equal(renames.length, 1);
  assert.equal(renames[0].name, null);

  // looped segment's menu reflects current state in the label
  const looped = menuActions(seg('y', 'Y', { loop: true }));
  assert.ok(looped.some((a) => a.label === 'Loop: off'));
}

// ---------- setMeasures pad/truncate reaches the model correctly ----------

{
  const song = fixtureSong();
  // give 'b' a 4-measure clip (32 cells) with content at the tail
  song.tracks.push({
    id: 't1', clips: { a: [], b: new Array(32).fill(null), c: [] },
  });
  song.tracks[0].clips.b[31] = { pitch: 60, velocity: 100 };

  // menu intent for 2 bars → truncate to 16 cells
  const shrink = menuActions(song.segments[1]).find((a) => a.intent.measures === 2).intent;
  apply(song, shrink);
  assert.equal(song.segments[1].measures, 2);
  assert.equal(song.tracks[0].clips.b.length, 16, 'clip truncated to 2 measures');

  // menu intent for 8 bars → pad to 64 cells
  const grow = menuActions(song.segments[1]).find((a) => a.intent.measures === 8).intent;
  apply(song, grow);
  assert.equal(song.segments[1].measures, 8);
  assert.equal(song.tracks[0].clips.b.length, 64, 'clip padded to 8 measures');
  assert.equal(song.tracks[0].clips.b[63], null, 'padded cells are null');
}

// ---------- repeat / loop payloads round-trip through the model ----------

{
  const song = fixtureSong();
  apply(song, { type: 'setRepeat', id: 'b', n: 4 });
  assert.equal(song.segments[1].repeat, 4);
  apply(song, { type: 'toggleLoop', id: 'b' });
  assert.equal(song.segments[1].loop, true);
  apply(song, { type: 'setRepeat', id: 'b', n: 1 });
  assert.equal(song.segments[1].repeat, 1);
}

// ---------- insert / duplicate / delete / rename payloads ----------

{
  const song = fixtureSong();
  apply(song, { type: 'insert', afterId: 'b' });
  assert.equal(song.segments.length, 4);
  assert.equal(song.segments[2].name, 'Section 4', 'insert names by count');

  apply(song, { type: 'duplicate', id: 'b' });
  assert.equal(song.segments.length, 5);
  assert.equal(song.segments[2].name, 'Verse', 'copy inherits name, lands after source');

  apply(song, { type: 'rename', id: 'c', name: 'Hook' });
  assert.equal(song.segments.find((s) => s.id === 'c').name, 'Hook');

  apply(song, { type: 'remove', id: 'c' });
  assert.equal(song.segments.length, 4);
  assert.ok(!song.segments.some((s) => s.id === 'c'));
}

// ---------- play-from-section / section tempo menu items ----------

{
  const s = seg('x', 'Verse');
  const acts = menuActions(s);
  assert.deepEqual(
    acts.filter((a) => a.intent.type === 'play-section').map((a) => a.intent),
    [{ type: 'play-section', segId: 'x' }],
    'Play from this section emits play-section intent',
  );
  const st = acts.find((a) => a.intent.type === 'section-tempo');
  assert.ok(st, 'Section tempo… item present');
  assert.equal(st.intent.segId, 'x');
  assert.equal(st.intent.tempo, undefined, 'tempo is the needs-prompt sentinel');
}

// ---------- chip tempo badge ----------

{
  assert.equal(tempoBadge(seg('a', 'A')), null, 'no tempo → no badge');
  assert.equal(tempoBadge(seg('a', 'A', { tempo: 0 })), null, '0 → inherit, no badge');
  assert.equal(tempoBadge(seg('a', 'A', { tempo: 140 })), '140', 'override shows the number');
}

// ---------- section-tempo intent applies to the model ----------

{
  const song = fixtureSong();
  apply(song, { type: 'section-tempo', segId: 'b', tempo: 140 });
  assert.equal(song.segments[1].tempo, 140);
  apply(song, { type: 'section-tempo', segId: 'b', tempo: 0 });
  assert.equal(song.segments[1].tempo, 0, 'clear returns to 0 (inherits song tempo)');
}

console.log('rail.test.js: all assertions passed');
