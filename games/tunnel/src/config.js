// Single source of truth for every tunable in the game.
// Systems MUST read from here instead of hardcoding magic numbers.

export const CONFIG = Object.freeze({
  // ---- rendering ----
  render: Object.freeze({
    maxPixelRatio: 1.5,
    clearColor: 0x03030a,
    fogColor: 0x03030a,
    fogNear: 260,
    fogFar: 1500,
    antialias: true,
  }),

  bloom: Object.freeze({
    enabled: true,
    strength: 0.4,
    radius: 0.35,
    threshold: 0.55,
  }),

  // ---- camera ----
  camera: Object.freeze({
    fovBase: 62,
    fovMax: 88,
    near: 0.5,
    far: 4000,
    followDistance: 26,     // behind the ship
    followHeight: 7,        // above the ship
    lookAhead: 90,          // how far ahead of the ship to aim
    positionLerp: 6.0,      // per-second exponential smoothing factor
    lookLerp: 8.0,
    rollFactor: 0.35,       // how much ship roll tilts the camera
    shakeDecay: 3.2,
    shakeAmp: 2.4,          // world-unit offset at trauma = 1
    shakeOnClip: 0.55,
    shakeOnMiss: 1.0,
  }),

  // ---- flight model ----
  ship: Object.freeze({
    baseSpeed: 150,         // world units / second
    maxSpeed: 420,
    boostMultiplier: 1.75,
    accelerate: 26,         // units/s^2 ramp toward target speed
    decelerate: 90,
    hitSpeedFloor: 70,      // speed after losing a shield
    turnRate: 1.55,         // radians / second at full steer deflection
    steerResponse: 7.0,     // how fast steer input reaches full deflection
    steerDeadZone: 0,      // no dead band: response is linear from exact centre
    mouseSensitivity: 1.9,  // screen-fraction deflection per full screen travel
    keySensitivity: 1.0,
    autoLevel: 0.55,        // strength of gentle roll-to-level assist
    assistStrength: 0.10,  // light nudge toward the ring, not autopilot (0 = off)
    assistConeDeg: 22,      // only assist when the ring is roughly ahead
    assistRange: 1400,      // ignore rings farther than this
    maxRollDeg: 55,         // visual bank angle at full lateral steer (ship mesh only)
    radius: 3.2,            // collision radius used for ring clearance maths
    startOffsetBack: 420,   // how far behind the first ring the ship starts
  }),

  // ---- track / rings ----
  track: Object.freeze({
    ringCount: 46,          // rings kept alive in the pool window
    firstRingDistance: 700, // distance from origin to ring 0
    spacingMin: 240,
    spacingMax: 420,
    radiusMin: 26,
    radiusMax: 54,
    maxTurnPerRingDeg: 40,  // heading change limit per ring
    turnSmoothness: 0.7,   // 0..1 blending of curvature between rings
    verticalBias: 0.55,     // how much of the turn may be vertical vs horizontal
    difficultyRamp: 0.0023, // per second: shrinks spacing / grows turn; t=1 at ~4 min
    difficultyMax: 0.55,    // cap on ramp factor
    recycleBehind: 6,       // rings this far behind before recycling
  }),

  // ---- ring pass tiers ----
  pass: Object.freeze({
    perfectFraction: 0.30,  // r <= radius * this  => PERFECT
    perfectBonus: 250,
    cleanBase: 100,
    clipScore: 25,          // hull touched the ring band
    missScore: 0,
    cleanFloor: 0.25,       // a grazing clean pass still pays this fraction of cleanBase
    comboStep: 0.10,        // +10% per consecutive clean pass
    comboMax: 20,           // multiplier caps at 1 + 20*0.10 = 3.0x
    speedScoreRef: 150,     // speed used as the 1.0x reference for speed bonus
    speedScoreMax: 2.5,
  }),

  // ---- soft-lock prevention (systems/judge.js) ----
  judge: Object.freeze({
    safetyRangeFactor: 12,   // * ring.radius, how far ahead counts as "gone past"
    safetyRangeOffset: 400,  // world units added on top, covers small rings
  }),

  // ---- run rules ----
  run: Object.freeze({
    startShields: 3,
    maxShields: 3,
    invulnTime: 1.3,        // seconds of mercy after a hit
    clipSlowdown: 0.55,     // speed multiplier applied after a clip
    missSlowdown: 0.40,
    bestKey: 'ringrunner.best.v1',
    leaderboardKey: 'ringrunner.leaderboard.v1',
    nameKey: 'ringrunner.name.v1',
    leaderboardSize: 5,
  }),

  // ---- hud ----
  hud: Object.freeze({
    toastDuration: 1.6,     // seconds a toast stays visible
    comboHotMin: 1.2,       // multiplier at or above which the combo stat lights up
    comboHotHold: 2.0,      // seconds the lit state lingers after the last hot combo
    speedBarLerp: 14,       // per-second smoothing of the velocity bar driven by update()
  }),

  // ---- effects ----
  effects: Object.freeze({
    speedLines: Object.freeze({
      count: 420,
      radiusMin: 18,
      radiusMax: 120,
      lengthMin: 6,
      lengthMax: 90,
      minSpeed: 120,        // below this speed, lines are invisible
      color: 0x9fd8ff,
    }),
    passBurst: Object.freeze({
      lifetime: 0.55,
      expand: 1.7,          // burst radius = ring radius * this
      color: 0x7fffd4,
      perfectColor: 0xffe066,
    }),
    crash: Object.freeze({
      particleCount: 90,
      lifetime: 1.1,
      color: 0xff5544,
      flashColor: '#ff3322',
      flashOpacity: 0.45,
    }),
    starfield: Object.freeze({
      count: 2600,
      radius: 2400,
      sizeMin: 0.7,
      sizeMax: 2.6,
    }),
    nebula: Object.freeze({
      spriteCount: 26,
      radius: 2000,
      scaleMin: 500,
      scaleMax: 1500,
    }),
  }),

  // ---- audio (procedural, no asset files) ----
  audio: Object.freeze({
    enabled: true,
    masterVolume: 0.55,
    maxVoices: 6,           // concurrent one-shot voices; extra blips are dropped, not stacked
    engine: Object.freeze({
      baseFreq: 104,        // triangle fundamental; an octave up from the old saw
      freqPerSpeed: 0.62,   // Hz added per unit of speed
      boostFreq: 34,
      detuneCents: 9,       // spread between the two body triangles
      shimmerRatio: 3.0,    // high sine partial as a multiple of the fundamental
      shimmerGain: 0.16,
      filterBase: 780,      // open enough to stay smooth, not a growl
      filterPerSpeed: 5.5,
      gain: 0.18,        // was 0.30; ship voice pulled back ~40%
    }),
    pass: Object.freeze({
      baseFreq: 660,
      perfectFreq: 990,
      clipFreq: 150,
      duration: 0.22,
      gain: 0.30,
    }),
    crash: Object.freeze({
      duration: 0.7,
      gain: 0.5,
      noiseLevel: 0.8,
      filterStart: 2600,    // lowpass sweep start, Hz
      filterEnd: 170,       // lowpass sweep end, Hz — the burst dies into a rumble
    }),
  }),
});

// Speeds the player can actually reach. The velocity bar and engine glow must
// scale against the boosted ceiling (baseSpeed * boostMultiplier), not the raw
// maxSpeed cap — otherwise they can never fill and boost feels unrewarding.
// Derived from CONFIG rather than hand-copied so the two can never drift.
export const SHIP_DERIVED = Object.freeze({
  boostMax: Math.min(CONFIG.ship.maxSpeed, CONFIG.ship.baseSpeed * CONFIG.ship.boostMultiplier),
});