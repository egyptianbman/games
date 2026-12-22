// js/data/scale.js — single authority for display scaling (ARCHITECTURE.md §Scale constants).
// Heliocentric geometry is exact: AU game units per AU, Sun at the origin, no offset.
// Body display radii and moon-orbit distances scale by the geometric multiplier
// m(s) = MAX_EXAG^s via SCALE_STATE.s: 1× (true) at s=0, MAX_EXAG at s=1, uniform for
// every body so size ratios never distort. MAX_EXAG is set by Sun/Mercury geometry below.

const AU_KM = 149597870.7;

export const AU = 80;                                  // game units per AU
export function helioUnits(au) { return AU * au; }     // exact, static

export function bodyRadiusTrue(radiusKm) { return radiusKm / AU_KM * AU; }

export const KIND_EXAG = { sun: 10, gas: 5, ice: 3.5, rocky: 1.7, dwarf: 0.55,
                            moonBig: 0.8, moon: 0.45, moonlet: 0.2, comet: 0.3, asteroid: 0.25 };
export function bodyRadiusExag(kind) { return KIND_EXAG[kind] ?? 2; }

export function exagRatio(b) { return bodyRadiusExag(b.kind) / bodyRadiusTrue(b.radiusKm); }

// Slider max: the largest uniform multiplier that keeps the Sun's display sphere clear of
// every orbit. Binding constraint is Mercury's perihelion (a=0.387 AU, e=0.2056 → 24.6u);
// the Sun's true radius is 0.372u, so contact would be at ~66× — the cap sits at ~0.68 of
// that: limb at ⅔ of the perihelion distance, ~8u of clear gap.
// Uniform cap on the MULTIPLIER (not per-body), so body-to-body ratios stay exact.
export const MAX_EXAG = 45;
export function exagAt(s) { return Math.pow(MAX_EXAG, s); }

// s ∈ [0,1]: 0 = TRUE SCALE (the smallest size), 1 = MAX_EXAG up-scale, geometric between.
// Nothing is ever smaller than true.
export function bodyRadiusAt(b, s) { return bodyRadiusTrue(b.radiusKm) * exagAt(s); }

export function moonOrbitTrue(km) { return km / AU_KM * AU; }

// parentR = the parent's CURRENT display radius at s (main.js passes bodyRadiusAt(parent, s)),
// so the surface-avoidance floor tracks the parent instead of a baked kind constant.
export function moonOrbitAt(km, parentR, ringed, s) {
  return Math.max(moonOrbitTrue(km) * exagAt(s), parentR * 1.1 + 0.01);
}

// JWST stand-off past Earth (game units): geometric interp 0.8 (true-ish) → 10 (exaggerated).
export function jwstOffsetUnits(s) { return 0.8 * Math.pow(10 / 0.8, s); }

// Collision stand-off: just past the surface (hull rides with the camera, so no
// ship-size term here — a big margin would out-push the autopilot park distance).
// No absolute floor: stand-off is purely 1.05×r so tiny true-scale bodies stay
// approachable right down to the surface (the old floors walled off close views).
export function collisionMarginAt(b, s) { return bodyRadiusAt(b, s) * 1.05; }

// Render-only visual floor: keeps tiny true-scale bodies at ~3 px on screen
// (matches the pick-proxy floor so what you click is what you see).
export function visFloorUnits(camDist) { return camDist * 0.004; }
// Hull world size: a true-scale speck at accurate (2e-4 u, ~1/17 of Earth's radius —
// at s=0 the ship is physically invisible in chase view, as reality demands) up to
// 0.02 u at max (≈2% of Jupiter's, ≈18% of Earth's display radius at 33×) so planets
// dominate the hull at the top of the slider. Geometric between; the playability knob.
// ship.js divides by the 2.6u native hull model size, so it adapts automatically.
export function shipScale(s) { return 2e-4 * Math.pow(100, s); }

export const SCALE_STATE = { s: 0 };
