// SoundBlocks — app wiring: state machine, intent routing, transport glue,
// autosave. Contracts: docs/specs/2026-12-15-soundblocks-plan.md §src/main.js.
import {
  createSong, createHistory, addTrack, updateTrack, removeTrack, moveTrack,
  insertSegment, duplicateSegment, removeSegment, moveSegment,
  setSegmentRepeat, setSegmentLoop, renameSegment, setSegmentMeasures,
  setCell, clearClip, runLengthAt, rampLevelAt, stepSeconds, scalePitches, MAX_TRACKS,
  STEPS_PER_MEASURE, deserializeSong,
} from './model.js';
import {
  saveAutosave, loadAutosave, saveSlot, loadSlot, deleteSlot,
} from './storage.js';
import { DEMOS, surpriseSegment } from './presets.js';
import { createEngine } from './audio.js';
import { createTransport, channelFor } from './scheduler.js';
import { createGrid, rowPitchOrigin } from './grid.js';
import { createPopover } from './editor.js';
import { createPalette } from './palette.js';
import { createRail } from './rail.js';
import { createShell } from './shell.js';
import { importMidi, exportMidi, downloadMidi } from './midi.js';
import { PC_KEYS, noteCells } from './recorder.js';

const $ = (id) => document.getElementById(id);

// ---------- app shell (DOM built before audio boot) ----------
const shell = createShell({ root: document.body });
const grid = createGrid({ container: $('grid-container'), onIntent: handleGridIntent });
const rail = createRail({ container: $('rail-container'), onIntent: handleRailIntent });
const popover = createPopover({ container: $('popover-root') });
const palette = createPalette({ container: $('palette-root') });

// ---------- plain-language UI layer ----------
// ponytail: toolbar buttons are located by the titles shell.js gives them at
// build time; a renamed title in shell.js silently drops the tweak here.
const toolbarEl = document.getElementById('toolbar');
const undoBtn = toolbarEl.querySelector('[title="Undo"]');
const redoBtn = toolbarEl.querySelector('[title="Redo"]');
const zoomOutBtn = toolbarEl.querySelector('[title="Zoom out"]');
const zoomInBtn = toolbarEl.querySelector('[title="Zoom in"]');

// Zoom: [−] readout [+]. shell.js stamps '- 100%' onto both buttons via
// tb.setZoom; main.js never calls it — updateZoomUI keeps the labels plain
// and shows the current zoom once, between the buttons.
const zoomReadout = document.createElement('span');
zoomReadout.className = 'sb-btn';
zoomReadout.title = 'how big the grid looks';
zoomInBtn.before(zoomReadout);
function updateZoomUI() {
  zoomOutBtn.textContent = '−';
  zoomInBtn.textContent = '+';
  zoomReadout.textContent = `${Math.round(Math.max(0.5, Math.min(2, zoom)) * 100)}%`;
}

// Icons + plain-language titles for the toolbar controls.
function relabel(title, icon, newTitle) {
  const b = toolbarEl.querySelector(`[title="${title}"]`);
  if (!b) return;
  if (icon != null) b.textContent = icon;
  if (newTitle) b.title = newTitle;
}
relabel('Export MIDI', '💾', 'save this song as a file');
relabel('Import MIDI', '📥', 'load a .mid file into a new song');
relabel('Share — copy a link that contains this song', '📤', 'copy a link that opens this exact song');
relabel('Render song to WAV file', null, 'download the whole song as a WAV file');
relabel('Swing — delay the offbeat eighths of this section', null, 'bounces the off-beats so it feels less robotic');
relabel('Humanize — jitter note velocities for some life', null, 'slight random timing so it sounds played, not programmed');
relabel('Measures per section', null, 'how many bars in this section');

// Help modal: "?" left of the zoom controls; same close pattern as the
// shell's own modals (Done, Escape, click outside).
const helpBtn = document.createElement('button');
helpBtn.type = 'button';
helpBtn.className = 'sb-btn';
helpBtn.textContent = '?';
helpBtn.title = 'how SoundBlocks works';
zoomOutBtn.before(helpBtn);
helpBtn.addEventListener('click', () => {
  const overlay = document.createElement('div');
  overlay.className = 'sb-pal';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  const card = document.createElement('div');
  card.className = 'sb-pal-card';
  const h = document.createElement('h2');
  h.textContent = 'How SoundBlocks works';
  card.append(h);
  for (const line of [
    'pick a track by clicking its circle',
    'press ● and play to record over the loop',
    'click empty cells to add notes, click notes to remove',
    'drag across a row to record that range',
    'use FX/Swing/Humanize to change the feel',
    'use Share to send someone a link',
  ]) {
    const p = document.createElement('p');
    p.textContent = line;
    card.append(p);
  }
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'sb-btn primary';
  done.textContent = 'Done';
  done.addEventListener('click', close);
  card.append(done);
  overlay.append(card);
  document.body.append(overlay);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  }
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
});

const tname = (t) => t?.name || 'track';
const segName = (id) => history.song.segments.find((x) => x.id === id)?.name || 'section';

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
    scheduleNote() {}, noteOn() {}, noteOff() {}, setTrackVolume() {}, setMasterVolume() {}, dispose() {},
    setReverbSend() {}, setCompressorEnabled() {},
    renderSong: () => Promise.reject(new Error('audio engine is silent')),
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
// Play scope (round 7): 'section' plays the ACTIVE segment (default),
// 'song' walks every segment. The toolbar caret switches it.
let playScope = 'section';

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
    recMode: rec.mode !== 'idle',
    recTargets: rec.trackIds,
    recPicking: rec.mode === 'pick',
    recRange: rec.mode !== 'idle' ? { from: rec.startStep, to: rec.rangeEnd } : null,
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
  const seg = song.segments.find((s) => s.id === activeSegId);
  grid.render(viewNow());
  rail.render({ song, activeSegmentId: activeSegId });
  // toolbar tempo/repeat/measures all mirror the ACTIVE segment (v2 has no
  // song-level tempo)
  shell.toolbar.setTempo(seg ? seg.tempo : 120);
  if (seg) shell.toolbar.setSegment({ repeat: seg.repeat, loop: seg.loop, measures: seg.measures, swing: seg.swing });
  shell.toolbar.setKeyScale({ key: song.key, scale: song.scale });
  shell.toolbar.setUndoRedo({ canUndo: history.canUndo, canRedo: history.canRedo });
  undoBtn.title = history.canUndo ? `Undo: ${pastLabels[pastLabels.length - 1] || 'edit'}` : 'Undo: nothing';
  redoBtn.title = history.canRedo ? `Redo: ${futureLabels[futureLabels.length - 1] || 'edit'}` : 'Redo: nothing';
  grid.setZoom(zoom);
  if (autosaveArmed) scheduleAutosave();
}

// History entries are label-less in the model; keep a parallel label stack
// here (all edit/undo/redo traffic routes through main.js) so the undo/redo
// buttons can say what they will do. Stacks reset when a new song loads.
let pastLabels = [];
let futureLabels = [];

function edit(label, fn) {
  history.edit(fn);
  pastLabels.push(label);
  if (pastLabels.length > 20) pastLabels.shift(); // mirrors createHistory's cap
  futureLabels.length = 0;
  renderAll();
}

function undoStep() {
  if (!history.undo()) return;
  futureLabels.push(pastLabels.pop() || 'edit');
  selection = null;
  popTarget = null;
  renderAll();
}

function redoStep() {
  if (!history.redo()) return;
  pastLabels.push(futureLabels.pop() || 'edit');
  selection = null;
  popTarget = null;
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
  // Focus follows the sounding section, so whole-song play walks the view too.
  if (pos && pos.segmentId !== activeSegId) {
    activeSegId = pos.segmentId;
    lastIdx = -1;
    renderAll();
  }
  grid.render({ song: history.song, activeSegmentId: activeSegId, selection, playhead: pos });
  if (pos && pos.index !== lastIdx) {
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
  const seg = song.segments.find((x) => x.id === activeSegId);
  if (!seg) return;
  const idx = seg.tracks.indexOf(track);
  if (idx === -1) return;
  const step = stepSeconds(seg);
  const sound = track.sound;
  const melodic = sound.kind !== 'drum';
  engine.scheduleNote({
    channel: channelFor(idx, { sound }),
    program: melodic ? sound.program : undefined,
    bank: melodic ? sound.bank : undefined,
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
  const t = trackById(trackId, segId);
  const run = runLengthAt(t?.clip || [], index);
  if (run <= 1) return undefined;
  const song = songProvider();
  const seg = song.segments.find((x) => x.id === segId);
  return stepSeconds(seg) * run;
}

function trackById(id, segId = activeSegId) {
  const song = songProvider();
  const seg = song.segments.find((s) => s.id === segId);
  return seg?.tracks.find((t) => t.id === id) || null;
}

// ---------- grid intents ----------
let popTarget = null; // {trackId, segId, index} for the open popover

function handleGridIntent(it) {
  const track = trackById(it.trackId);
  switch (it.type) {
    case 'cell-tap': {
      if (!track) return;
      const clip = track.clip || [];
      if (clip[it.index]) return; // lit-cell taps arrive as cell-remove
      // ramp window cells are consumed — no notes may be painted onto them
      if (rampLevelAt(clip, it.index) != null) return;
      const p = it.pitch ?? nearestRowPitch(track);
      edit(`${tname(track)}: note`, (s) => setCell(s, it.segId, it.trackId, it.index, { pitch: p, velocity: 100 }));
      selection = { trackId: it.trackId, index: it.index };
      grid.render(viewNow());
      audition(track, p, 100, runDurSec(it.trackId, it.segId, it.index));
      break;
    }
    case 'cell-remove': {
      // erase is allowed everywhere — consumed ramp cells included
      edit(`${tname(trackById(it.trackId))}: note removed`, (s) => setCell(s, it.segId, it.trackId, it.index, null));
      if (selection && selection.trackId === it.trackId && selection.index === it.index) selection = null;
      break;
    }
    case 'cell-pitch': {
      if (!track) return;
      const clip = track.clip || [];
      // re-pitch is blocked on ramp-consumed cells
      if (rampLevelAt(clip, it.index) != null) break;
      const velocity = clip[it.index]?.velocity ?? 100;
      edit(`${tname(track)}: note`, (s) => setCell(s, it.segId, it.trackId, it.index, { pitch: it.toPitch, velocity }));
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
    case 'cell-open': {
      if (!track) return;
      popTarget = { trackId: it.trackId, segId: it.segId, index: it.index };
      selection = { trackId: it.trackId, index: it.index };
      const cell = track.clip?.[it.index];
      const drum = track.sound.kind === 'drum';
      popover.open({
        x: it.x ?? window.innerWidth / 2,
        y: it.y ?? window.innerHeight / 2,
        kind: drum ? 'drum' : 'melodic',
        pitches: drum ? [] : scalePitches(history.song),
        pitch: cell ? cell.pitch : nearestRowPitch(track, it.index),
        velocity: cell ? cell.velocity : 100,
        ramp: cell?.ramp ?? 0,
        extend: cell?.extend ?? 0,
      });
      grid.render(viewNow());
      break;
    }
    case 'play-from':
      if (rec.mode === 'pick') {
        // record armed: clicking a measure anchors where the take starts
        if (it.segId !== activeSegId) {
          shell.toast('Recording targets the active section — switch to it first', 'warn');
        } else {
          rec.startStep = it.step;
          // click = "there to the end" — widen any drag-narrowed range back out
          const seg = history.song.segments.find((s) => s.id === activeSegId);
          rec.rangeEnd = (seg?.measures || 1) * STEPS_PER_MEASURE - 1;
          shell.toast(`Recording starts at measure ${Math.floor(it.step / STEPS_PER_MEASURE) + 1}`, 'info');
        }
        break;
      }
      // mid-take re-anchor: the next note lands on the clicked measure
      if (rec.mode === 'rec') rec.originMs = performance.now() - it.step * rec.stepSec * 1000;
      playFrom(it.segId, it.step);
      break;
    case 'rec-range':
      // measure-header drag: the take only writes inside [fromStep, toStep]
      if (rec.mode !== 'pick') break; // mid-take clicks keep re-anchoring
      if (it.segId !== activeSegId) {
        shell.toast('Recording targets the active section — switch to it first', 'warn');
        break;
      }
      rec.startStep = it.fromStep;
      rec.rangeEnd = it.toStep;
      shell.toast(`Recording measures ${Math.floor(it.fromStep / STEPS_PER_MEASURE) + 1}–${Math.floor(it.toStep / STEPS_PER_MEASURE) + 1}`, 'info');
      renderAll();
      break;
    case 'track-header': {
      if (!track) return;
      selection = { trackId: it.trackId, index: null };
      const seg = history.song.segments.find((x) => x.id === activeSegId);
      const tIdx = seg ? seg.tracks.findIndex((t) => t.id === it.trackId) : -1;
      palette.open({
        mode: 'sound',
        current: track.sound.kind === 'drum'
          ? { kind: 'drum', gmKey: track.sound.gmKey }
          : { kind: 'melodic', program: track.sound.program, bank: track.sound.bank },
        onPick: ({ sound, name }) => {
          const old = track.sound;
          edit(`${tname(track)}: instrument`, (s) => {
            const sg = s.segments.find((x) => x.id === activeSegId);
            updateTrack(s, activeSegId, it.trackId, name ? { sound, name } : { sound });
            // A drum track IS its piece: cells carry gmKey as pitch, so
            // switching pieces without remapping leaves every note silent-
            // identical. Remap this section's cells.
            if (sound.kind === 'drum' && old.kind === 'drum' && sound.gmKey !== old.gmKey) {
              const trk = sg?.tracks.find((x) => x.id === it.trackId);
              (trk?.clip || []).forEach((c, i) => {
                if (c) setCell(s, activeSegId, it.trackId, i, { pitch: sound.gmKey, velocity: c.velocity });
              });
            }
          });
          // immediate audible confirmation of the new instrument
          const t = trackById(it.trackId);
          if (t) audition(t, t.sound.kind === 'drum' ? t.sound.gmKey : nearestRowPitch(t), 100);
        },
        // editing an EXISTING track: reorder + delete (absent in add-track flow)
        canUp: tIdx > 0,
        canDown: tIdx >= 0 && tIdx < (seg?.tracks.length ?? 0) - 1,
        onMove: (dir) => edit(`Move ${tname(track)}`, (s) => moveTrack(s, activeSegId, it.trackId, dir)),
        onDelete: () => {
          if (selection && selection.trackId === it.trackId) selection = null;
          if (popTarget && popTarget.trackId === it.trackId) { popTarget = null; popover.close(); }
          edit(`Remove track ${tname(track)}`, (s) => removeTrack(s, activeSegId, it.trackId));
        },
      });
      grid.render(viewNow());
      break;
    }
    case 'track-mute':
      if (track) edit(`${tname(track)}: mute`, (s) => updateTrack(s, activeSegId, it.trackId, { mute: !track.mute }));
      break;
    case 'track-solo':
      if (track) edit(`${tname(track)}: solo`, (s) => updateTrack(s, activeSegId, it.trackId, { solo: !track.solo }));
      break;
    case 'rec-target': {
      if (rec.mode !== 'pick' && rec.mode !== 'rec') break;
      const i = rec.trackIds.indexOf(it.trackId);
      if (i >= 0) rec.trackIds.splice(i, 1);
      else rec.trackIds.push(it.trackId);
      renderAll(); // targets may change mid-take; the take starts on the first note
      break;
    }
    default:
      break;
  }
}


// Stroke/tap pitch origin for a track: the nearest lit cell's pitch in the
// row (the v2 replacement for the deleted model pitchCursor), scale-snapped.
function nearestRowPitch(track, index) {
  const clip = track?.clip || [];
  const p = rowPitchOrigin(clip, index ?? 0, 60);
  const sp2 = scalePitches(history.song);
  if (!sp2.length) return p;
  let best = sp2[0];
  for (const q of sp2) {
    if (Math.abs(q - p) < Math.abs(best - p)) best = q;
  }
  return best;
}
// ---------- popover apply/trash ----------
popover.onApply(({ pitch, velocity, ramp, extend, close }) => {
  if (!popTarget) return;
  const { trackId, segId, index } = popTarget;
  const track = trackById(trackId, segId);
  const clip = track?.clip || [];
  // ramp-consumed cells keep their pitch (re-pitch blocked); velocity/ramp/
  // extend still apply
  const consumed = rampLevelAt(clip, index) != null;
  const p = pitch != null && !consumed ? pitch : (clip[index]?.pitch ?? nearestRowPitch(track, index));
  const v = velocity ?? 100;
  edit(`${tname(track)}: note`, (s) => setCell(s, segId, trackId, index, { pitch: p, velocity: v, ramp, extend }));
  selection = { trackId, index };
  audition(track, p, v);
  if (close !== false) popover.close();
});

// popover pitch-key single click: AUDITION only — no model write
popover.onPreview((p) => {
  if (!popTarget) return;
  const track = trackById(popTarget.trackId, popTarget.segId);
  if (track) audition(track, p, 100, 0.25);
});

popover.onTrash(() => {
  if (!popTarget) return;
  const { trackId, segId, index } = popTarget;
  edit(`${tname(trackById(trackId, segId))}: note removed`, (s) => setCell(s, segId, trackId, index, null));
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
      edit('Reorder sections', (s) => moveSegment(s, it.fromId, it.toIndex));
      break;
    case 'duplicate':
      edit('Duplicate section', (s) => {
        const seg = duplicateSegment(s, it.id);
        if (seg) activeSegId = seg.id;
      });
      break;
    case 'insert':
      edit('Add section', (s) => {
        const seg = insertSegment(s, it.afterId ?? null);
        activeSegId = seg.id;
      });
      break;
    case 'remove':
      edit('Remove section', (s) => removeSegment(s, it.id));
      break;
    case 'rename':
      edit(`Rename section ${it.name}`, (s) => renameSegment(s, it.id, it.name));
      break;
    case 'setMeasures':
      edit(`Measures ${segName(it.id)} ${it.measures}`, (s) => setSegmentMeasures(s, it.id, it.measures));
      break;
    // (round 7: the rail's 'play-section' and 'section-tempo' items are gone
    // — play scope lives in the toolbar caret, tempo in the toolbar input)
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
  // default: the ACTIVE section; the caret can switch to the whole song
  transport.play(playScope === 'song' ? { scope: 'song' } : { scope: 'segment', segId: activeSegId });
  shell.toolbar.setPlaying(true);
  startPlayhead();
}

// Play from a given section/step (grid measure header). Mirrors togglePlay:
// boot audio first, restart the transport, drive playhead + toolbar. The
// scope follows the caret: 'segment' stays inside segId, 'song' walks every
// segment from there.
async function playFrom(segId, step) {
  if (!(await ensureAudioReady())) return;
  if (transport.isPlaying) {
    transport.stop();
    stopPlayhead();
  }
  engine.ensureContext();
  transport.play({
    scope: playScope === 'song' ? 'song' : 'segment',
    segId,
    step: step || 0,
  });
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
  pastLabels = [];
  futureLabels = [];
  activeSegId = song.activeSegmentId;
  selection = null;
  popTarget = null;
  shell.hideTitle();
  renderAll();
}

// ---------- live recording ----------
// Record mode: pick target rows (the row circles), then the FIRST note starts
// the take — the active segment plays from step 0 with that note's onset as t=0,
// quantized to the step grid. Pure quantization lives in recorder.js; this only
// owns clocks, inputs and model writes.
const rec = {
  mode: 'idle', // 'idle' | 'pick' (choosing targets) | 'rec'
  segId: null,
  trackIds: [],
  originMs: 0, // performance.now() at transport start — the grid's t=0
  startStep: 0, // measure-header pick while picking: the take's first note lands here
  rangeEnd: 0, // last step index the take may write (drag across measure headers)
  stepSec: 0.25,
  steps: 0,
  open: new Map(), // pitch -> { onsetMs, velocity, channel } for held (sustaining) notes
  startedTransport: false,
  midiInputs: [],
  watcher: 0,
};

function recNoteOn(pitch, velocity, tMs) {
  if (rec.mode === 'pick' && !beginTake()) return; // first note starts the take
  if (rec.open.has(pitch)) return; // already held — a retrigger must not stack a voice
  const channel = liveNoteOn(trackById(rec.trackIds[0], rec.segId), pitch, velocity);
  rec.open.set(pitch, { onsetMs: tMs, velocity, channel });
}

// Piano-like live note: starts immediately (ctx.currentTime — no quantization,
// no lookahead queue) and SUSTAINS until liveNoteOff. Returns the synth
// channel (or null when the note can't sound) for the matching note-off.
function liveNoteOn(track, pitch, velocity) {
  if (!ready || !track) return null;
  const song = songProvider();
  const seg = song.segments.find((x) => x.id === rec.segId);
  if (!seg) return null;
  const idx = seg.tracks.indexOf(track);
  if (idx === -1) return null;
  const sound = track.sound;
  const melodic = sound.kind !== 'drum';
  const channel = channelFor(idx, { sound });
  engine.noteOn({
    channel,
    program: melodic ? sound.program : undefined,
    bank: melodic ? sound.bank : undefined,
    pitch,
    velocity,
  });
  return channel;
}

function liveNoteOff(channel, pitch) {
  if (channel != null) engine.noteOff({ channel, pitch });
}

function recNoteOff(pitch, tMs) {
  const note = rec.open.get(pitch);
  if (!note) return;
  rec.open.delete(pitch);
  liveNoteOff(note.channel, pitch); // stop the sustained voice on key/MIDI release
  // a note played outside the picked range is not recorded; a held note keeps
  // its in-range tie cells when the release crosses rangeEnd
  const cells = noteCells(note.onsetMs, tMs, rec.originMs, rec.stepSec, rec.steps, pitch, note.velocity)
    .filter(([idx]) => idx >= rec.startStep && idx <= rec.rangeEnd);
  if (!cells.length) return;
  // one history entry per note: anchor + its tie chain together
  edit(`Recorded ${cells.length} note${cells.length === 1 ? '' : 's'} on ${tname(trackById(rec.trackIds[0], rec.segId))}`, (s) => {
    // multi-track: the same performance lands on EVERY saturated row
    for (const tid of rec.trackIds) {
      for (const [idx, cell] of cells) setCell(s, rec.segId, tid, idx, cell);
    }
  });
}

function recMidiEvent(ev) {
  if (rec.mode === 'idle' || !ev.data || ev.data.length < 2) return;
  const [status, d1, d2 = 0] = ev.data;
  const cmd = status & 0xf0;
  const t = ev.timestamp > 0 ? ev.timestamp : performance.now();
  if (cmd === 0x90 && d2 > 0) recNoteOn(d1, d2, t);
  else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) recNoteOff(d1, t);
}

function recKeyDown(e) {
  if (rec.mode === 'idle' || e.repeat) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  const pitch = PC_KEYS[e.key.toLowerCase()];
  if (pitch === undefined) return;
  e.preventDefault();
  recNoteOn(pitch, 100, performance.now());
}

function recKeyUp(e) {
  if (rec.mode === 'idle') return;
  const pitch = PC_KEYS[e.key.toLowerCase()];
  if (pitch === undefined) return;
  recNoteOff(pitch, performance.now());
}

function recAttachInputs() {
  window.addEventListener('keydown', recKeyDown);
  window.addEventListener('keyup', recKeyUp);
  if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) {
    shell.toast('no MIDI device — computer keys (a–;) play notes', 'info');
    return;
  }
  navigator.requestMIDIAccess({ sysex: false }).then((access) => {
    if (rec.mode === 'idle') return; // disarmed while the permission prompt was up
    rec.midiInputs = [...access.inputs.values()];
    for (const input of rec.midiInputs) input.onmidimessage = recMidiEvent;
    const name = rec.midiInputs[0]?.name;
    shell.toast(name
      ? `MIDI: ${name}`
      : 'no MIDI device — computer keys (a–;) play notes', 'info');
  }).catch(() => {
    shell.toast('no MIDI device — computer keys (a–;) play notes', 'info');
  });
}

function recDetachInputs() {
  window.removeEventListener('keydown', recKeyDown);
  window.removeEventListener('keyup', recKeyUp);
  for (const input of rec.midiInputs) input.onmidimessage = null;
  rec.midiInputs = [];
}

// The take begins on the FIRST note while in pick mode: origin = that onset
// minus rec.startStep, so the first note lands on the picked measure (step 0
// by default) and the grid never scrolls before you play.
function beginTake() {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  if (!seg) return false;
  if (!rec.trackIds.length) {
    shell.toast('Click a circle to pick what to record into', 'warn');
    return false;
  }
  if (transport.isPlaying) { transport.stop(); stopPlayhead(); }
  endPreview(); // recording targets the editor song, never a demo preview
  engine.ensureContext(); // cold start: resume a suspended ctx under this trusted gesture
  ensureAudioReady(); // soundfont may still be decoding; first notes wait for it
  // the take REPLACES the target rows inside the picked range [startStep,
  // rangeEnd]: cleared as one undoable edit (Ctrl+Z) so old notes never play
  // over — or mix into — it
  edit(`Clear ${tname(trackById(rec.trackIds[0], seg.id))} steps ${rec.startStep + 1}–${rec.rangeEnd + 1}`, (s) => {
    for (const tid of rec.trackIds) clearClip(s, seg.id, tid, rec.startStep, rec.rangeEnd + 1);
  });
  rec.startedTransport = true;
  rec.mode = 'rec';
  rec.segId = seg.id;
  rec.open = new Map();
  rec.stepSec = stepSeconds(seg);
  rec.steps = seg.measures * STEPS_PER_MEASURE;
  rec.originMs = performance.now() - rec.startStep * rec.stepSec * 1000;
  transport.play({ scope: 'segment', segId: seg.id, step: rec.startStep });
  shell.toolbar.setPlaying(true);
  startPlayhead();
  shell.toolbar.setRecording(true);
  renderAll();
  // Transport stop — user (Space/Home/load) or natural segment end — ends
  // recording. All stop paths cancel the rAF loop, so a cheap poll beats
  // hooking six call sites. ponytail: 50ms poll; stop-event hook if timing matters.
  rec.watcher = setInterval(() => {
    if (rec.mode === 'rec' && !transport.isPlaying) disarmRecording();
  }, 50);
  return true;
}

// E2E/default entry: explicit target ids, else selected-or-first; starts now.
function armRecording(ids) {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  const tracks = seg?.tracks || [];
  if (!tracks.length) {
    shell.toast('Add a track first', 'warn');
    return;
  }
  const fallback = (selection && tracks.find((t) => t.id === selection.trackId)) || tracks[0];
  rec.mode = 'pick';
  rec.trackIds = ids ?? [fallback.id];
  rec.rangeEnd = (seg?.measures || 1) * STEPS_PER_MEASURE - 1;
  recAttachInputs();
  beginTake();
}

function disarmRecording() {
  if (rec.mode === 'idle') return;
  for (const [pitch, note] of [...rec.open]) recNoteOff(pitch, performance.now());
  rec.open.clear();
  rec.mode = 'idle';
  rec.trackIds = [];
  clearInterval(rec.watcher);
  rec.watcher = 0;
  recDetachInputs();
  shell.toolbar.setRecording(false);
  if (rec.startedTransport) {
    transport.stop();
    stopPlayhead();
    shell.toolbar.setPlaying(false);
  }
  rec.startedTransport = false;
  renderAll();
}

// ---------- toolbar ----------
const tb = shell.toolbar;
tb.onTogglePlay(() => togglePlay());
tb.onRecord(() => {
  if (rec.mode !== 'idle') { disarmRecording(); return; }
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  const tracks = seg?.tracks || [];
  if (!tracks.length) { shell.toast('Add a track first', 'warn'); return; }
  rec.mode = 'pick';
  rec.trackIds = tracks.length === 1 ? [tracks[0].id] : [];
  rec.startStep = 0;
  rec.rangeEnd = (seg?.measures || 1) * STEPS_PER_MEASURE - 1;
  recAttachInputs();
  engine.ensureContext(); // the Record click is a trusted gesture — resume audio here
  shell.toolbar.setRecording(true); // lit button = record mode on, waiting for a note
  renderAll();
  if (rec.trackIds.length !== 1) {
    shell.toast('Click circles to pick rows — recording starts on your first note', 'info');
  }
});
tb.onTempo((n) => edit(`Tempo ${segName(activeSegId)} ${n}`, (s) => {
  const seg = s.segments.find((x) => x.id === activeSegId);
  if (seg) seg.tempo = n; // v2: tempo is per-section; the toolbar edits it
}));
tb.onKeyScale(() => {
  palette.open({
    mode: 'key',
    current: { key: history.song.key, scale: history.song.scale },
    onPick: ({ key, scale }) => edit(`Key ${key} ${scale}`, (s) => { s.key = key; s.scale = scale; }),
  });
});
tb.onSurprise(() => {
  if (!activeSegId) return;
  let used;
  edit(`Surprise ${segName(activeSegId)}`, (s) => { used = surpriseSegment(s, activeSegId, undefined, (Date.now() >>> 0) || 1); });
  shell.toast(`Surprise segment — ${used || 'random'}`, 'info');
});

// Humanize is an ACTION, not a mode: one undoable velocity jitter (±12,
// clamped 1..127) across the active section's cells. Cells are grid-
// quantized, so onset timing has nothing storable to jitter — velocity only.
tb.onHumanize(() => {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  if (!seg) return;
  let n = 0;
  edit(`Humanize ${segName(activeSegId)}`, (s) => {
    const sg = s.segments.find((x) => x.id === activeSegId);
    for (const t of sg.tracks) {
      for (const c of t.clip || []) {
        if (!c) continue;
        c.velocity = Math.min(127, Math.max(1, Math.round(c.velocity + Math.random() * 24 - 12)));
        n += 1;
      }
    }
  });
  shell.toast(n ? `Humanized velocities — ${n} notes` : 'Nothing to humanize yet', n ? 'info' : 'warn');
});

// Swing: per-ACTIVE-section 0..0.7 (model clamps), applied by the scheduler.
tb.onSwing(() => {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  if (!seg) return;
  shell.openSwingModal(seg.swing || 0, (v) => edit(`Swing ${segName(activeSegId)} ${v}`, (s) => {
    const sg = s.segments.find((x) => x.id === activeSegId);
    if (sg) sg.swing = v; // v2: like tempo, swing is per-section
  }));
});
tb.onUndo(undoStep);
tb.onRedo(redoStep);
tb.onAddTrack(() => {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  if ((seg?.tracks.length ?? 0) >= MAX_TRACKS) {
    shell.toast(`Track limit reached (${MAX_TRACKS})`, 'warn');
    return;
  }
  palette.open({
    mode: 'track',
    onPick: ({ sound, name }) => {
      edit(`Add track ${name}`, (s) => {
        const t = addTrack(s, activeSegId, sound);
        if (t && name) updateTrack(s, activeSegId, t.id, { name });
      });
    },
  });
});
tb.onPlayScope((scope) => { playScope = scope; });
tb.onRepeat(() => {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  if (!seg) return;
  shell.openRepeatModal({ repeat: seg.repeat, loop: seg.loop }, ({ repeat, loop }) => {
    edit(loop ? `Loop ${segName(seg.id)}` : `Repeat ${segName(seg.id)}`, (s) => {
      setSegmentRepeat(s, seg.id, repeat);
      setSegmentLoop(s, seg.id, loop);
    });
  });
});
tb.onMeasures(() => {
  const seg = history.song.segments.find((s) => s.id === activeSegId);
  if (!seg) return;
  shell.openMeasuresModal(seg.measures, (measures) => {
    edit(`Measures ${segName(seg.id)} ${measures}`, (s) => setSegmentMeasures(s, seg.id, measures));
  });
  // stepper [−] [input] [+]: steps by 1 inside the modal's 1..64 clamp and
  // rides its existing 'change' apply path.
  const input = document.body.querySelector(':scope > .sb-pal[role="dialog"] input[type="number"]');
  if (input) {
    input.setAttribute('title', 'how many bars in this section');
    const step = (d) => {
      input.value = String(Math.min(64, Math.max(1, (Math.round(Number(input.value)) || 1) + d)));
      input.dispatchEvent(new Event('change'));
    };
    const mk = (txt, d, tip) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sb-btn';
      b.textContent = txt;
      b.title = tip;
      b.addEventListener('click', () => step(d));
      return b;
    };
    input.before(mk('−', -1, 'fewer measures'));
    input.after(mk('+', 1, 'more measures'));
  }
});
tb.onExport(() => {
  const { bytes, warnings } = exportMidi(history.song);
  warnings.forEach((w) => shell.toast(w, 'warn'));
  const base = history.song.title.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'soundblocks';
  downloadMidi(bytes, `${base}.mid`);
  shell.toast('MIDI exported', 'info');
});

// Render: the engine renders offline (engine.renderSong contract) and hands
// back a WAV Blob; the browser downloads it like the MIDI export does.
tb.onRender(async () => {
  if (engine.silent || typeof engine.renderSong !== 'function') {
    shell.toast('Rendering needs the audio engine — not available here', 'error');
    return;
  }
  shell.toast('Rendering…', 'info');
  try {
    const blob = await engine.renderSong(history.song);
    const base = history.song.title.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'soundblocks';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    shell.toast('WAV rendered', 'info');
  } catch (e) {
    shell.toast(`Render failed — ${e.message || 'unknown error'}`, 'error');
  }
});

// Share: the whole song, deflated into the URL. base64url keeps the hash
// URL-safe; the clipboard copy is best-effort (denied → show the URL).
tb.onShare(async () => {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(history.song));
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const comp = new Uint8Array(await new Response(stream).arrayBuffer());
    let bin = '';
    for (const b of comp) bin += String.fromCharCode(b);
    const payload = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    location.hash = `#s=${payload}`;
    try {
      await navigator.clipboard.writeText(location.href);
      shell.toast('Link copied — the song lives in the URL', 'info');
    } catch {
      shell.toast('Clipboard blocked — copy the address bar to share', 'warn');
    }
  } catch {
    shell.toast('Could not build the share link', 'error');
  }
});

// Master FX: session-only engine state (the song model doesn't carry it —
// a share link replays the notes, not the mix). Contract: setReverbSend
// 0..1 default 0; setCompressorEnabled default on.
const fx = { reverb: 0, comp: true };
tb.onFx(() => {
  shell.openFxModal(fx, (patch) => {
    if ('reverb' in patch) {
      fx.reverb = patch.reverb;
      engine.setReverbSend?.(patch.reverb);
    }
    if ('comp' in patch) {
      fx.comp = patch.comp;
      engine.setCompressorEnabled?.(patch.comp);
    }
  });
  const dlg = document.body.querySelector(':scope > .sb-pal[role="dialog"]');
  dlg?.querySelector('input[type="range"]')?.setAttribute('title', 'room echo — higher = bigger room');
  dlg?.querySelector('input[type="checkbox"]')?.setAttribute('title', 'evens out loud and soft notes');
});
tb.onImport(() => pickMidi());
tb.onZoom((delta) => {
  zoom = Math.max(0, Math.min(2, zoom + delta));
  grid.setZoom(zoom);
  updateZoomUI();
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
updateZoomUI();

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
      edit('Import MIDI file', (s) => Object.assign(s, imported));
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
    if (e.shiftKey) redoStep();
    else undoStep();
    return;
  }
  if (mod && (e.key === 'y' || e.key === 'Y')) {
    e.preventDefault();
    redoStep();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selection && selection.index != null) {
      e.preventDefault();
      // erase is allowed on consumed ramp cells (round 7)
      edit(`${tname(trackById(selection.trackId))}: note removed`, (s) => setCell(s, activeSegId, selection.trackId, selection.index, null));
    }
    return;
  }
  if (e.key.startsWith('Arrow') && selection) {
    e.preventDefault();
    moveCursor(e.key);
  }
});

function moveCursor(key) {
  const song = history.song;
  const seg = song.segments.find((s) => s.id === activeSegId);
  if (!seg) return;
  const steps = seg.measures * 8;
  let { trackId, index } = selection;
  let row = seg.tracks.findIndex((t) => t.id === trackId);
  if (row === -1) {
    row = 0;
    trackId = seg.tracks[0]?.id;
    index = 0;
  }
  if (!trackId) return;
  if (index == null) index = 0;
  if (key === 'ArrowLeft') index = Math.max(0, index - 1);
  else if (key === 'ArrowRight') index = Math.min(steps - 1, index + 1);
  else if (key === 'ArrowUp') row = Math.max(0, row - 1);
  else if (key === 'ArrowDown') row = Math.min(seg.tracks.length - 1, row + 1);
  const track = seg.tracks[row];
  selection = { trackId: track.id, index };
  grid.render(viewNow());
  grid.scrollToIndex(index, { follow: false });
}

// ---------- boot ----------
shell.showTitle();
renderAll();
autosaveArmed = true;

// Share links: '#s=<base64url of deflate-raw(song JSON)>' loads the song,
// then clears the hash so later edits don't keep re-arming it. A broken link
// must never take down boot.
if (location.hash.startsWith('#s=')) {
  (async () => {
    try {
      const p = location.hash.slice(3).replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4));
      const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
      const text = await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
      ).text();
      const song = deserializeSong(JSON.parse(text));
      if (!song) throw new Error('invalid song');
      loadSong(song);
      shell.toast('Shared song loaded', 'info');
    } catch {
      shell.toast('Share link could not be read', 'error');
    } finally {
      window.history.replaceState(null, '', location.pathname + location.search);
    }
  })();
}

// ---------- debug handle (house convention; headless verification) ----------
window.__sb = {
  get song() { return history.song; },
  get selection() { return selection; },
  get activeSegId() { return activeSegId; },
  get playScope() { return playScope; },
  get zoom() { return zoom; },
  get isPlaying() { return transport.isPlaying; },
  get ready() { return ready; },
  transport, engine, grid, rail, shell, popover, palette,
  renderAll, edit, loadSong, togglePlay, playFrom,
  addTrack, updateTrack, setCell,
  get recording() {
    return rec.mode === 'rec'
      ? { segId: rec.segId, trackIds: rec.trackIds, originMs: rec.originMs, steps: rec.steps }
      : null;
  },
  armRecording, disarmRecording,
  exportMidi, importMidi, DEMOS,
};