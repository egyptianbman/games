// SoundBlocks — audio engine degradation contract: createEngine must NEVER
// throw, even with no WebAudio at all (Bun test env). It returns a silent
// engine whose methods are no-ops. Regression guard: main.js awaits
// createEngine at module top level — a throw there blanks the whole app.
import { strict as assert } from 'node:assert';
import { createEngine } from '../src/audio.js';

const engine = await createEngine({ onProgress: () => {} });
// Bun has no AudioContext → must degrade to silent, not throw.
assert.equal(engine.silent, true, 'createEngine must degrade silently without WebAudio');
await engine.ready; // resolves immediately when silent
engine.ensureContext();
engine.scheduleNote({ channel: 0, program: 0, pitch: 60, velocity: 100, startSec: 0, durationSec: 0.2 });
// live sustained-note API must also degrade to safe no-ops when silent
engine.noteOn({ channel: 0, program: 0, pitch: 60, velocity: 100 });
engine.noteOff({ channel: 0, pitch: 60 });
assert.equal(engine.outputLatency, 0, 'silent engine reports zero latency');
engine.setTrackVolume(0, 0.5);
engine.setMasterVolume(0.8);
engine.stopAll(); // silent engine: must no-op safely
engine.stopAll(); // twice — still safe
assert.equal(engine.now(), 0);
// Master FX contract — the UI codes against these names; silent engine:
// no-ops that never throw, out-of-range values clamped.
assert.equal(typeof engine.setReverbSend, 'function');
assert.equal(typeof engine.setCompressorEnabled, 'function');
engine.setReverbSend(0.5);
engine.setReverbSend(2); // out of range: clamped, no throw
engine.setReverbSend(-1);
engine.setReverbSend(undefined);
engine.setCompressorEnabled(false);
engine.setCompressorEnabled(true);
// Render contract: exists; silent engine rejects with a clear error.
assert.equal(typeof engine.renderSong, 'function');
await assert.rejects(() => engine.renderSong({ segments: [] }), /silent/i);
engine.dispose();
console.log('audio.test.js: OK (silent degradation, master FX + render contract)');