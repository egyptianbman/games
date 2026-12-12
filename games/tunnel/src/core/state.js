import * as THREE from 'three';
import { CONFIG } from '../config.js';

export function createState() {
  return {
    mode: 'menu',
    time: 0,
    runTime: 0,
    dt: 0,

    // Camera eye position, written by main.js each frame. Read by rings.js to
    // fade its flat discs before the camera flies through them.
    camPos: new THREE.Vector3(),

    ship: {
      position: new THREE.Vector3(0, 0, 0),
      forward: new THREE.Vector3(0, 0, -1),
      up: new THREE.Vector3(0, 1, 0),
      right: new THREE.Vector3(1, 0, 0),
      speed: 0,
      roll: 0,
      velocity: new THREE.Vector3(0, 0, 0),
    },

    input: { steerX: 0, steerY: 0, boost: false },

    rings: { active: [], next: null, index: 0 },

    run: {
      score: 0, best: 0, combo: 0, bestCombo: 0,
      shields: CONFIG.run.startShields,
      perfects: 0, passes: 0, clips: 0, misses: 0,
      invulnUntil: 0,
    },
  };
}

// Deliberately narrow: run.best survives (main.js owns it across runs), and
// rings / mode / time / dt / ship pose are somebody else's to reset —
// track.reset() and placeShipAtStart() handle those.
export function resetRun(state) {
  const run = state.run;
  run.score = 0;
  run.combo = 0;
  run.bestCombo = 0;
  run.shields = CONFIG.run.startShields;
  run.perfects = 0;
  run.passes = 0;
  run.clips = 0;
  run.misses = 0;
  run.invulnUntil = 0;

  state.runTime = 0;
  state.ship.speed = 0;
}
