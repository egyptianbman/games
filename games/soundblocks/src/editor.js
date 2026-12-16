// SoundBlocks — cell editor popover. Floating card near the tapped cell:
// melodic → horizontal scrollable row of labeled in-scale keys (~2 octaves)
// + velocity slider (1..127) + trash; drum → velocity + trash only.
// Closes on outside pointerdown and Escape. Payloads: { pitch?, velocity }.
// Styling lives in styles/grid.css (.sb-popover*).

import { noteName } from './grid.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function createPopover({ container, root } = {}) {
  const host = container || root;
  if (!host) throw new Error('createPopover needs { container }');

  const pop = document.createElement('div');
  pop.className = 'sb-popover';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Edit cell');
  host.append(pop);

  let applyCb = null;
  let trashCb = null;
  let state = null; // { x, y, kind, pitches, pitch, velocity }
  let outsideHandler = null;
  let keyHandler = null;

  function close() {
    pop.hidden = true;
    state = null;
    detachGlobal();
  }

  function detachGlobal() {
    if (outsideHandler) {
      document.removeEventListener('pointerdown', outsideHandler, true);
      outsideHandler = null;
    }
    if (keyHandler) {
      document.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
  }

  function payload() {
    if (!state) return {};
    return {
      ...(state.kind === 'melodic' ? { pitch: state.pitch } : {}),
      velocity: state.velocity,
    };
  }

  function attachGlobal() {
    outsideHandler = (e) => {
      if (!pop.hidden && !pop.contains(e.target)) close();
    };
    document.addEventListener('pointerdown', outsideHandler, true);
    keyHandler = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', keyHandler);
  }

  function open(opts) {
    state = {
      x: opts.x, y: opts.y,
      kind: opts.kind === 'drum' ? 'drum' : 'melodic',
      pitches: Array.isArray(opts.pitches) ? opts.pitches : [],
      pitch: opts.pitch,
      velocity: clamp(Math.round(opts.velocity) || 100, 1, 127),
    };
    build();
    pop.hidden = false;
    attachGlobal();
  }

  function build() {
    pop.textContent = '';
    if (state.kind === 'melodic') {
      const keys = document.createElement('div');
      keys.className = 'sb-pop-keys';
      // ~2 octaves around the current pitch, clamped into 0..127
      const center = state.pitch != null ? state.pitch : 60;
      const lo = clamp(center - 12, 0, 127);
      const hi = clamp(center + 13, 0, 127);
      for (const p of state.pitches) {
        if (p < lo || p > hi) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sb-pop-key';
        b.textContent = noteName(p);
        b.setAttribute('aria-label', `Pitch ${noteName(p)}`);
        b.title = `Set pitch ${noteName(p)}`;
        if (p === state.pitch) b.classList.add('on');
        b.addEventListener('click', () => {
          state.pitch = p;
          pop.querySelectorAll('.sb-pop-key').forEach((k) => k.classList.remove('on'));
          b.classList.add('on');
          if (applyCb) applyCb(payload());
        });
        keys.append(b);
      }
      pop.append(keys);
    }

    const row = document.createElement('div');
    row.className = 'sb-pop-row';

    const vel = document.createElement('input');
    vel.type = 'range';
    vel.min = '1';
    vel.max = '127';
    vel.value = String(state.velocity);
    vel.className = 'sb-pop-vel';
    vel.setAttribute('aria-label', 'Velocity');
    vel.title = 'Velocity';
    vel.addEventListener('input', () => {
      state.velocity = Number(vel.value);
      velLabel.textContent = vel.value;
      if (applyCb) applyCb(payload());
    });

    const velLabel = document.createElement('span');
    velLabel.className = 'sb-pop-vellabel';
    velLabel.textContent = String(state.velocity);

    const trash = document.createElement('button');
    trash.type = 'button';
    trash.className = 'sb-pop-trash';
    trash.textContent = '🗑';
    trash.setAttribute('aria-label', 'Delete cell');
    trash.title = 'Delete cell';
    trash.addEventListener('click', () => {
      if (trashCb) trashCb({ velocity: state.velocity });
      close();
    });

    row.append(vel, velLabel, trash);
    pop.append(row);

    // position near the anchor, clamped to viewport
    pop.style.left = '0px';
    pop.style.top = '0px';
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    pop.style.left = `${clamp(state.x - w / 2, 8, Math.max(8, vw - w - 8))}px`;
    pop.style.top = `${clamp(state.y - h - 12, 8, Math.max(8, vh - h - 8))}px`;
  }

  function onApply(cb) { applyCb = cb; }
  function onTrash(cb) { trashCb = cb; }

  function destroy() {
    detachGlobal();
    pop.remove();
  }

  return { open, close, onApply, onTrash, destroy };
}
