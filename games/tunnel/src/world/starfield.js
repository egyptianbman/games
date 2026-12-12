import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Starfield shell. Stars live in object-local space; update() snaps the object
// to the ship, so the backdrop is effectively infinite with zero wrapping.

const _color = new THREE.Color();
const _cool = new THREE.Color(0.62, 0.72, 1.0);
const _warm = new THREE.Color(1.0, 0.85, 0.68);

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aBrightness;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vBrightness;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float twinkle = 0.82 + 0.18 * sin(uTime * 1.7 + aPhase);
    vBrightness = aBrightness * twinkle;
    vColor = aColor;
    // No distance attenuation: stars are point sources, and on a ~2400-unit
    // shell attenuation would render them sub-pixel anyway.
    gl_PointSize = max(aSize * uPixelRatio, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vBrightness;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv) * 2.0;
    float falloff = smoothstep(1.0, 0.0, d);
    falloff *= falloff;
    gl_FragColor = vec4(vColor * vBrightness * falloff, falloff * vBrightness);
  }
`;

export function createStarfield() {
  const cfg = CONFIG.effects.starfield;
  const count = cfg.count;

  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const brightnesses = new Float32Array(count);
  const phases = new Float32Array(count);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    // Even distribution on a sphere, radius biased outward so few stars sit in
    // the camera's face where they would streak past as huge blobs.
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = cfg.radius * (0.55 + 0.45 * Math.cbrt(Math.random()));
    positions[i * 3] = s * Math.cos(phi) * r;
    positions[i * 3 + 1] = u * r;
    positions[i * 3 + 2] = s * Math.sin(phi) * r;

    const m = Math.random();
    sizes[i] = cfg.sizeMin + (cfg.sizeMax - cfg.sizeMin) * m * m;
    brightnesses[i] = 0.35 + 0.65 * m;
    phases[i] = Math.random() * Math.PI * 2;

    _color.lerpColors(_cool, _warm, Math.random() * Math.random());
    colors[i * 3] = _color.r;
    colors[i * 3 + 1] = _color.g;
    colors[i * 3 + 2] = _color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aBrightness', new THREE.BufferAttribute(brightnesses, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    },
    vertexShader,
    fragmentShader,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  const container = new THREE.Object3D();
  container.add(points);

  function update(dt, state) {
    container.position.copy(state.ship.position);
    material.uniforms.uTime.value = state.time;
    material.uniforms.uPixelRatio.value = Math.min(
      window.devicePixelRatio || 1,
      CONFIG.render.maxPixelRatio,
    );
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { object3D: container, update, dispose };
}
