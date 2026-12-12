// js/data/scale.js — single authority for display scaling (ARCHITECTURE.md §Scale constants).
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function helioUnits(au)      { return 100 + 80 * au; } // linear: preserves real relative spacing
// Moon display radius (game units): smooth, monotonic in km. Anchored to real moons —
// tiny (Phobos/Deimos/Mimas/Enceladus) ~0.35, medium ~0.45–0.65, Moon ~0.62, Ganymede ~1.3.
export function moonRadius(km)      { return clamp(0.25 + 1.15 * Math.pow(km / 2634, 2.9), 0.25, 1.4); }
// Moon orbit semi-major axis (game units). Mostly LINEAR in km (5e-5 u/km) so relative
// spacing reads true; a steeper slope below 30,000 km keeps tiny inner moons (Phobos/Deimos)
// visibly separated. parentR keeps moons clear of the parent's surface; ringed=true shifts
// the whole system past the ring plane (outer 2.27 × parentR, as rendered in celestial.js)
// with margin for perihelion compression (a × (1−e)) and preserves moon-to-moon gaps.
export function moonUnits(km, parentR = 0, ringed = false) {
  const base = km <= 30000 ? 5.5 + km * 0.00022 : 12.1 + (km - 30000) * 0.00005;
  let floor = parentR + 2.5;
  if (ringed) floor = Math.max(floor, parentR * 2.27 + 4 + (km <= 250000 ? km * 0.0001 : 25 + (km - 250000) * 0.00005));
  return clamp(Math.max(base, floor), 2.5, 400);
}
export function bodyRadiusUnits(b)  { // per-kind display radii, game units
  const T = { sun: 30, gas: 14, ice: 10, rocky: 5, dwarf: 1.6,
              moonBig: 2.4, moon: 1.3, moonlet: 0.5, comet: 0.8, asteroid: 0.6 };
  return T[b.kind] ?? 2;
}