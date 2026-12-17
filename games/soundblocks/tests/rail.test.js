// SoundBlocks — rail.test.js: pure logic only (no DOM). Run with Bun:
//   await import('/home/beshoy/junk/games/games/soundblocks/tests/rail.test.js')

import { strict as assert } from 'node:assert';
import { computeDropIndex, modelIndexFor, menuActions, tempoBadge } from '../src/rail.js';
import {
  moveSegment, setSegmentMeasures, duplicateSegment, insertSegment, removeSegment,
  renameSegment,
} from '../src/model.js';

// ---------- inline fixture (Grid's fixtures.js is NOT imported) ----------

const seg = (id, name, extra = {}) => ({
  id, name, color: '#4dc9ff', measures: 4, tempo: 120, repeat: 1, loop: false,
  tracks: [], ...extra,
});

const fixtureSong = () => ({
  version: 2,
  title: 'Test',
  key: 0,
  scale: 'major',
  segments: [seg('a', 'Intro'), seg('b', 'Verse'), seg('c', 'Chorus')],
  activeSegmentId: 'a',
});

// apply a rail intent to a song exactly like main.js would
function apply(song, intent) {
  switch (intent.type) {
    case 'reorder': return moveSegment(song, intent.fromId, intent.toIndex);
    case 'duplicate': return duplicateSegment(song, intent.id);
    case 'insert': return insertSegment(song, intent.afterId);
    case 'remove': return removeSegment(song, intent.id);
    case 'rename': return renameSegment(song, intent.id, intent.name);
    case 'jump': return; // no model change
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

  // round 7: measures/repeat/loop live in the toolbar modals, not this menu
  for (const t of ['setMeasures', 'setRepeat', 'toggleLoop']) {
    assert.equal(byType(t).length, 0, `${t} gone from section menu`);
  }
  assert.deepEqual(byType('duplicate'), [{ type: 'duplicate', id: 'x' }]);
  assert.deepEqual(byType('remove'), [{ type: 'remove', id: 'x' }]);

  // rename carries name=null (DOM layer prompts)
  const renames = byType('rename');
  assert.equal(renames.length, 1);
  assert.equal(renames[0].name, null);

}

// ---------- setMeasures pad/truncate reaches the model correctly ----------

{
  const song = fixtureSong();
  // give segment 'b' a 4-measure clip (32 cells) with content at the tail
  song.segments[1].tracks.push({
    id: 't1', name: 'T', color: '#fff', mute: false, solo: false,
    sound: { kind: 'gm', program: 0 }, clip: new Array(32).fill(null),
  });
  song.segments[1].tracks[0].clip[31] = { pitch: 60, velocity: 100 };

  // pad/truncate via the model — the path the toolbar Measures modal uses
  setSegmentMeasures(song, song.segments[1].id, 2);
  assert.equal(song.segments[1].measures, 2);
  assert.equal(song.segments[1].tracks[0].clip.length, 16, 'clip truncated to 2 measures');

  setSegmentMeasures(song, song.segments[1].id, 8);
  assert.equal(song.segments[1].measures, 8);
  assert.equal(song.segments[1].tracks[0].clip.length, 64, 'clip padded to 8 measures');
  assert.equal(song.segments[1].tracks[0].clip[63], null, 'padded cells are null');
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

// ---------- round-7 menu trims: no play-section, no section-tempo ----------

{
  const acts = menuActions(seg('x', 'Verse'));
  assert.ok(!acts.some((a) => a.intent.type === 'play-section'),
    'play-from-section item removed (toolbar caret owns play scope)');
  assert.ok(!acts.some((a) => a.intent.type === 'section-tempo'),
    'section-tempo item removed (toolbar tempo owns it)');
}

// ---------- chip tempo badge ----------

{
  assert.equal(tempoBadge(seg('a', 'A', { tempo: 0 })), null, '0 → no badge');
  assert.equal(tempoBadge(seg('a', 'A', { tempo: 140 })), '140', 'override shows the number');
  assert.equal(tempoBadge(seg('a', 'A')), '120', 'v2: every segment carries its tempo');
}

console.log('rail.test.js: all assertions passed');
