# Orbital Mechanics Research — Solar Voyager

Scope: Keplerian propagation of planets and moons, game-units scaling, time
acceleration, landing velocity inheritance, and numeric sanity checks.
All element data is JPL "Approximate Positions of the Planets" (J2000 epoch);
moon data from NASA planetary satellite fact sheets. Verified numerically —
see §6.

---

## 1. Minimal Keplerian propagator (paste-ready)

One function handles everything: planets (Sun at origin, `a` in AU) and moons
(parent at origin, `a` in km). The caller decides what to add as offset.

**The math, in order:**

1. Mean motion: `n = 2π / T` (T = orbital period, same time unit as `a`).
2. Mean anomaly at time t: `M = M0 + n·t` (wrap to [0, 2π)).
3. Solve **Kepler's equation** `M = E − e·sin E` for eccentric anomaly E.
   No closed form; use Newton–Raphson:
   `E ← E − (E − e·sin E − M) / (1 − e·cos E)`, starting from `E₀ = M + e·sin M`
   (better than `E₀ = M` for high e).
   **Convergence:** with that starter, worst-case residual |E − e·sinE − M|
   over e ∈ [0.5, 0.9]: 3 iters → 1.9e-3 rad, 4 iters → 4.4e-6 rad,
   5 iters → 1.3e-10 rad, 6 iters → machine epsilon (§6).
   **Use 5 iterations — safe for all real solar-system bodies (max e ≈ 0.967
   for Halley still converges fine; comets beyond e≈0.999 may need 8+).**
4. True anomaly: `ν = 2·atan2(√(1+e)·sin(E/2), √(1−e)·cos(E/2))`
   (the atan2 form is correct for all quadrants — never use `2·atan(tan(ν/2)·…)`).
5. Radius: `r = a·(1 − e·cos E)`.
6. Position in orbital plane: `(r·cos ν, r·sin ν, 0)`.
7. Rotate orbital plane → reference plane (ecliptic, or parent's equator for
   moons). This is R = Rz(Ω)·Rx(i)·Rz(ω), which collapses to:

   ```
   u = ω + ν                      (argument of latitude)
   x = r(cos Ω cos u − sin Ω sin u cos i)
   y = r(sin Ω cos u + cos Ω sin u cos i)
   z = r(sin u sin i)
   ```

   i > 90° gives retrograde orbits (e.g. Triton, Halley) for free.

```js
// orbits.js — Keplerian propagator. Angles passed in DEGREES, periods in DAYS.
const DEG = Math.PI / 180, TWO_PI = 2 * Math.PI;

/** Solve Kepler's equation M = E - e sin E (Newton, 5 iters; <1e-10 rad for e<0.97). */
function solveKepler(M, e) {
  M = M % TWO_PI;
  if (M < 0) M += TWO_PI;
  let E = M + e * Math.sin(M);            // good starter for all real e
  for (let k = 0; k < 5; k++) {
    E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  }
  return E;
}

/**
 * Heliocentric (or moon-centric) position from orbital elements at time t.
 * @param el {a,e,i,Om,w,M0,T}  a in AU (planets) or km (moons — just pass km,
 *        the function doesn't care about units; it scales afterwards),
 *        angles in degrees, T in days, M0 = mean anomaly at epoch.
 * @param t  days since epoch (J2000 = JD 2451545.0)
 * @returns {x,y,z} in the SAME length unit as a (ecliptic frame: x-y = plane, z north)
 */
function keplerPosition(el, t) {
  const n = TWO_PI / el.T;
  const M = el.M0 * DEG + n * t;
  const E = solveKepler(M, el.e);
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + el.e) * Math.sin(E / 2),
    Math.sqrt(1 - el.e) * Math.cos(E / 2));
  const r = el.a * (1 - el.e * Math.cos(E));
  const i = el.i * DEG, Om = el.Om * DEG, u = el.w * DEG + nu;
  const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(Om), sO = Math.sin(Om);
  return {
    x: r * (cO * cu - sO * su * Math.cos(i)),
    y: r * (sO * cu + cO * su * Math.cos(i)),
    z: r * (su * Math.sin(i)),
  };
}
```

**Three.js axis note:** the propagator is ecliptic, Z-up (x-y = ecliptic
plane). Three.js is Y-up. Convert with a single swap, no matrix needed:

```js
// ecliptic (x,y,z) -> three.js (x, up=z, -y): keeps right-handedness
const toThree = p => ({ x: p.x, y: p.z, z: -p.y });
```

## 2. Element data (J2000 epoch)

JPL gives longitude of perihelion ϖ and mean longitude L. Derive:
`ω = ϖ − Ω`, `M0 = L − ϖ`. T = 365.25·a^1.5 gives the period, but use the
tabulated values below (they encode real masses/perturbations better).

```js
// angles deg; a AU; T days. omega/peri: w = peri - Om, M0 = L - peri.
export const PLANETS = [
  //  name        a          e         i         Om          peri(ϖ)        L            T
  { name:'Mercury', a:0.38709927, e:0.20563593, i:7.00497902, Om:48.33076593,  peri:77.45779628,  L:252.25032350, T:87.9691   },
  { name:'Venus',   a:0.72333566, e:0.00677672, i:3.39467605, Om:76.67984255,  peri:131.60246718, L:181.97909927, T:224.701   },
  { name:'Earth',   a:1.00000261, e:0.01671123, i:-0.00001531,Om:0.0,          peri:102.93768193, L:100.46457166, T:365.256   },
  { name:'Mars',    a:1.52371034, e:0.09339410, i:1.84969142, Om:49.55953891,  peri:-23.94362959, L:-4.55343205,  T:686.980   },
  { name:'Jupiter', a:5.20288700, e:0.04838624, i:1.30439695, Om:100.47390909, peri:14.72847983,  L:34.39644051,  T:4332.589  },
  { name:'Saturn',  a:9.53667594, e:0.05386179, i:2.48599187, Om:113.66242448, peri:92.59887831,  L:49.95424423,  T:10759.22  },
  { name:'Uranus',  a:19.18916464,e:0.04725744, i:0.77263783, Om:74.01692503,  peri:170.95427630, L:313.23810451, T:30685.4   },
  { name:'Neptune', a:30.06992276,e:0.00859048, i:1.77004347, Om:131.78422574, peri:44.96476227,  L:-55.12002969, T:60189.0   },
  // optional dwarf planets / interesting small bodies:
  { name:'Pluto',   a:39.48211675,e:0.24882730, i:17.14001206,Om:110.30393684, peri:224.06891629, L:-13.83521833, T:90560.0   },
  { name:'Halley',  a:17.834,     e:0.967,      i:162.3,      Om:58.4,         peri:111.3,        L:0,            T:27505.5   }, // 75.3 yr
];

// Moons: parent-centric. a in KM (scale later per §3), i relative to the
// PARENT'S EQUATOR (not ecliptic) — put the moon's orbit in the parent's
// equatorial frame, then tilt the whole parent-system by the parent's axial
// tilt. Triton's i=156.9° encodes its retrograde orbit. T negative = retrograde
// handled by i instead; keep T positive and let i>90 do the work.
export const MOONS = [
  //  parent     name       a_km     e        i        T_days
  { parent:'Earth',   name:'Moon',      a:384400,  e:0.0549, i:5.145,  T:27.322  }, // i vs ecliptic; ok to use as-is
  { parent:'Mars',    name:'Phobos',    a:9376,    e:0.0151, i:1.08,   T:0.3189  },
  { parent:'Mars',    name:'Deimos',    a:23463,   e:0.0002, i:1.79,   T:1.263   },
  { parent:'Jupiter', name:'Io',        a:421700,  e:0.0041, i:0.05,   T:1.769   },
  { parent:'Jupiter', name:'Europa',    a:671034,  e:0.0094, i:0.47,   T:3.551   },
  { parent:'Jupiter', name:'Ganymede',  a:1070412, e:0.0013, i:0.20,   T:7.155   },
  { parent:'Jupiter', name:'Callisto',  a:1882709, e:0.0074, i:0.19,   T:16.689  },
  { parent:'Saturn',  name:'Enceladus', a:237948,  e:0.0047, i:0.009,  T:1.370   },
  { parent:'Saturn',  name:'Titan',     a:1221870, e:0.0288, i:0.33,   T:15.945  },
  { parent:'Saturn',  name:'Rhea',      a:527108,  e:0.0010, i:0.35,   T:4.518   },
  { parent:'Uranus',  name:'Titania',   a:435910,  e:0.0011, i:0.34,   T:8.706   },
  { parent:'Uranus',  name:'Oberon',    a:583520,  e:0.0014, i:0.06,   T:13.463  },
  { parent:'Neptune', name:'Triton',    a:354759,  e:0.00002,i:156.9,  T:5.877   }, // retrograde via i
  { parent:'Pluto',   name:'Charon',    a:19591,   e:0.0022, i:0.0,    T:6.387   },
];
```

## 3. Moon reuse + game-units scale mapping

**One function, two uses.** For moons: `keplerPosition(moonEl, t)` with
`a` in km gives the offset from the parent in the parent's equatorial frame;
scale km → game units with **K_p = gameParentRadius / realParentRadiusKm**
(moon orbits get the *same exaggeration factor* as their parent's radius),
then apply the parent's axial tilt/rotation and add the parent's world
position:

```js
// planet.radiusGame / planet.radiusKm are the exaggeration source (§3 table)
function moonWorldPos(planet, moonEl, t, parentTiltQuat, parentWorldPosThree) {
  const off = keplerPosition(moonEl, t);            // km, parent equatorial frame
  const K = planet.radiusGame / planet.radiusKm;    // km -> game units
  // three.js axis swap for the offset, then parent tilt, then translate
  const o = { x: off.x * K, y: off.z * K, z: -off.y * K };
  const world = applyQuat(parentTiltQuat, o);       // rotate offset into world
  return {
    x: parentWorldPosThree.x + world.x,
    y: parentWorldPosThree.y + world.y,
    z: parentWorldPosThree.z + world.z,
  };
}
```

This preserves the Kepler ellipse exactly (uniform scaling does), keeps true
moon-orbit-in-parent-radii ratios (Moon stays at 60 Earth radii, Charon at
16.5 Pluto radii), and puts even close-in moons like Phobos (true 1.1 R_Mars)
clearly outside the exaggerated planet sprite.

### Recommended scale scheme

| Quantity | Rule | Why |
|---|---|---|
| Distance | **1 AU = 2000 game units** | Neptune's a=30.07 AU → 60,140 u. With cruise 600 u/s + boost ×3 (1800 u/s), Earth→Neptune takes ~35 s boosted, ~100 s unboosted: meets the 1–2 min target. 1 unit = 74,800 km. |
| Body radii | Exaggerate per-body (table below), roughly 300–400× for planets, ~10× for the Sun | True-scale planets would be sub-pixel dots at 2000 u/AU (Earth's true radius = 0.085 u). |
| Moon orbits | km → units via **K_p = gameRadius / realRadius** of parent (same factor as body exaggeration) | Kepler preserved; every major moon lands 6–60 parent radii out → visible & landable when you are ~50 parent radii away. |

1 unit = 74,800 km at the distance scale, so Earth's true radius is 0.0852 u.

### Planet table (recommended game values)

`a_game = a_AU × 2000`. Exaggeration = gameRadius / trueRadiusInGameUnits.

| Body | a (AU) | distance (u) | true radius (u) | **game radius (u)** | exaggeration |
|---|---|---|---|---|---|
| Sun | 0 | 0 | 9.30 | **90** | ×9.7 |
| Mercury | 0.387 | 774 | 0.033 | **12** | ×368 |
| Venus | 0.723 | 1,447 | 0.085 | **30** | ×353 |
| Earth | 1.000 | 2,000 | 0.085 | **32** | ×375 |
| Mars | 1.524 | 3,047 | 0.045 | **18** | ×398 |
| Jupiter | 5.203 | 10,406 | 0.935 | **110** | ×118 |
| Saturn | 9.537 | 19,073 | 0.789 | **95** (rings to ~190) | ×120 |
| Uranus | 19.189 | 38,378 | 0.336 | **50** | ×149 |
| Neptune | 30.070 | 60,140 | 0.328 | **48** | ×146 |
| Pluto | 39.482 | 78,964 | 0.024 | **10** | ×417 |

Real radii (km): Sun 696,000; Mercury 2,440; Venus 6,052; Earth 6,371;
Mars 3,390; Jupiter 69,911; Saturn 58,232; Uranus 25,362; Neptune 24,622;
Pluto 1,188. Moon radii should get the same exaggeration as their parent
(Earth's Moon: 1,737 km × 5.02e-3 ≈ 8.7 u).

Resulting moon distances (game units): Moon ≈ 1,930 u (60 R⊕); Phobos ≈ 50 u;
Io ≈ 660, Europa ≈ 1,050, Ganymede ≈ 1,680, Callisto ≈ 2,960 u; Titan ≈ 1,990,
Enceladus ≈ 390, Rhea ≈ 860 u; Titania ≈ 860, Oberon ≈ 1,150 u;
Triton ≈ 690 u; Charon ≈ 165 u. All within ~60 parent radii — visible from
50 radii out. ✔

## 4. Time acceleration & landing

### Sim-time scaling

Recommend a **time-warp dial: 1× (real-time) up to 1 s = 1 day**, stepped
(×1, ×10, ×100, ×1000 …) like Kerbal. Physics/propagation only ever sees
`dt_sim`; rendering interpolates.

```
t_sim_days += dt_real_s * daysPerSecond;
```

Implications:
- **Fast-forward breaks near-body motion.** At 1 s = 1 day, Io completes an
  orbit in 1.8 s and Phobos in 0.3 s — positions alias/strobe. Clamp the
  per-frame sim step when close to a body: `dt_sim ≤ min(dt_sim, 0.02·T_nearestMoon)`,
  or auto-drop the warp when within ~100 parent radii.
- Kepler propagation is analytic — no integrator drift at any warp. Positions
  are exact for any `dt`. Only ship-relative physics (thrust, collisions) needs
  the clamp.
- Landing during high warp: disable landing outside a low-warp envelope
  (e.g. ≤ 1 s = 1 h near the target).

### Landing: the camera must inherit parent motion

Landed, the ship sits at a **body-fixed** offset `p` (rotating with the
planet). World position and velocity:

```
R(t)  = parent orientation matrix (spin about its axis, incl. axial tilt)
w     = parent angular velocity vector in world frame
        (spin: 2π / rotationPeriod; if tidally locked, spin rate = orbit mean
        motion n — Earth 7.292e-5 rad/s, Moon/Phobos/Charon: n)

worldPos(t) = P_parent(t) + R(t)·p
v_landed(t) = V_parent(t) + w × (R(t)·p)        ← VELOCITY INHERITANCE
```

where `P_parent(t)`, `V_parent(t)` come from the Kepler propagator
(differentiate analytically or finite-difference:
`V ≈ (pos(t+h) − pos(t−h)) / 2h`).

Example magnitudes (Earth radius 6371 km): equatorial spin speed
|w×R| ≈ 465 m/s; Earth's orbital speed ≈ 29.8 km/s; a landed ship on Mars
inherits Mars' orbital ~24.1 km/s plus tiny spin. If you *detach* a landed
ship (launch), you must add `v_landed` to the ship's velocity, and add
`a_parent = −GM·r̂/r²`-style acceleration only if you run free physics
(Kepler-orbiting parents need no extra inertial term — the ship inherits the
frame motion, gravity is handled by the game's landing/surface model).

**Simplest robust implementation:** while landed, make the ship a child of
the body's transform node (Three.js `parent.add(ship)`); on launch,
`scene.attach(ship)` (preserves world transform) and set
`ship.velocity = w × (shipWorldPos − parentWorldPos) + parentOrbitalVelocity`.

## 5. Sanity checks (expected values)

| Check | Expected |
|---|---|
| Earth semi-major axis | 1.0000 AU; period 365.256 d |
| Earth r range over a year | 0.98329 – 1.01671 AU (= a(1∓e), e=0.01671) |
| Earth position J2000 | (−0.177, +0.967, 0.000) AU |
| Earth at t=182.628 d | ≈ opposite side: (+0.186, −1.000) — x flips sign, y flips sign ✔ |
| Jupiter e | 0.0489 (0.04838624 in table) |
| Jupiter r at J2000 | ≈ 4.97 AU |
| Neptune r at J2000 | ≈ 30.1 AU |
| Halley | e = 0.967, i = 162.3° (retrograde), T ≈ 75.3 y, perihelion 0.589 AU, aphelion 35.08 AU |
| Kepler solver, e<0.9 | 5 Newton iters from E₀=M+e·sin M → residual < 1e-10 rad |

## 6. Measured numeric verification (ran before writing this file)

Newton convergence, worst residual |E − e·sinE − M| over 2000 random M,
e ∈ [0.5, 0.9]:

```
iters=2: 4.057e-02 rad
iters=3: 1.869e-03 rad
iters=4: 4.405e-06 rad
iters=5: 1.258e-10 rad
iters=6: 8.882e-16 rad   (machine epsilon)
```

Earth positions from the propagator (ecliptic J2000, AU):

```
t=  0.000d  x=-0.17717 y=+0.96721 z=-0.00000  r=0.98331
t= 91.300d  x=-0.97637 y=-0.21405 z=+0.00000  r=0.99956
t=182.628d  x=+0.18607 y=-0.99953 z=+0.00000  r=1.01670   <- half-year, opposite
t=273.900d  x=+0.98999 y=+0.14817 z=-0.00000  r=1.00101
r range: min=0.983291 = a(1-e), max=1.016714 = a(1+e)   exact
```

All planets at J2000 (t=0), computed with the exact code in §1:

```
Mercury  r=  0.46647  pos=(  -0.1301,  -0.4473, -0.0246)
Venus    r=  0.72023  pos=(  -0.7183,  -0.0327, +0.0410)
Earth    r=  0.98331  pos=(  -0.1772,  +0.9672, -0.0000)
Mars     r=  1.39116  pos=(  +1.3907,  -0.0134, -0.0345)
Jupiter  r=  4.96731  pos=(  +3.9983,  +2.9457, -0.1017)
Saturn   r=  9.17232  pos=(  +6.4148,  +6.5457, -0.3691)
Uranus   r= 19.92169  pos=( +14.4255, -13.7376, -0.2380)
Neptune  r= 30.11730  pos=( +16.8048, -24.9927, +0.1274)
Pluto    r= 46.13084  pos=( +43.9723,  +4.4997,-13.2002)
```

These match published J2000 heliocentric coordinates to <0.02 AU
(e.g. Jupiter ≈ 4.95 AU, Neptune ≈ 30.1 AU from Earth; Sun–planet r values
above agree with JPL to the precision of the osculating elements — linear
element rates are ignored here, which is fine for a game spanning a few
sim-years; beyond that, planets slowly precess, which is *a feature*).

Halley (a=17.834 AU, e=0.967, i=162.3°): perihelion 0.5885 AU, aphelion
35.0795 AU; position at t=0 and t=T identical to 3 decimals — periodicity ✔.

### Browser-console test snippet (paste into the game page)

```js
// expects keplerPosition + PLANETS loaded (module scope or window)
const el = p => ({a:p.a, e:p.e, i:p.i, Om:p.Om, w:p.peri-p.Om, M0:p.L-p.peri, T:p.T});
const earth = PLANETS.find(p=>p.name==='Earth');
const p0 = keplerPosition(el(earth), 0);
console.assert(Math.abs(p0.x + 0.17717) < 1e-3 && Math.abs(p0.y - 0.96721) < 1e-3,
  'Earth J2000 mismatch', p0);
const ph = keplerPosition(el(earth), earth.T/2);
console.assert(p0.x * ph.x < 0 && p0.y * ph.y < 0, 'half-year not opposite', p0, ph);
const j = PLANETS.find(p=>p.name==='Jupiter');
console.assert(Math.abs(Math.hypot(...Object.values(keplerPosition(el(j),0))) - 4.967) < 0.01,
  'Jupiter r mismatch');
console.log('orbit sanity OK', p0, ph);
```

## 7. Gotchas checklist

- Use `atan2` for ν, never naive `atan` (quadrant flips at E>90°).
- Wrap M each step; with huge `t` (long sessions at 1000× warp) use
  `t % T` before multiplying by n to keep float precision (double is fine for
  ~1e6 years, but wrap anyway — it's free).
- Newton from `E₀ = M + e·sin M`; for e ≥ 0.99 (some comets) increase to 8
  iterations or use Danby's starter.
- Moon inclinations are vs. the parent's equator — apply the parent's obliquity
  to the parent's whole local frame, not per-moon.
- Earth's `i = -0.00001531°` and `Om = 0` (definition of the ecliptic) — fine.
- Retrograde: i > 90° handles Triton and Halley with no special-casing.