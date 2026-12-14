// Purrfect Stack — gameplay slice: state machine, drag-aim-drop, scoring.
import * as CANNON from 'cannon-es';
import { createCat } from './cats.js';

const HOLD_LERP = 12;          // held-cat slide rate (per second)
const HOLD_LIFT = 1.15;        // float above tower top (soft drop)
const X_LIMIT = 3.4;           // drag range
const SETTLE_TIMEOUT = 4;      // seconds before a drop force-settles
const TOPPLE_TIME = 2.5;       // tumbling duration before game over
const PERFECT_DIST = 0.12;
const GOOD_DIST = 0.35;
const STACK_REACH = 0.6;       // 2× cat half-width: farther than this can't touch the tower — no second stack
const BED_MISS_X = 0.95; // off-bed landing = fall = run over (kitten-bed footprint + slack)
const BED_MISS_Z = 0.75;
const PURR_STREAK = 5;         // consecutive settles before the purr starts
const PERFECT_PUNS = ['Purrfect!', 'Fur-tastic!', 'Meow-nificent!', 'Paw-some!', 'Whisker-ific!'];
const GOOD_PUNS = ['Nice!', 'So fluffy!', 'Pawsitively nice!', 'Cute drop!'];

const BEST_KEY = 'purrfect-stack.best';

export function createGameplay({ THREE, physics, bag, hud, audio, rng }) {
  const api = {
    state: 'menu',
    cats: 0,           // kittens stacked (the big HUD number)
    points: 0,         // 2 per cat, +1 bonus per perfect
    best: loadBest(),  // best cat count
    combo: 1,
  };

  const heldGroup = new THREE.Group();
  const landedGroups = new THREE.Group();
  const sceneObjects = { heldGroup, landedGroups };

  let heldCat = null;          // createCat result while held/dropping
  let activeEntry = null;      // physics entry for the cat being dropped
  let landed = [];             // physics entries that landed
  let perfects = 0;
  let streak = 0;              // consecutive settles (purr trigger)
  let settleTimer = 0;
  let toppleTimer = 0;
  let targetX = 0;             // pointer-driven drag target
  let queuedPull = false;       // press landed mid-drop: chain it on landing
  let axisX = 0;                // stack axis x (first landed cat)
  let axisZ = 0;                // stack axis z (first landed cat)
  let gameOverCbs = [];

  const _off = new CANNON.Vec3();

  function loadBest() {
    try {
      return Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function stackTopY() {
    let top = 0;
    for (const entry of landed) {
      top = Math.max(top, entry.cat.group.position.y + entry.cat.height);
    }
    return top;
  }

  function clearBoard() {
    physics.reset();
    landed.length = 0;
    axisX = 0;
    axisZ = 0;
    activeEntry = null;
    if (heldCat) {
      heldGroup.remove(heldCat.group);
      heldCat = null;
    }
    while (landedGroups.children.length) landedGroups.remove(landedGroups.children[0]);
  }

  function spawnCat() {
    bag.playPull();
    audio.playRandomMeow();
    const cat = createCat({ rng, scale: 0.9 + rng() * 0.3 });
    heldCat = cat;
    heldGroup.add(cat.group);
    // Appear at the pointer's x — not last drop's x — so a quick click drops
    // the kitten where you clicked (off the bed side = run over).
    const mouth = bag.holdPoint.clone();
    bag.group.localToWorld(mouth);
    cat.group.position.set(targetX, mouth.y, mouth.z);
    cat.group.rotation.set(0, 0, 0);
    api.state = 'held';
  }

  function start() {
    clearBoard();
    api.cats = 0;
    api.points = 0;
    api.combo = 1;
    perfects = 0;
    streak = 0;
    queuedPull = false;
    hud.setCats(0);
    hud.setPoints(0);
    hud.setCombo(1);
    hud.setBest(api.best);
    audio.stopPurr();
    hud.showScreen('play');
    api.state = 'aiming';
    hud.toast('Press to pull a cat!', 'info');
  }

  function resetToMenu() {
    clearBoard();
    api.state = 'menu';
    api.cats = 0;
    api.points = 0;
    api.combo = 1;
    queuedPull = false;
    hud.setCats(0);
    hud.setPoints(0);
    hud.setCombo(1);
    hud.setBest(api.best);
    audio.stopPurr();
    hud.showScreen('menu');
  }

  function setTargetFromX(worldX) {
    targetX = Math.max(-X_LIMIT, Math.min(X_LIMIT, worldX));
  }

  function pointerDown(x, y) {
    // Aim at the pointer BEFORE pulling, so a bare click never auto-drops
    // a freebie cat in the middle; the kitten arcs out of the bag to your hand.
    if (api.state === 'aiming') {
      setTargetFromX(x);
      return spawnCat();
    }
    // Pressed while a cat is still dropping: queue it so early pulls chain.
    if (api.state === 'dropping' || api.state === 'settling') queuedPull = true;
  }

  function pointerMove(x, y) {
    if (api.state !== 'held') return;
    setTargetFromX(x);
  }

  function pointerUp() {
    if (api.state !== 'held' || !heldCat) return;
    const pos = heldCat.group.position;
    const yaw = (rng() - 0.5) * 0.6;
    const quat = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    heldCat.sploing?.(); // splay paws mid-air so kittens land flat and stack
    activeEntry = physics.addCat(heldCat, { x: pos.x, y: pos.y, z: pos.z }, quat);
    api.state = 'dropping';
    settleTimer = 0;
  }

  function syncEntryToMesh(entry) {
    // Body center = group origin + rotated spec center; invert so the visual
    // origin (bottom-center) tracks the physics body.
    const c = entry.cat.spec.center;
    const q = entry.body.quaternion;
    const off = _off.set(c[0], c[1], c[2]);
    q.vmult(off, off);
    const g = entry.cat.group;
    g.position.set(
      entry.body.position.x - off.x,
      entry.body.position.y - off.y,
      entry.body.position.z - off.z
    );
    g.quaternion.set(q.x, q.y, q.z, q.w);
  }

  function landCat() {
    const entry = activeEntry;
    activeEntry = null;
    entry.body.velocity.setZero();
    entry.body.angularVelocity.setZero();
    syncEntryToMesh(entry);
    entry.cat.squash?.(); // cartoon squash on landing (Art slice provides it)

    // Move the visual from the held container to the landed container.
    heldGroup.remove(entry.cat.group);
    landedGroups.add(entry.cat.group);
    landed.push(entry);
    entry.cat.group.userData.catUpdate = entry.cat.update;
    if (landed.length === 1) {
      axisX = entry.cat.group.position.x;
      axisZ = entry.cat.group.position.z;
    }

    // No second stack: the first cat's spot is the run's axis. A cat that
    // settles off the bed (first drop) or beyond the tower's reach fell —
    // the run is over. This also kills click-spam dropping.
    const gp = entry.cat.group.position;
    const dist = Math.hypot(gp.x - axisX, gp.z - axisZ);
    if (landed.length === 1 && (Math.abs(gp.x) > BED_MISS_X || Math.abs(gp.z) > BED_MISS_Z)) {
      triggerTopple({ reason: 'miss' });
      return;
    }
    if (landed.length > 1 && dist > STACK_REACH) {
      triggerTopple({ reason: 'spread' });
      return;
    }
    streak++;
    if (streak >= PURR_STREAK) audio.startPurr();

    // Score by horizontal distance from the stack axis (first landed cat).
    api.cats = landed.length;
    api.points += 2;
    if (dist < PERFECT_DIST) {
      api.points += 1;
      api.combo += 1;
      perfects += 1;
      hud.toast(PERFECT_PUNS[(rng() * PERFECT_PUNS.length) | 0], 'perfect');
    } else {
      api.combo = 1;
      if (dist < GOOD_DIST) hud.toast(GOOD_PUNS[(rng() * GOOD_PUNS.length) | 0], 'info');
    }
    hud.setCats(api.cats);
    hud.setPoints(api.points);
    hud.setCombo(api.combo);

    api.state = 'aiming';
    if (queuedPull) {
      queuedPull = false;
      spawnCat(); // chained early pull: the queued press gets its cat now
    }
  }

  function triggerTopple(hit) {
    api.state = 'toppling';
    toppleTimer = TOPPLE_TIME;
    if (heldCat) { // a fresh pull in progress returns to the bag
      heldGroup.remove(heldCat.group);
      heldCat = null;
    }
    for (const e of physics.bodies) e.body.wakeUp(); // sleeping tower must fall with the struck cat
    audio.stopPurr();
    audio.play(rng() < 0.5 ? 'meow-begging' : 'meow-d');
    hud.toast('Oh furget!', 'info');
  }

  function endGame() {
    api.state = 'gameover';
    if (heldCat) {
      heldGroup.remove(heldCat.group);
      heldCat = null;
    }
    api.best = Math.max(api.best, api.cats);
    try {
      localStorage.setItem(BEST_KEY, String(api.best));
    } catch { /* private mode — keep session best only */ }
    hud.setBest(api.best);
    hud.setPerfects(perfects);
    hud.showScreen('gameover');
    for (const cb of gameOverCbs) cb({ cats: api.cats, points: api.points, best: api.best, perfects });
  }

  function update(dt, t) {
    switch (api.state) {
      case 'held': {
        if (!heldCat) break;
        const k = Math.min(1, HOLD_LERP * dt);
        const g = heldCat.group;
        g.position.x += (targetX - g.position.x) * k;
        g.position.y += (stackTopY() + HOLD_LIFT - g.position.y) * k;
        g.position.z += (0 - g.position.z) * k;
        g.rotation.z = Math.sin(t * 3) * 0.08; // gentle dangle sway
        heldCat.update?.(dt, t);
        break;
      }
      case 'dropping': {
        physics.step(dt);
        heldCat?.update?.(dt, t); // sploing tween must finish mid-air, not after landing
        if (activeEntry) {
          syncEntryToMesh(activeEntry);
          api.state = 'settling';
        }
        break;
      }
      case 'settling': {
        physics.step(dt);
        heldCat?.update?.(dt, t);
        if (activeEntry) {
          syncEntryToMesh(activeEntry);
          settleTimer += dt;
          if (physics.isSettled(activeEntry) || settleTimer > SETTLE_TIMEOUT) landCat();
        }
        break;
      }
      case 'toppling': {
        // Cats stay as scenery, still tumbling under gravity.
        physics.step(dt);
        for (const entry of landed) syncEntryToMesh(entry);
        toppleTimer -= dt;
        if (toppleTimer <= 0) endGame();
        break;
      }
      default:
        break; // menu / aiming / gameover: frozen scene
    }

    // Idle animation for landed cats (tail sway, breathing, blink).
    if (api.state !== 'menu' && api.state !== 'gameover') {
      for (const child of landedGroups.children) child.userData.catUpdate?.(dt, t);
    }

    // Topple watch: only once at least two cats have settled.
    if (api.state !== 'toppling' && api.state !== 'gameover' && landed.length >= 2) {
      const hit = physics.checkTopple(landed, 0);
      if (hit) triggerTopple(hit);
    }
  }

  function onGameOver(cb) {
    gameOverCbs.push(cb);
  }

  Object.defineProperty(api, 'heldCat', { get: () => heldCat });
  api.sceneObjects = sceneObjects;
  api.stackTopY = stackTopY;
  api.pointerDown = pointerDown;
  api.pointerMove = pointerMove;
  api.pointerUp = pointerUp;
  api.update = update;
  api.start = start;
  api.onGameOver = onGameOver;
  api.resetToMenu = resetToMenu;

  return api;
}