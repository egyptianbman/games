import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Soft additive colour blobs far out in the backdrop so the void is not flat
// black. Lives in ship-local space like the starfield and re-centres on the
// ship every frame; fog is disabled because the shell (radius 2000) is far
// beyond CONFIG.render.fogFar (1500).

const SPRITE_SIZE = 256;

function makeBlobTexture(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  const half = SPRITE_SIZE / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.32)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

  // A few offset secondary lobes so sprites are not perfect circles.
  const lobes = 3 + (seed % 3);
  for (let i = 0; i < lobes; i++) {
    const a = ((seed + 1) * 2.399 + i * 2.1) % (Math.PI * 2);
    const dist = half * (0.18 + 0.14 * i);
    const cx = half + Math.cos(a) * dist;
    const cy = half + Math.sin(a) * dist;
    const lr = half * (0.35 + 0.1 * ((seed + i) % 3));
    const g2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, lr);
    g2.addColorStop(0, 'rgba(255,255,255,0.22)');
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const _color = new THREE.Color();

export function createNebula() {
  const cfg = CONFIG.effects.nebula;

  const textures = [makeBlobTexture(0), makeBlobTexture(5), makeBlobTexture(11)];
  const materials = [];
  const container = new THREE.Object3D();

  for (let i = 0; i < cfg.spriteCount; i++) {
    const material = new THREE.SpriteMaterial({
      map: textures[i % textures.length],
      // Deep-space hues: mostly blue/violet/magenta with rare warm accents.
      color: _color.setHSL(
        (0.55 + Math.random() * 0.35) % 1,
        0.75,
        0.45 + Math.random() * 0.15,
      ),
      transparent: true,
      opacity: 0.10 + Math.random() * 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    materials.push(material);

    const sprite = new THREE.Sprite(material);
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = cfg.radius * (0.6 + 0.4 * Math.random());
    sprite.position.set(s * Math.cos(phi) * r, u * r, s * Math.sin(phi) * r);
    const scale = cfg.scaleMin + (cfg.scaleMax - cfg.scaleMin) * Math.random();
    sprite.scale.setScalar(scale);
    container.add(sprite);
  }

  function update(dt, state) {
    container.position.copy(state.ship.position);
    // Barely-there rotation so the backdrop never looks frozen; no popping
    // because sprites are individually placed and always face the camera.
    container.rotation.y += dt * 0.004;
  }

  function dispose() {
    for (const texture of textures) texture.dispose();
    for (const material of materials) material.dispose();
    container.clear();
  }

  return { object3D: container, update, dispose };
}
