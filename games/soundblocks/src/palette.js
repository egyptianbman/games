// SoundBlocks — modal palette. Three modes:
//   'sound' → tabs 🥁 Drum Kit (all 47 GM keys) | 🎼 Instruments (all 128 GM
//             programs by family + ✨ Extras non-GM-bank presets, filter
//             input) + optional track-name field → onPick({ sound, name? })
//   'key'   → 12 key buttons × 5 scale buttons → onPick({ key, scale })
//   'track' → same UI as 'sound' incl. name field (add-track flow)
// current = { kind, program|gmKey, bank? } highlights the selection.
// Styling lives in styles/grid.css (.sb-pal*).

import { GM_PROGRAMS, GM_DRUM_KEYS, EXTRA_PROGRAMS, KEY_NAMES } from './gm-data.js';

const FAMILIES = [
  ['keys', '🎹 Keys'], ['guitar', '🎸 Guitar'], ['bass', '🎸 Bass'],
  ['strings', '🎻 Strings'], ['ensemble', '🎤 Ensemble'], ['brass', '🎺 Brass'],
  ['reed', '🎷 Reed'], ['pipe', '🪈 Pipe'], ['synth', '🎛 Synth'],
  ['ethnic', '🪕 Ethnic'], ['percussive', '🪘 Percussive'], ['effects', '💨 Effects'],
];

const SCALES = ['major', 'minor', 'pentatonic', 'blues', 'chromatic'];

export function createPalette({ container }) {
  const modal = document.createElement('div');
  modal.className = 'sb-pal';
  modal.hidden = true;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  container.append(modal);

  const card = document.createElement('div');
  card.className = 'sb-pal-card';
  modal.append(card);

  let opts = null; // current open() options
  let mode = 'sound';
  let escHandler = null;
  let scopeAllInput = null; // "apply to all sections" checkbox (existing-track flow)

  function close() {
    modal.hidden = true;
    if (escHandler) {
      document.removeEventListener('keydown', escHandler);
      escHandler = null;
    }
    if (opts && opts.onCancel) opts.onCancel();
    opts = null;
  }

  function pick(payload) {
    const cb = opts && opts.onPick;
    modal.hidden = true;
    if (escHandler) {
      document.removeEventListener('keydown', escHandler);
      escHandler = null;
    }
    opts = null;
    if (cb) cb(payload);
  }

  // { sound, name?, allSections? } — callers default name to the picker label
  function soundPick(sound, name) {
    const nm = name && name.trim();
    const payload = { sound };
    if (nm) payload.name = nm;
    if (scopeAllInput && scopeAllInput.checked) payload.allSections = true;
    pick(payload);
  }

  // ---------- sound / track mode ----------

  function buildSound() {
    const current = (opts && opts.current) || {};
    const showName = mode === 'track';
    let tab = current.kind === 'drum' ? 'drum' : 'gm';

    const head = document.createElement('div');
    head.className = 'sb-pal-head';
    const title = document.createElement('h2');
    title.textContent = showName ? 'Add track' : 'Choose sound';
    head.append(title);

    const tabs = document.createElement('div');
    tabs.className = 'sb-pal-tabs';
    tabs.setAttribute('role', 'tablist');
    const tabDrum = document.createElement('button');
    tabDrum.type = 'button';
    tabDrum.className = 'sb-pal-tab';
    tabDrum.textContent = '🥁 Drum Kit';
    tabDrum.setAttribute('role', 'tab');
    const tabGm = document.createElement('button');
    tabGm.type = 'button';
    tabGm.className = 'sb-pal-tab';
    tabGm.textContent = '🎼 Instruments';
    tabGm.setAttribute('role', 'tab');
    tabs.append(tabDrum, tabGm);

    let nameInput = null;
    if (showName) {
      nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'sb-pal-name';
      nameInput.placeholder = 'Track name (optional)';
      nameInput.setAttribute('aria-label', 'Track name');
    }
    scopeAllInput = null;
    let scopeLab = null;
    if (opts && (opts.onDelete || opts.onMove)) {
      scopeAllInput = document.createElement('input');
      scopeAllInput.type = 'checkbox';
      scopeLab = document.createElement('label');
      scopeLab.className = 'sb-pal-scope';
      scopeLab.title = 'Unchecked: this instrument applies to the current section only';
      scopeLab.append(scopeAllInput, document.createTextNode(' Apply to all sections'));
    }

    const filter = document.createElement('input');
    filter.type = 'search';
    filter.className = 'sb-pal-filter';
    filter.placeholder = 'Filter…';
    filter.setAttribute('aria-label', 'Filter instruments');

    const list = document.createElement('div');
    list.className = 'sb-pal-list';

    function renderTab() {
      tabDrum.classList.toggle('on', tab === 'drum');
      tabGm.classList.toggle('on', tab === 'gm');
      tabDrum.setAttribute('aria-selected', String(tab === 'drum'));
      tabGm.setAttribute('aria-selected', String(tab === 'gm'));
      filter.hidden = tab !== 'gm';
      const q = filter.value.trim().toLowerCase();
      list.textContent = '';

      if (tab === 'drum') {
        for (const piece of GM_DRUM_KEYS) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sb-pal-item';
          b.textContent = `${piece.emoji} ${piece.name}`;
          if (current.kind === 'drum' && current.gmKey === piece.gmKey) b.classList.add('on');
          b.addEventListener('click', () => {
            soundPick({ kind: 'drum', gmKey: piece.gmKey },
              (nameInput && nameInput.value) || piece.name);
          });
          list.append(b);
        }
        return;
      }

      const matches = GM_PROGRAMS.filter((p) => !q || p.name.toLowerCase().includes(q));
      let lastFamily = null;
      for (const p of matches) {
        if (!q && p.family !== lastFamily) {
          lastFamily = p.family;
          const fam = FAMILIES.find((f) => f[0] === p.family);
          const h = document.createElement('div');
          h.className = 'sb-pal-family';
          h.textContent = fam ? fam[1] : p.family;
          list.append(h);
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sb-pal-item';
        b.textContent = `${p.emoji} ${p.name}`;
        // a banked (Extras) track must not light up its unbanked GM twin
        if (current.kind !== 'drum' && !current.bank && current.program === p.program) b.classList.add('on');
        b.addEventListener('click', () => {
          soundPick({ kind: 'gm', program: p.program },
            (nameInput && nameInput.value) || p.name);
        });
        list.append(b);
      }
      // Extras: named presets from non-GM banks of the bundled font; the
      // engine reaches them via bank select (CC0/CC32) before the program.
      const exMatches = EXTRA_PROGRAMS.filter((p) => !q || p.name.toLowerCase().includes(q));
      if (exMatches.length) {
        const eh = document.createElement('div');
        eh.className = 'sb-pal-family';
        eh.textContent = '✨ Extras';
        list.append(eh);
        for (const p of exMatches) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sb-pal-item';
          b.textContent = `${p.emoji} ${p.name}`;
          const isCur = current.kind !== 'drum' && current.program === p.program
            && current.bank && current.bank.msb === p.bank.msb
            && (current.bank.lsb || 0) === (p.bank.lsb || 0);
          if (isCur) b.classList.add('on');
          b.addEventListener('click', () => {
            soundPick({ kind: 'gm', program: p.program, bank: { ...p.bank } },
              (nameInput && nameInput.value) || p.name);
          });
          list.append(b);
        }
      }
      if (!matches.length && !exMatches.length) {
        const none = document.createElement('div');
        none.className = 'sb-pal-none';
        none.textContent = 'No matches';
        list.append(none);
      }
    }

    tabDrum.addEventListener('click', () => { tab = 'drum'; renderTab(); });
    tabGm.addEventListener('click', () => { tab = 'gm'; renderTab(); });
    filter.addEventListener('input', renderTab);

    card.append(head, tabs);
    if (nameInput) card.append(nameInput);
    if (scopeLab) card.append(scopeLab);
    card.append(filter, list);

    // Existing-track editing (main passes these; absent in add-track flow):
    // reorder + delete row under the picker.
    if (opts && (opts.onDelete || opts.onMove)) {
      const row = document.createElement('div');
      row.className = 'sb-pal-actions';
      row.style.cssText = 'display:flex;gap:8px;';
      const moveBtn = (label, dir, tip) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sb-pal-item';
        b.textContent = label;
        b.title = tip;
        b.style.cssText = 'flex:1;min-height:44px;border:1px solid var(--sb-border, #2c2c44);';
        const atEdge = dir === -1 ? opts.canUp === false : opts.canDown === false;
        if (atEdge) { b.disabled = true; b.style.opacity = '0.4'; }
        b.addEventListener('click', () => opts.onMove(dir));
        return b;
      };
      if (opts.onMove) {
        row.append(
          moveBtn('↑ Move up', -1, 'Move this track up one row'),
          moveBtn('↓ Move down', 1, 'Move this track down one row'),
        );
      }
      if (opts.onClearSection) {
        const clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'sb-pal-item';
        clr.textContent = 'Clear from section';
        clr.title = 'Remove this instrument from the current section only: clears its notes here and hides the row in this section';
        clr.style.cssText = 'flex:1;min-height:44px;border:1px solid var(--sb-border, #2c2c44);';
        clr.addEventListener('click', () => {
          const o = opts;
          close(); // hides the modal, then the callback runs
          o.onClearSection();
        });
        row.append(clr);
      }
      if (opts.onDelete) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'sb-pal-item';
        del.textContent = '✕ Delete track';
        del.title = 'Remove this track and all of its notes from every section';
        del.style.cssText = 'flex:1;min-height:44px;border:1px solid #e5484d;color:#ff6b6f;';
        del.addEventListener('click', () => {
          const o = opts;
          close(); // no onCancel is passed by main, so this only hides the modal
          o.onDelete();
        });
        row.append(del);
      }
      card.append(row);
    }
    renderTab();
  }

  // ---------- key mode ----------

  function buildKey() {
    const current = (opts && opts.current) || {};
    const title = document.createElement('h2');
    title.className = 'sb-pal-title';
    title.textContent = 'Key & scale';
    card.append(title);

    const keys = document.createElement('div');
    keys.className = 'sb-pal-keys';
    const scales = document.createElement('div');
    scales.className = 'sb-pal-scales';
    let chosenKey = Number.isInteger(current.key) ? current.key : 0;
    let chosenScale = SCALES.includes(current.scale) ? current.scale : 'major';

    function refresh() {
      keys.querySelectorAll('.sb-pal-key').forEach((b, i) => {
        b.classList.toggle('on', i === chosenKey);
      });
      scales.querySelectorAll('.sb-pal-scale').forEach((b) => {
        b.classList.toggle('on', b.dataset.scale === chosenScale);
      });
    }

    KEY_NAMES.forEach((name, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sb-pal-key';
      b.textContent = name;
      b.addEventListener('click', () => { chosenKey = i; refresh(); });
      keys.append(b);
    });
    for (const s of SCALES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sb-pal-scale';
      b.dataset.scale = s;
      b.textContent = s;
      b.addEventListener('click', () => { chosenScale = s; refresh(); });
      scales.append(b);
    }

    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'sb-pal-apply';
    apply.textContent = 'Apply';
    apply.addEventListener('click', () => pick({ key: chosenKey, scale: chosenScale }));

    card.append(keys, scales, apply);
    refresh();
  }

  // ---------- open ----------

  function open(o) {
    opts = o;
    mode = o.mode === 'key' ? 'key' : o.mode === 'track' ? 'track' : 'sound';
    modal.hidden = false;
    card.textContent = '';
    if (mode === 'key') buildKey(); else buildSound();
    escHandler = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', escHandler);
    // anchor near the toolbar button when given
    if (o.anchorEl) {
      const r = o.anchorEl.getBoundingClientRect();
      card.style.transform = 'none';
      card.style.top = `${Math.max(8, r.bottom + 8)}px`;
      card.style.left = `${Math.max(8, Math.min(r.left, (window.innerWidth || 800) - 340))}px`;
    }
  }

  modal.addEventListener('pointerdown', (e) => {
    if (e.target === modal) close();
  });

  function destroy() {
    if (escHandler) document.removeEventListener('keydown', escHandler);
    modal.remove();
  }

  return { open, close, destroy };
}
