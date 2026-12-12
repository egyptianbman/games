import { CONFIG } from '../config.js';

// Score for one judged ring. `combo` is the streak BEFORE this pass — main.js
// increments the streak after calling us, so the first pass of a run scores 1x.
export function computePassScore(judgement, { speed, combo }) {
  const tier = judgement.tier;
  const pass = CONFIG.pass;

  if (tier === 'clip' || tier === 'miss') {
    // A hull clip / miss is a flat consolation figure: no streak, no speed
    // reward, so the run can never be padded by flying slow and clipping.
    return {
      points: tier === 'clip' ? pass.clipScore : pass.missScore,
      multiplier: 1,
      tier,
      accuracy: judgement.accuracy,
    };
  }

  const accuracy = clamp(judgement.accuracy, 0, 1);
  const streak = combo > 0 ? Math.min(combo, pass.comboMax) : 0;

  // Perfect keeps the quadratic centre bonus, so a dead-centre pass lands on
  // cleanBase + perfectBonus (350) at 1x while the reward still falls off
  // smoothly toward the tier boundary; clean scales cleanBase between a
  // grazing floor and full value. Both are monotonic in accuracy and neither
  // reaches zero for a legal pass.
  const base = tier === 'perfect'
    ? pass.cleanBase + pass.perfectBonus * accuracy * accuracy
    : pass.cleanBase * (pass.cleanFloor + (1 - pass.cleanFloor) * accuracy);

  const multiplier = Math.round((1 + streak * pass.comboStep) * 100) / 100;
  const speedBonus = clamp(speed / pass.speedScoreRef, 1, pass.speedScoreMax);
  const points = Math.max(1, Math.round(base * multiplier * speedBonus));

  return { points, multiplier, tier, accuracy };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Manual grouping: toLocaleString inserts the separator (and the digit style)
// of the browser's locale, which would make the HUD unreadable mid-run.
export function formatScore(n) {
  const value = Math.round(Number(n) || 0);
  const sign = value < 0 ? '-' : '';
  let digits = String(Math.abs(value));
  let grouped = '';
  while (digits.length > 3) {
    grouped = ',' + digits.slice(-3) + grouped;
    digits = digits.slice(0, -3);
  }
  return sign + digits + grouped;
}

export function loadBest() {
  try {
    const raw = window.localStorage.getItem(CONFIG.run.bestKey);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    // Privacy modes and some embedded webviews throw on any localStorage use.
    return 0;
  }
}

export function saveBest(n) {
  try {
    window.localStorage.setItem(CONFIG.run.bestKey, String(Math.round(Number(n) || 0)));
  } catch {
    // A failed write costs the player their high score, not the session.
  }
}