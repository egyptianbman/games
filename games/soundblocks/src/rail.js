// SoundBlocks — segment rail: chips, pointer drag-to-reorder, long-press menu.
// Pure decision helpers (computeDropIndex / modelIndexFor / menuActions) are
// exported so tests can exercise them without a DOM.

const LONG_PRESS_MS = 500;
const DRAG_SLOP_PX = 8;

/**
 * Insertion slot under pointer x for a row of chips.
 * rects: [{ left, width }] in the same coordinate space as x (viewport px).
 */
export function computeDropIndex(rects, x) {
  for (let i = 0; i < rects.length; i += 1) {
    if (x < rects[i].left + rects[i].width / 2) return i;
  }
  return rects.length;
}

/**
 * Map a drop slot (index in the CURRENT list, 0..n) to the model's toIndex
 * for moveSegment(song, fromId, toIndex), which splices AFTER removal.
 */
export function modelIndexFor(fromIndex, dropIndex) {
  return dropIndex > fromIndex ? dropIndex - 1 : dropIndex;
}

/**
 * Context-menu entries for a segment. Pure: rename carries name=null and the
 * DOM layer replaces it with the prompt() result before emitting.
 */
export function menuActions(seg) {
  const id = seg.id;
  return [
    { label: 'Measures: 2 bars', intent: { type: 'setMeasures', id, measures: 2 } },
    { label: 'Measures: 4 bars', intent: { type: 'setMeasures', id, measures: 4 } },
    { label: 'Measures: 8 bars', intent: { type: 'setMeasures', id, measures: 8 } },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
      label: `Repeat ×${n}`,
      intent: { type: 'setRepeat', id, n },
    })),
    { label: seg.loop ? 'Loop: off' : 'Loop: on', intent: { type: 'toggleLoop', id } },
    { label: 'Play from this section', intent: { type: 'play-section', segId: id } },
    { label: 'Section tempo…', intent: { type: 'section-tempo', segId: id, tempo: undefined } },
    { label: 'Duplicate', intent: { type: 'duplicate', id } },
    { label: 'Rename…', intent: { type: 'rename', id, name: null } },
    { label: 'Delete', intent: { type: 'remove', id } },
  ];
}

/** Chip tempo-badge text; null when the section follows the song tempo. */
export function tempoBadge(seg) {
  return seg.tempo > 0 ? String(seg.tempo) : null;
}

export function createRail({ container, onIntent }) {
  let song = null;
  let activeSegmentId = null;
  let menuEl = null;
  let disposed = false;
  const pressTimers = new Set();

  const rail = document.createElement('div');
  rail.className = 'sb-rail';
  container.appendChild(rail);

  // ---------- context menu ----------

  function closeMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  }

  function openMenu(seg, rect) {
    closeMenu();
    menuEl = document.createElement('div');
    menuEl.className = 'sb-ctx-menu';
    menuEl.setAttribute('role', 'menu');
    for (const action of menuActions(seg)) {
      const btn = document.createElement('button');
      btn.className = 'sb-ctx-item';
      btn.type = 'button';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        const intent = action.intent;
        if (intent.type === 'section-tempo') {
          // tempo: undefined is the "needs a prompt" sentinel (like rename's name:null)
          const raw = window.prompt(
            'Tempo for this section (blank = follow song tempo)',
            seg.tempo > 0 ? String(seg.tempo) : '',
          );
          if (raw === null) return closeMenu();
          const trimmed = raw.trim();
          if (!trimmed) { onIntent({ type: 'section-tempo', segId: seg.id, tempo: 0 }); return closeMenu(); }
          const n = Number(trimmed);
          if (Number.isInteger(n) && n >= 1 && n <= 300) {
            onIntent({ type: 'section-tempo', segId: seg.id, tempo: n });
          }
          return closeMenu();
        }
        if (intent.name === null) {
          const name = window.prompt('Section name:', seg.name);
          if (!name || !name.trim()) return closeMenu();
          onIntent({ ...intent, name: name.trim() });
        } else {
          onIntent(intent);
        }
        closeMenu();
      });
      menuEl.appendChild(btn);
    }
    document.body.appendChild(menuEl);
    const w = menuEl.offsetWidth || 190;
    const h = menuEl.offsetHeight || 320;
    const x = Math.min(rect.left, window.innerWidth - w - 8);
    const y = rect.bottom + 6 + h > window.innerHeight
      ? Math.max(8, rect.top - h - 6)
      : rect.bottom + 6;
    menuEl.style.left = `${Math.max(8, x)}px`;
    menuEl.style.top = `${y}px`;
  }

  function onDocPointerDown(e) {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  }

  function onKey(e) {
    if (e.key === 'Escape') closeMenu();
  }

  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('keydown', onKey);

  // ---------- chips ----------

  function makeChip(seg, index) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'sb-rail-chip';
    chip.dataset.id = seg.id;
    chip.style.borderLeftColor = seg.color;
    chip.title = `Jump to "${seg.name}" — tap to switch, drag to reorder, hold for options`;
    chip.setAttribute(
      'aria-label',
      `Section ${seg.name}, ${seg.measures} measures${seg.repeat > 1 ? `, repeat ${seg.repeat}` : ''}${seg.loop ? ', looping' : ''}`
    );
    if (seg.id === activeSegmentId) chip.classList.add('active');

    const name = document.createElement('span');
    name.className = 'sb-rail-name';
    name.textContent = seg.name;
    chip.appendChild(name);

    const bars = document.createElement('span');
    bars.className = 'sb-chip sb-rail-bars';
    bars.textContent = `${seg.measures} bars`;
    chip.appendChild(bars);

    if (seg.repeat > 1) {
      const rep = document.createElement('span');
      rep.className = 'sb-chip sb-rail-repeat';
      rep.textContent = `↻${seg.repeat}`;
      chip.appendChild(rep);
    }
    const tempo = tempoBadge(seg);
    if (tempo) {
      const tp = document.createElement('span');
      tp.className = 'sb-chip sb-rail-tempo';
      tp.textContent = tempo;
      tp.title = `Section tempo override: ${tempo} BPM (this section only)`;
      chip.appendChild(tp);
    }
    if (seg.loop) {
      const loop = document.createElement('span');
      loop.className = 'sb-chip sb-rail-loop';
      loop.textContent = '∞';
      chip.appendChild(loop);
    }

    attachGestures(chip, seg, index);
    return chip;
  }

  function attachGestures(chip, seg, index) {
    let pressTimer = 0;
    let dragging = false;
    let longPressed = false;
    let startX = 0;
    let startY = 0;

    const chips = () => [...rail.querySelectorAll('.sb-rail-chip[data-id]')];

    const endPress = () => {
      clearTimeout(pressTimer);
      pressTimer = 0;
    };


    chip.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      startX = e.clientX;
      startY = e.clientY;
      dragging = false;
      longPressed = false;
      try { chip.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      endPress();
      pressTimer = setTimeout(() => {
        pressTimers.delete(pressTimer);
        pressTimer = 0;
        if (!dragging && !disposed) {
          longPressed = true;
          openMenu(seg, chip.getBoundingClientRect());
        }
      }, LONG_PRESS_MS);
      pressTimers.add(pressTimer);
    });

    chip.addEventListener('pointermove', (e) => {
      if (!pressTimer && !dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging) {
        if (Math.hypot(dx, dy) < DRAG_SLOP_PX) return;
        // became a drag: cancel the long-press menu
        dragging = true;
        endPress();
        closeMenu();
        chip.classList.add('dragging');
      }
      const list = chips();
      const rects = list.map((c) => c.getBoundingClientRect());
      const dropIndex = computeDropIndex(rects, e.clientX);
      list.forEach((c, i) => {
        c.classList.toggle('drop-before', dragging && i === dropIndex && i !== index);
        c.classList.toggle('drop-after', dragging && i === dropIndex - 1 && i !== index);
      });
      chip.dataset.dropIndex = String(dropIndex);
    });

    const finish = (e, cancelled) => {
      const wasDragging = dragging;
      const wasLongPress = longPressed;
      endPress();
      dragging = false;
      chip.classList.remove('dragging');
      rail.querySelectorAll('.drop-before, .drop-after')
        .forEach((c) => c.classList.remove('drop-before', 'drop-after'));
      if (cancelled) return;
      if (!wasDragging) {
        // plain tap: no drag, no long-press menu → switch to this section
        if (!wasLongPress) onIntent({ type: 'jump', segId: seg.id });
        return;
      }
      const dropIndex = Number(chip.dataset.dropIndex);
      delete chip.dataset.dropIndex;
      if (Number.isInteger(dropIndex) && dropIndex !== index && dropIndex !== index + 1) {
        onIntent({
          type: 'reorder',
          fromId: seg.id,
          toIndex: modelIndexFor(index, dropIndex),
        });
      }
    };

    chip.addEventListener('pointerup', (e) => finish(e, false));
    chip.addEventListener('pointercancel', (e) => finish(e, true));

    // keyboard activation (Enter/Space) — pointer taps are handled by finish()
    chip.addEventListener('click', (e) => {
      if (e.detail === 0) onIntent({ type: 'jump', segId: seg.id });
    });

    // right-click / long-press via keyboard context menu key
    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openMenu(seg, chip.getBoundingClientRect());
    });
  }

  function makeInsertChip() {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'sb-rail-chip sb-rail-insert';
    chip.textContent = '+';
    chip.setAttribute('aria-label', 'Insert section');
    chip.title = 'Insert a new section after the last one';
    chip.addEventListener('click', () => {
      const last = song && song.segments.length ? song.segments[song.segments.length - 1].id : null;
      onIntent({ type: 'insert', afterId: last });
    });
    return chip;
  }

  // ---------- public API ----------

  function render({ song: s, activeSegmentId: active }) {
    if (disposed) return;
    song = s;
    activeSegmentId = active;
    rail.textContent = '';
    for (let i = 0; i < song.segments.length; i += 1) {
      rail.appendChild(makeChip(song.segments[i], i));
    }
    rail.appendChild(makeInsertChip());
  }

  function destroy() {
    disposed = true;
    for (const t of pressTimers) clearTimeout(t);
    pressTimers.clear();
    closeMenu();
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onKey);
    rail.remove();
  }

  return { render, destroy };
}
