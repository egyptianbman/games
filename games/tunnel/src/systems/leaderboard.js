import { CONFIG } from '../config.js';

// Family leaderboard storage: the top-N runs by score, each with a pilot name.
// Mirrors scoring.js's defensive localStorage pattern — privacy modes and
// embedded webviews can throw on ANY storage access, so every read and write
// degrades to "no board" instead of breaking the game.

// Guarded so this module stays import-safe outside a browser (node unit
// exercises); a missing window means "no storage", never a crash.
function store() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

// Strip anything that could make a family member's name ugly or hostile:
// collapse whitespace runs, cap the length, and fall back to a friendly
// default. Only ever returns a plain short string.
export function sanitizeName(raw) {
  const cleaned = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Pilot';
}

function validEntry(entry) {
  return entry
    && typeof entry === 'object'
    && typeof entry.name === 'string'
    && Number.isFinite(entry.score);
}

export function loadBoard() {
  const ls = store();
  if (!ls) return [];
  try {
    const parsed = JSON.parse(ls.getItem(CONFIG.run.leaderboardKey));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(validEntry)
      .map((e) => ({ name: sanitizeName(e.name), score: Math.round(e.score) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, CONFIG.run.leaderboardSize);
  } catch {
    // Corrupt or absent payload is simply an empty board.
    return [];
  }
}

export function saveBoard(board) {
  const ls = store();
  if (!ls) return;
  try {
    ls.setItem(CONFIG.run.leaderboardKey, JSON.stringify(board));
  } catch {
    // A failed write costs the player their board slot, not the session.
  }
}

export function loadName() {
  const ls = store();
  if (!ls) return '';
  try {
    const raw = ls.getItem(CONFIG.run.nameKey);
    return typeof raw === 'string' ? raw : '';
  } catch {
    return '';
  }
}

export function saveName(name) {
  const ls = store();
  if (!ls) return;
  try {
    ls.setItem(CONFIG.run.nameKey, sanitizeName(name));
  } catch {
    // Same deal as saveBoard: lose the memory, keep the run.
  }
}

// A run qualifies when it beats the last stored score, or fills an empty
// board. A zero-score run never earns a slot — nobody wants 'Pilot 0' next
// to the family's real runs.
export function qualifies(score, board) {
  if (!(score > 0)) return false;
  const size = CONFIG.run.leaderboardSize;
  if (board.length < size) return true;
  return score > board[board.length - 1].score;
}

// Insert into a copy and return the new sorted top-N board. Array#sort is
// stable and the entry joins last, so equal scores keep earlier runs first.
export function insertScore(board, { name, score }) {
  const entry = { name: sanitizeName(name), score: Math.max(0, Math.round(Number(score) || 0)) };
  return board.concat(entry)
    .sort((a, b) => b.score - a.score)
    .slice(0, CONFIG.run.leaderboardSize);
}