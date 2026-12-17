// SoundBlocks — app wiring: state machine, intent routing, transport glue,
// autosave. Contracts: docs/specs/2026-12-15-soundblocks-plan.md §src/main.js.
import {
  createSong, createHistory, addTrack, updateTrack, removeTrack, moveTrack,
  insertSegment, duplicateSegment, removeSegment, moveSegment,
  setSegmentRepeat, setSegmentLoop, renameSegment, setSegmentMeasures,
  setCell, runLengthAt, scalePitches, MAX_TRACKS, setSegSound, setSegHidden, removeTrackFromSegment, effSound, deserializeSong,
} from './model.js';
import {
  saveAutosave, loadAutosave, saveSlot, loadSlot, deleteSlot,
} from './storage.js';
import { DEMOS, surpriseSegment } from './presets.js';
import { createEngine } from './audio.js';
import { createTransport, channelFor } from './scheduler.js';
import { createGrid } from './grid.js';
import { createPopover } from './editor.js';
import { createPalette } from './palette.js';
import { createRail } from './rail.js';
import { createShell } from './shell.js';
import { importMidi, exportMidi, downloadMidi } from './midi.js';

const $ = (id) => document.getElementById(id);

// ---------- app shell (DOM built before audio boot) ----------
const shell = createShell({ root: document.body });
const grid = createGrid({ container: $('grid-container'), onIntent: handleGridIntent });
const rail = createRail({ container: $('rail-container'), onIntent: handleRailIntent });
const popover = createPopover({ container: $('popover-root') });
const palette = createPalette({ container: $('palette-root') });

// ---------- audio engine ----------
// createEngine is ASYNC: it constructs the suspended AudioContext + worklet
// and kicks off the font fetch. The await settles in milliseconds; the font
// decode itself stays on engine.ready (see ensureAudioReady).
let loadingVisible = false;
let engine;
try {
  engine = await createEngine({
    onProgress: (phase, frac) => {
      if (loadingVisible) shell.loading.setProgress(frac, phase);
    },
  });
} catch (e) {
  // createEngine degrades to a silent engine internally and should never
  // reject; this shim exists so audio can NEVER take down app boot.
  console.warn('[soundblocks] engine boot failed — running silent', e);
  engine = {
    silent: true, ready: Promise.resolve(), ensureContext() {}, now: () => 0,
    scheduleNote() {}, setTrackVolume() {}, setMasterVolume() {}, dispose() {},
  };
}
if (engine.silent) {
  shell.toast('Audio is not available in this browser — editing still works', 'warn');
}
let ready = false;
let engineFailed = false;

async function ensureAudioReady() {
  if (ready) return true;
  if (engineFailed) {
    shell.toast('Sound engine failed to load — reload the page', 'error');
    return false;
  }
  loadingVisible = true;
  shell.loading.show();
  try {
    await engine.ready;
    ready = true;
    return true;
  } catch {
    engineFailed = true;
    shell.toast('Could not load the sound font', 'error');
    return false;
  } finally {
    loadingVisible = false;
    shell.loading.hide();
  }
}

// iOS unlock: resume the audio context on the first pointer anywhere.
document.addEventListener('pointerdown', () => engine.ensureContext(), { capture: true });

// ---------- app state ----------
let history = createHistory(createSong());
let activeSegId = history.song.activeSegmentId;
let selection = null; // {trackId, index|null} | null — last tapped cell/row
let zoom = 1; // 0 small · 1 medium · 2 big

// Transport song source; demo previews swap it, the editor is the default.
const editorSong = () => history.song;
let songProvider = editorSong;
let previewSong = null;

const transport = createTransport({ getSong: () => songProvider(), engine });

// ---------- render ----------
function viewNow() {
  return {
    song: history.song,
    activeSegmentId: activeSegId,
    selection,
    playhead: transport.isPlaying ? transport.position() : null,
  };
}

// The boot render paints the title screen's default song — arming autosave
// before that render would clobber the user's stored autosave one second
// after every page load. Armed only once the first render is done.
let autosaveArmed = false;
let autosaveTimer = 0;
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => saveAutosave(history.song), 1000);
}

function renderAll() {
  const song = history.song;
  if (!song.segments.some((s) => s.id === activeSegId)) {
    activeSegId = song.segments.length ? song.segments[0].id : null;
  }
  grid.render(viewNow());
  rail.render({ song, activeSegmentId: activeSegId });
  shell.toolbar.setTempo(song.tempo);
  shell.toolbar.setKeyScale({ key: song.key, scale: song.scale });
  shell.toolbar.setUndoRedo({ canUndo: history.canUndo, canRedo: history.canRedo });
  grid.setZoom(zoom);
  if (autosaveArmed) scheduleAutosave();
}

function edit(fn) {
  history.edit(fn);
  renderAll();
}

// ---------- playhead loop (rAF; grid.render is incremental) ----------
let rafId = 0;
let lastIdx = -1;
function playheadTick() {
  if (!transport.isPlaying) {
    rafId = 0;
    shell.toolbar.setPlaying(false);
    endPreview();
    return;
  }
  const pos = transport.position();
  grid.render({ song: history.song, activeSegmentId: activeSegId, selection, playhead: pos });
  if (pos && pos.segmentId === activeSegId && pos.index !== lastIdx) {
    lastIdx = pos.index;
    grid.scrollToIndex(pos.index, { follow: true });
  }
  rafId = requestAnimationFrame(playheadTick);
}
function startPlayhead() {
  if (rafId) return;
  lastIdx = -1;
  rafId = requestAnimationFrame(playheadTick);
}
function stopPlayhead() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

// ---------- audition (immediate feedback; no model change) ----------
function audition(track, pitch, velocity, durSec) {
  if (!ready || !track) return;
  const song = songProvider();
  const idx = song.tracks.indexOf(track);
  if (idx === -1) return;
  const step = 60 / (song.tempo || 120) / 2;
  const seg = song.segments.find((x) => x.id === activeSegId);
  const eff = seg ? effSound(seg, track) : track.sound;
  const melodic = eff.kind !== 'drum';
  engine.scheduleNote({
    channel: channelFor(idx, { sound: eff }),
    program: melodic ? eff.program : undefined,
    bank: melodic ? eff.bank : undefined,
    pitch,
    velocity,
    startSec: engine.now(),
    durationSec: durSec ?? (melodic ? step * 0.9 : step),
  });
}

// Audition duration for a tapped cell: the FULL run length when the cell
// sits inside a run of consecutive same-pitch cells, else undefined
// (audition() falls back to its default single-step duration).
function runDurSec(trackId, segId, index) {
  const t = trackById(trackId);
  const run = runLengthAt(t?.clips[segId] || [], index);
  if (run <= 1) return undefined;
  const song = songProvider();
  return (60 / (song.tempo || 120) / 2) * run;
}

function trackById(id) {
  return history.song.tracks.find((t) => t.id === id) || null;
}

// ---------- grid intents ----------
let popTarget = null; // {trackId, segId, index} for the open popover

function handleGridIntent(it) {
  const track = trackById(it.trackId);
  switch (it.type) {
    case 'cell-tap': {
      if (!track) return;
      const clip = track.clips[it.segId] || [];
      if (clip[it.index]) return; // lit-cell taps arrive as cell-remove
      const p = it.pitch ?? track.pitchCursor;
      edit((s) => {
        setCell(s, it.trackId, it.segId, it.index, { pitch: p, velocity: 100 });
        const t = s.tracks.find((x) => x.id === it.trackId);
        if (t && it.pitch !== undefined) t.pitchCursor = p;
      });
      selection = { trackId: it.trackId, index: it.index };
      grid.render(viewNow());
      audition(track, p, 100, runDurSec(it.trackId, it.segId, it.index));
      break;
    }
    case 'cell-remove': {
      edit((s) => setCell(s, it.trackId, it.segId, it.index, null));
      if (selection && selection.trackId === it.trackId && selection.index === it.index) selection = null;
      break;
    }
    case 'cell-pitch': {
      if (!track) return;
      const velocity = track.clips[it.segId]?.[it.index]?.velocity ?? 100;
      edit((s) => {
        setCell(s, it.trackId, it.segId, it.index, { pitch: it.toPitch, velocity });
        const t = s.tracks.find((x) => x.id === it.trackId);
        if (t) t.pitchCursor = it.toPitch;
      });
      selection = { trackId: it.trackId, index: it.index };
      grid.render(viewNow());
      audition(track, it.toPitch, velocity, runDurSec(it.trackId, it.segId, it.index));
      break;
    }
    case 'cell-pitch-preview': {
      if (!track) return;
      audition(track, it.pitch, 100, 0.12); // short blip while dragging
      break;
    }
    case 'paint-pitch': {
      if (!track) return;
      // vertical drag during an add-stroke: re-pitch already-added cells,
      // preserving each cell's velocity and ramp
      edit((s) => {
        const t = s.tracks.find((x) => x.id === it.trackId);
        (it.indices || []).forEach((i) => {
          const c = t?.clips[it.segId]?.[i];
          if (c) setCell(s, it.trackId, it.segId, i, { pitch: it.toPitch, velocity: c.velocity, ramp: c.ramp, extend: c.extend });
        });
        if (t) t.pitchCursor = it.toPitch;
      });
      grid.render(viewNow());
      break;
    }
    case 'cell-open': {
      if (!track) return;
      popTarget = { trackId: it.trackId, segId: it.segId, index: it.index };
      selection = { trackId: it.trackId, index: it.index };
      const cell = track.clips[it.segId]?.[it.index];
      const seg = history.song.segments.find((x) => x.id === activeSegId);
      const eff = seg ? effSound(seg, track) : track.sound;
      const drum = eff.kind === 'drum';
      popover.open({
        x: it.x ?? window.innerWidth / 2,
        y: it.y ?? window.innerHeight / 2,
        kind: drum ? 'drum' : 'melodic',
        pitches: drum ? [] : scalePitches(history.song),
        pitch: cell ? cell.pitch : track.pitchCursor,
        velocity: cell ? cell.velocity : 100,
        ramp: cell?.ramp ?? 0,
        extend: cell?.extend ?? 0,
      });
      grid.render(viewNow());
      break;
    }
    case 'track-unhide': {
      edit((s) => setSegHidden(s, it.segId, it.trackId, false));
      grid.render(viewNow());
      break;
    }
    case 'play-from':
      playFrom(it.segId, it.step);
      break;
    case 'track-header': {
      if (!track) return;
      selection = { trackId: it.trackId, index: null };
      const tIdx = history.song.tracks.findIndex((t) => t.id === it.trackId);
      palette.open({
        mode: 'sound',
        current: (() => {
          const sg = history.song.segments.find((x) => x.id === activeSegId);
          const eff = sg ? effSound(sg, track) : track.sound;
          return eff.kind === 'drum'
            ? { kind: 'drum', gmKey: eff.gmKey }
            : { kind: 'melodic', program: eff.program, bank: eff.bank };
        })(),
        onPick: ({ sound, name, allSections }) => {
          const seg = history.song.segments.find((x) => x.id === activeSegId);
          const old = seg ? effSound(seg, track) : track.sound;
          edit((s) => {
            if (allSections) {
              updateTrack(s, it.trackId, name ? { sound, name } : { sound });
              s.segments.forEach((sg) => {
                setSegSound(s, sg.id, it.trackId, null);
                setSegHidden(s, sg.id, it.trackId, false); // "all sections" means visible everywhere
              });
            } else {
              setSegSound(s, activeSegId, it.trackId, sound);
              setSegHidden(s, activeSegId, it.trackId, false); // giving a section a sound re-shows it
            }
            // A drum track IS its piece: cells carry gmKey as pitch, so
            // switching pieces without remapping leaves every note silent-
            // identical. Remap the cells the change touches.
            if (sound.kind === 'drum' && old.kind === 'drum' && sound.gmKey !== old.gmKey) {
              (allSections ? s.segments : s.segments.filter((x) => x.id === activeSegId))
                .forEach((sg) => {
                  const clip = s.tracks.find((x) => x.id === it.trackId)?.clips[sg.id] || [];
                  clip.forEach((c, i) => {
                    if (c) setCell(s, it.trackId, sg.id, i, { pitch: sound.gmKey, velocity: c.velocity });
                  });
                });
            }
          });
          // immediate audible confirmation of the new instrument
          const t = trackById(it.trackId);
          const seg2 = history.song.segments.find((x) => x.id === activeSegId);
          const eff = seg2 ? effSound(seg2, t) : t.sound;
          if (t) audition(t, eff.kind === 'drum' ? eff.gmKey : t.pitchCursor, 100);
        },
        // editing an EXISTING track: reorder + delete (absent in add-track flow)
        canUp: tIdx > 0,
        canDown: tIdx < history.song.tracks.length - 1,
        onMove: (dir) => {
          const s = history.song;
          const i = s.tracks.findIndex((t) => t.id === it.trackId);
          const j = i + dir;
          // re-read the index each click: the disabled flags above go stale after a move
          if (i === -1 || j < 0 || j >= s.tracks.length) return;
          edit((x) => moveTrack(x, it.trackId, j));
        },
        onDelete: () => {
          if (selection && selection.trackId === it.trackId) selection = null;
          if (popTarget && popTarget.trackId === it.trackId) { popTarget = null; popover.close(); }
          edit((s) => removeTrack(s, it.trackId));
        },
        onClearSection: () => {
          if (selection && selection.trackId === it.trackId) selection = null;
          if (popTarget && popTarget.trackId === it.trackId) { popTarget = null; popover.close(); }
          edit((s) => removeTrackFromSegment(s, activeSegId, it.trackId));
        },
      });
      grid.render(viewNow());
      break;
    }
    case 'track-mute':
      edit((s) => {
        const t = s.tracks.find((x) => x.id === it.trackId);
        if (t) t.mute = !t.mute;
      });
      break;
    case 'track-solo':
      edit((s) => {
        const t = s.tracks.find((x) => x.id === it.trackId);
        if (t) t.solo = !t.solo;
      });
      break;
    default:
      break;
  }
}

// ---------- popover apply/trash ----------
popover.onApply(({ pitch, velocity, ramp, extend, close }) => {
  if (!popTarget) return;
  const { trackId, segId, index } = popTarget;
  const track = trackById(trackId);
  const p = pitch ?? (track ? track.pitchCursor : 60);
  const v = velocity ?? 100;
  edit((s) => {
    setCell(s, trackId, segId, index, { pitch: p, velocity: v, ramp, extend });
    const t = s.tracks.find((x) => x.id === trackId);
    if (t && t.sound.kind !== 'drum') t.pitchCursor = p;
  });
  selection = { trackId, index };
  audition(track, p, v);
  if (close !== false) popover.close();
});

popover.onTrash(() => {
  if (!popTarget) return;
  const { trackId, segId, index } = popTarget;
  edit((s) => setCell(s, trackId, segId, index, null));
  if (selection && selection.trackId === trackId && selection.index === index) selection = null;
  popover.close();
});

// ---------- rail intents ----------
function handleRailIntent(it) {
  switch (it.type) {
    case 'jump':
      activeSegId = it.segId;
      selection = null;
      renderAll();
      break;
    case 'reorder':
      edit((s) => moveSegment(s, it.fromId, it.toIndex));
      break;
    case 'duplicate':
      edit((s) => {
        const seg = duplicateSegment(s, it.id);
        if (seg) activeSegId = seg.id;
      });
      break;
    case 'setRepeat':
      edit((s) => setSegmentRepeat(s, it.id, it.n));
      break;
    case 'toggleLoop':
      edit((s) => {
        const seg = s.segments.find((x) => x.id === it.id);
        setSegmentLoop(s, it.id, !(seg && seg.loop));
      });
      break;
    case 'insert':
      edit((s) => {
        const seg = insertSegment(s, it.afterId ?? null);
        activeSegId = seg.id;
      });
      break;
    case 'remove':
      edit((s) => removeSegment(s, it.id));
      break;
    case 'rename':
      edit((s) => renameSegment(s, it.id, it.name));
      break;
    case 'setMeasures':
      edit((s) => setSegmentMeasures(s, it.id, it.measures));
      break;
    case 'play-section':
      playFrom(it.segId, 0);
      break;
    case 'section-tempo':
      edit((s) => {
        const seg = s.segments.find((x) => x.id === it.segId);
        if (seg) seg.tempo = it.tempo > 0 ? it.tempo : 0; // 0 = inherit song tempo
      });
      break;
    default:
      break;
  }
}

// ---------- transport ----------
async function togglePlay() {
  if (transport.isPlaying) {
    transport.stop();
    stopPlayhead();
    shell.toolbar.setPlaying(false);
    return;
  }
  if (!(await ensureAudioReady())) return;
  engine.ensureContext();
  transport.play();
  shell.toolbar.setPlaying(true);
  startPlayhead();
}

// Play from a given section/step (grid measure header, rail menu). Mirrors
// togglePlay: boot audio first, restart the transport, drive playhead + toolbar.
async function playFrom(segId, step) {
  if (!(await ensureAudioReady())) return;
  if (transport.isPlaying) {
    transport.stop();
    stopPlayhead();
  }
  engine.ensureContext();
  transport.play({ segId, step: step || 0 });
  shell.toolbar.setPlaying(true);
  startPlayhead();
}

function endPreview() {
  if (songProvider !== editorSong) {
    songProvider = editorSong;
    previewSong = null;
  }
}

// Which demo is previewing (null = none). Panel stays open during preview;
// the shell asks via the getter passed to demosPanel.open below.
let previewDemoId = null;

function isPreviewing(demoId) {
  return transport.isPlaying && songProvider !== editorSong && previewDemoId === demoId;
}

async function playDemo(demoId) {
  if (isPreviewing(demoId)) {
    // pressing Play on the already-playing demo stops it
    transport.stop();
    stopPlayhead();
    shell.toolbar.setPlaying(false);
    endPreview();
    previewDemoId = null;
    return;
  }
  const demo = DEMOS.find((d) => d.id === demoId);
  if (!demo) return;
  if (transport.isPlaying) {
    transport.stop(); // demo B while demo A previews: stop A first
    stopPlayhead();
  }
  previewSong = demo.build();
  previewDemoId = demoId;
  songProvider = () => previewSong;
  return togglePlay(); // panel stays open; shell refreshes the toggle labels
}

function remixDemo(demoId) {
  const demo = DEMOS.find((d) => d.id === demoId);
  if (!demo) return;
  shell.demosPanel.close();
  loadSong(demo.build()); // loadSong stops the transport and ends the preview
}

function loadSong(song) {
  if (transport.isPlaying) {
    transport.stop();
    stopPlayhead();
    shell.toolbar.setPlaying(false);
  }
  endPreview(); // a title-screen demo must not leak into the editor song
  history = createHistory(song);
  activeSegId = song.activeSegmentId;
  selection = null;
  popTarget = null;
  shell.hideTitle();
  renderAll();
}

// ---------- toolbar ----------
const tb = shell.toolbar;
tb.onTogglePlay(() => togglePlay());
tb.onTempo((n) => edit((s) => { s.tempo = n; }));
tb.onKeyScale(() => {
  palette.open({
    mode: 'key',
    current: { key: history.song.key, scale: history.song.scale },
    onPick: ({ key, scale }) => edit((s) => { s.key = key; s.scale = scale; }),
  });
});
tb.onSurprise(() => {
  if (!activeSegId) return;
  let used;
  edit((s) => { used = surpriseSegment(s, activeSegId, undefined, (Date.now() >>> 0) || 1); });
  shell.toast(`Surprise segment — ${used || 'random'}`, 'info');
});
tb.onUndo(() => {
  if (history.undo()) {
    selection = null;
    popTarget = null;
    renderAll();
  }
});
tb.onRedo(() => {
  if (history.redo()) {
    selection = null;
    popTarget = null;
    renderAll();
  }
});
tb.onAddTrack(() => {
  if (history.song.tracks.length >= MAX_TRACKS) {
    shell.toast(`Track limit reached (${MAX_TRACKS})`, 'warn');
    return;
  }
  palette.open({
    mode: 'track',
    onPick: ({ sound, name }) => {
      try {
        edit((s) => {
          const t = addTrack(s, sound);
          if (name) updateTrack(s, t.id, { name });
        });
      } catch {
        shell.toast(`Track limit reached (${MAX_TRACKS})`, 'warn');
      }
    },
  });
});
tb.onExport(() => {
  const { bytes, warnings } = exportMidi(history.song);
  warnings.forEach((w) => shell.toast(w, 'warn'));
  const base = history.song.title.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'soundblocks';
  downloadMidi(bytes, `${base}.mid`);
  shell.toast('MIDI exported', 'info');
});
tb.onImport(() => pickMidi());
tb.onZoom((delta) => {
  zoom = Math.max(0, Math.min(2, zoom + delta));
  grid.setZoom(zoom);
  tb.setZoom(zoom);
});
tb.onHome(() => {
  if (transport.isPlaying) {
    transport.stop();
    stopPlayhead();
    shell.toolbar.setPlaying(false);
    endPreview();
  }
  palette.close();
  popover.close();
  shell.showTitle();
});
tb.setZoom(zoom);

// ---------- MIDI import ----------
function pickMidi() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.mid,.midi,audio/midi,audio/x-midi';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const { song: imported, report } = await importMidi(buf);
      (report.warnings || []).forEach((w) => shell.toast(w, 'warn'));
      if (report.truncated) shell.toast(`Too many rows — kept the first ${MAX_TRACKS}`, 'warn');
      // Replace through history so Ctrl+Z restores the previous song.
      if (transport.isPlaying) {
        transport.stop();
        stopPlayhead();
        shell.toolbar.setPlaying(false);
      }
      edit((s) => Object.assign(s, imported));
      activeSegId = history.song.activeSegmentId;
      selection = null;
      popTarget = null;
      shell.hideTitle();
      renderAll();
      shell.toast('MIDI imported — press Ctrl+Z to undo', 'info');
    } catch (e) {
      shell.toast(e.message || 'Could not read that MIDI file', 'error');
    }
  });
  input.click();
}

// ---------- title screen ----------
shell.titleButtons.onNew(() => loadSong(createSong()));
shell.titleButtons.onContinue(() => {
  const song = deserializeSong(loadAutosave());
  if (!song) {
    shell.toast('Nothing saved yet — press New to start', 'info');
    return;
  }
  loadSong(song);
});
shell.titleButtons.onDemos(() => shell.demosPanel.open(
  DEMOS, playDemo, remixDemo,
  () => (transport.isPlaying && songProvider !== editorSong ? previewDemoId : null),
));
shell.titleButtons.onImport(() => pickMidi());
shell.titleButtons.onSlot((action, n) => {
  if (action === 'save') {
    saveSlot(n, history.song);
    shell.toast(`Saved to slot ${n}`, 'info');
  } else if (action === 'load') {
    const song = deserializeSong(loadSlot(n));
    if (!song) {
      shell.toast(`Slot ${n} is empty`, 'warn');
      return;
    }
    loadSong(song);
    shell.toast(`Loaded slot ${n}`, 'info');
  } else if (action === 'delete') {
    deleteSlot(n);
    shell.toast(`Deleted slot ${n}`, 'info');
  }
});

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  if (typing) return;

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
    return;
  }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key === 'z' || e.key === 'Z')) {
    e.preventDefault();
    if (e.shiftKey) {
      if (history.redo()) { selection = null; renderAll(); }
    } else if (history.undo()) {
      selection = null; renderAll();
    }
    return;
  }
  if (mod && (e.key === 'y' || e.key === 'Y')) {
    e.preventDefault();
    if (history.redo()) { selection = null; renderAll(); }
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selection && selection.index != null) {
      e.preventDefault();
      edit((s) => setCell(s, selection.trackId, activeSegId, selection.index, null));
    }
    return;
  }
  if (e.key.startsWith('Arrow') && selection) {
    e.preventDefault();
    moveCursor(e.key);
  }
});

/** Next/prev row index that is not hidden in the active segment. */
function stepRow(song, seg, row, dir) {
  const hidden = (i) => seg.hiddenTracks?.includes(song.tracks[i]?.id);
  let i = row + dir;
  while (i >= 0 && i < song.tracks.length && hidden(i)) i += dir;
  if (i < 0 || i >= song.tracks.length) return dir < 0 ? 0 : song.tracks.length - 1;
  return i;
}
function moveCursor(key) {
  const song = history.song;
  const seg = song.segments.find((s) => s.id === activeSegId);
  if (!seg) return;
  const steps = seg.measures * 8;
  let { trackId, index } = selection;
  let row = song.tracks.findIndex((t) => t.id === trackId);
  if (row === -1) {
    row = 0;
    trackId = song.tracks[0]?.id;
    index = 0;
  }
  if (!trackId) return;
  if (index == null) index = 0;
  if (key === 'ArrowLeft') index = Math.max(0, index - 1);
  else if (key === 'ArrowRight') index = Math.min(steps - 1, index + 1);
  else if (key === 'ArrowUp') row = stepRow(song, seg, row, -1);
  else if (key === 'ArrowDown') row = stepRow(song, seg, row, +1);
  const track = song.tracks[row];
  selection = { trackId: track.id, index };
  grid.render(viewNow());
  grid.scrollToIndex(index, { follow: false });
}

// ---------- boot ----------
shell.showTitle();
renderAll();
autosaveArmed = true;

// ---------- debug handle (house convention; headless verification) ----------
window.__sb = {
  get song() { return history.song; },
  get selection() { return selection; },
  get activeSegId() { return activeSegId; },
  get zoom() { return zoom; },
  get isPlaying() { return transport.isPlaying; },
  get ready() { return ready; },
  transport, engine, grid, rail, shell, popover, palette,
  renderAll, edit, loadSong, togglePlay,
  addTrack, updateTrack, setCell,
  exportMidi, importMidi, DEMOS,
};