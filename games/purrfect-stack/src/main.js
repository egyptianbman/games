// Purrfect Stack — integration glue: renderer, world assembly, input, loop.
// Wires: bedroom scene + magic bag (Art) with physics/gameplay/audio/hud
// (Mechanics). Module contracts: docs/specs/2026-12-12-purrfect-stack-plan.md
import * as THREE from 'three';
import { createScene } from './scene.js';
import { createMagicBag } from './bag.js';
import { createPhysics } from './physics.js';
import { createGameplay } from './gameplay.js';
import { createHud } from './hud.js';
import { createAudio } from './audio.js';
import { createRng } from './cats.js';

/* ---------- renderer ---------- */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

/* ---------- world ---------- */
const scene = new THREE.Scene();
const VARIANTS = ['bedroom', 'park', 'backyard', 'space', 'moon', 'spaceship'];
let variantIdx = 0;
let bedroom = createScene({ THREE, variant: VARIANTS[variantIdx] });
scene.fog = bedroom.fog;
scene.add(bedroom.group);
scene.background = bedroom.background ?? new THREE.Color(0xfdf3e3);

/* The bed travels: each new run plays in the next scene of the list. */
function rotateScene() {
  scene.remove(bedroom.group);
  disposeGroup(bedroom.group);
  // random next scene — never the same one twice in a row
  variantIdx = (variantIdx + 1 + Math.floor(Math.random() * (VARIANTS.length - 1))) % VARIANTS.length;
  bedroom = createScene({ THREE, variant: VARIANTS[variantIdx] });
  scene.fog = bedroom.fog;
  scene.add(bedroom.group);
  scene.background = bedroom.background ?? new THREE.Color(0xfdf3e3);
  cameraRig = bedroom.cameraRig;
  cameraRig.resize(window.innerWidth, window.innerHeight);
}
function disposeGroup(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) m[k].dispose();
      m.dispose();
    }
  });
}

const bag = createMagicBag({ THREE });
bag.group.position.set(-2.6, 0.5, 0.3);
bag.group.rotation.y = 0.5; // face the stack a little
scene.add(bag.group);

let cameraRig = bedroom.cameraRig;

/* The bag is the only pull handle: press the bag itself to pull a kitten. */
const raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
function hitsBag(x, y) {
  _ndc.set(
    (x / Math.max(1, window.innerWidth)) * 2 - 1,
    -(y / Math.max(1, window.innerHeight)) * 2 + 1
  );
  raycaster.setFromCamera(_ndc, cameraRig.camera);
  return raycaster.intersectObject(bag.hitProxy, false).length > 0;
}

/* ---------- systems ---------- */
const physics = createPhysics();
const hud = createHud();
const audio = createAudio();
const gameplay = createGameplay({
  THREE,
  physics,
  bag,
  hud,
  audio,
  rng: createRng(((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)),
});
scene.add(gameplay.sceneObjects.heldGroup, gameplay.sceneObjects.landedGroups);
window.__pf = { gameplay, bag, physics, scene, get cameraRig() { return cameraRig; } }; // debug/verification handle

/* ---------- HUD wiring ---------- */
hud.setBest(gameplay.best);
hud.setMutedIcon(audio.muted);

const beginRun = () => {
  audio.unlock();
  rotateScene();
  gameplay.start();
};
hud.onStart(beginRun);
hud.onRestart(beginRun);
hud.onMuteToggle(() => {
  audio.unlock();
  hud.setMutedIcon(audio.toggleMute());
});

/* ---------- input (pointer events unify mouse + touch) ---------- */
const UI_SELECTOR = 'button, .panel, a, select, input';
let unlocked = false;
function unlockAudio() {
  if (!unlocked) {
    unlocked = true;
    audio.unlock();
  }
}

/* Pointer → world x on the play plane (z=0), so aim matches what's under the cursor. */
function worldXAtPointer(x, y) {
  _ndc.set(
    (x / Math.max(1, window.innerWidth)) * 2 - 1,
    -(y / Math.max(1, window.innerHeight)) * 2 + 1
  );
  raycaster.setFromCamera(_ndc, cameraRig.camera);
  const o = raycaster.ray.origin;
  const d = raycaster.ray.direction;
  if (Math.abs(d.z) < 1e-6) return 0;
  return o.x + d.x * (-o.z / d.z);
}

window.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (e.target.closest(UI_SELECTOR)) return; // don't drop cats on UI presses
  if (hitsBag(e.clientX, e.clientY)) gameplay.pointerDown(worldXAtPointer(e.clientX, e.clientY), e.clientY);
});
window.addEventListener('pointermove', (e) => {
  const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
  const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  cameraRig.setParallax(nx, -ny);
  gameplay.pointerMove(worldXAtPointer(e.clientX, e.clientY), e.clientY);
  const hover = gameplay.state === 'aiming' && hitsBag(e.clientX, e.clientY);
  bag.setHover(hover);
  canvas.style.cursor = hover ? 'grab' : '';
});
window.addEventListener('pointerup', (e) => {
  if (e.target.closest(UI_SELECTOR)) return;
  gameplay.pointerUp();
});
window.addEventListener('pointercancel', () => gameplay.pointerUp());

canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // no long-press menu on touch

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'm') {
    unlockAudio();
    hud.setMutedIcon(audio.toggleMute());
  } else if (k === 'r' && gameplay.state !== 'menu') {
    beginRun();
  }
});

/* ---------- resize ---------- */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  cameraRig.resize(w, h);
}
window.addEventListener('resize', resize);
resize();

/* ---------- main loop ---------- */
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05); // clamp after tab-away
  const t = clock.elapsedTime;

  gameplay.update(dt, t);
  bag.setExcitement(gameplay.state === 'aiming' || gameplay.state === 'held' ? 1 : 0.3);
  bag.update(dt, t);
  bedroom.update(dt, t);
  bag.group.position.y = 0.5 + Math.sin(t * 1.7) * 0.07; // the magic bag hovers beside the bed
  cameraRig.update(gameplay.stackTopY(), dt);

  renderer.render(scene, cameraRig.camera);
}
frame();