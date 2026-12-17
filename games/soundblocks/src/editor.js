// SoundBlocks — cell editor popover. Floating card near the tapped cell:
// melodic → horizontal scrollable row of labeled in-scale keys (~2 octaves)
// + velocity slider (1..127) + ramp segmented control + trash; drum →
// velocity + ramp + trash. Closes on outside pointerdown and Escape.
// Payloads: { pitch?, velocity, ramp }. The slider only reports on release
// (`change`) — applying per `input` tick closed the popover mid-drag.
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
  let previewCb = null; // audition a pitch key without writing the model
  let trashCb = null;
  let state = null; // { x, y, kind, pitches, pitch, velocity, ramp }
  let outsideHandler = null;
  let keyHandler = null;
  let keyStrip = null; // pitch-key scroll strip of the current build
  let centerKey = null; // the current pitch's key button (scroll-center target)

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
      ramp: state.ramp,
      extend: state.extend,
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
      ramp: clamp(Math.round(opts.ramp) || 0, 0, 2), // 0 none · 1 cresc · 2 decresc
      extend: clamp(Math.round(opts.extend) || 0, 0, 2), // 0 off · 1 break ⊘ · 2 tie ⌒
    };
    build();
    pop.hidden = false;
    attachGlobal();
    position(); // after unhide — sizes are real only once laid out
  }

  function build() {
    pop.textContent = '';
    keyStrip = null;
    centerKey = null;
    if (state.kind === 'melodic') {
      const keys = document.createElement('div');
      keys.className = 'sb-pop-keys';
      const list = state.pitches;
      if (list.length) {
        // Wrap-around window centered on the current pitch (~2 octaves,
        // capped at 13 keys); wraps at the octave edges so the window is
        // always full. The scroll strip is centered on the current key
        // after layout (position()), not left-aligned.
        const center = state.pitch != null ? state.pitch : 60;
        let ci = list.indexOf(center);
        if (ci === -1) {
          ci = 0;
          for (let i = 1; i < list.length; i++) {
            if (Math.abs(list[i] - center) < Math.abs(list[ci] - center)) ci = i;
          }
        }
        const span = Math.min(13, list.length);
        const start = ci - Math.floor((span - 1) / 2);
        const mod = (n) => ((n % list.length) + list.length) % list.length;
        for (let k = 0; k < span; k++) {
          const p = list[mod(start + k)];
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sb-pop-key';
          b.textContent = noteName(p);
          b.setAttribute('aria-label', `Pitch ${noteName(p)}`);
          b.title = `Set pitch ${noteName(p)}`;
          // list[ci] is state.pitch when on-scale, the NEAREST key when the
          // pitch is off-scale (key changed under an open cell) — the strip
          // always shows where the current note sits
          if (state.pitch != null && p === list[ci]) { b.classList.add('on'); centerKey = b; }
          // single click = AUDITION only (sound preview, no model write);
          // double click = commit the pitch. The first click of a double
          // click previews too — harmless, and instant feedback either way.
          b.addEventListener('click', () => {
            state.pitch = p;
            pop.querySelectorAll('.sb-pop-key').forEach((x) => x.classList.remove('on'));
            b.classList.add('on');
            if (previewCb) previewCb(p);
          });
          b.addEventListener('dblclick', () => {
            state.pitch = p;
            if (applyCb) applyCb(payload());
          });
          keys.append(b);
        }
        keyStrip = keys;
        pop.append(keys);
      }
    }

    const ramp = document.createElement('div');
    ramp.className = 'sb-pop-ramp';
    ramp.setAttribute('role', 'group');
    ramp.setAttribute('aria-label', 'Velocity ramp');
    const RAMPS = [
      { v: 0, label: 'none', title: 'No ramp — constant velocity' },
      { v: 1, label: 'cresc.', title: 'Crescendo — velocity rises across the loop' },
      { v: 2, label: 'decresc.', title: 'Decrescendo — velocity falls across the loop' },
    ];
    const rampBtns = RAMPS.map(({ v, label, title }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sb-pop-ramp-btn';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.setAttribute('aria-pressed', String(state.ramp === v));
      if (state.ramp === v) b.classList.add('on');
      b.addEventListener('click', () => {
        state.ramp = v;
        rampBtns.forEach((x, i) => {
          x.classList.toggle('on', RAMPS[i].v === v);
          x.setAttribute('aria-pressed', String(RAMPS[i].v === v));
        });
        if (applyCb) applyCb({ ...payload(), close: false });
      });
      ramp.append(b);
      return b;
    });
    pop.append(ramp);

    // Extend: ⊘ break (own note, runs stop) · ⌒ tie (held, no new trigger).
    // Live-apply like the other controls (close:false keeps the popover open).
    const extend = document.createElement('div');
    extend.className = 'sb-pop-ramp';
    extend.setAttribute('role', 'group');
    extend.setAttribute('aria-label', 'Note extension');
    const EXTS = [
      { v: 0, label: 'off', title: 'Normal step — runs continue through this cell' },
      { v: 1, label: 'break ⊘', title: 'Break — own note; stops any run from merging through it' },
      { v: 2, label: 'tie ⌒', title: 'Tie — no new trigger; the previous note is held through the step' },
    ];
    const extBtns = EXTS.map(({ v, label, title }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sb-pop-ramp-btn';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.setAttribute('aria-pressed', String(state.extend === v));
      if (state.extend === v) b.classList.add('on');
      b.addEventListener('click', () => {
        state.extend = v;
        extBtns.forEach((x, i) => {
          x.classList.toggle('on', EXTS[i].v === v);
          x.setAttribute('aria-pressed', String(EXTS[i].v === v));
        });
        if (applyCb) applyCb({ ...payload(), close: false });
      });
      extend.append(b);
      return b;
    });
    pop.append(extend);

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

    const velLabel = document.createElement('span');
    velLabel.className = 'sb-pop-vellabel';
    velLabel.textContent = String(state.velocity);

    // Live label while dragging; report ONCE on release. Applying per `input`
    // tick made the consumer close the popover mid-drag (the reported bug).
    vel.addEventListener('input', () => {
      state.velocity = Number(vel.value);
      velLabel.textContent = vel.value;
    });
    vel.addEventListener('change', () => {
      state.velocity = Number(vel.value);
      velLabel.textContent = vel.value;
      // close:false — the popover stays open after a slider release so the
      // user can keep editing (pitch keys / ramp / outside click still close)
      if (applyCb) applyCb({ ...payload(), close: false });
    });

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

  }

  function position() {
    // position near the anchor, clamped to viewport. Runs AFTER unhide so
    // offsetWidth/offsetLeft are real; also centers the pitch-key strip on
    // the current key (no more "always all the way left").
    pop.style.left = '0px';
    pop.style.top = '0px';
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    pop.style.left = `${clamp(state.x - w / 2, 8, Math.max(8, vw - w - 8))}px`;
    pop.style.top = `${clamp(state.y - h - 12, 8, Math.max(8, vh - h - 8))}px`;
    if (keyStrip && centerKey) {
      keyStrip.scrollLeft = Math.max(0,
        centerKey.offsetLeft - (keyStrip.clientWidth - centerKey.offsetWidth) / 2);
    }
  }

  function onApply(cb) { applyCb = cb; }
  function onPreview(cb) { previewCb = cb; }
  function onTrash(cb) { trashCb = cb; }

  function destroy() {
    detachGlobal();
    pop.remove();
  }

  return { open, close, onApply, onPreview, onTrash, destroy };
}
