// Pooled celebratory particles: golden sparkles, confetti, dust puffs and
// expanding shockwave rings. Everything is recycled so bursts never allocate
// during play.

import * as THREE from 'three';
import { mat } from './kit.js';

const CONFETTI_COLORS = [0xff5d6c, 0xffd75e, 0x2fb7a6, 0x58a6ff, 0xff9f43, 0xf58ca5, 0xfff3dc];
const SPARKLE_COLORS = [0xffe27a, 0xfff6c8, 0x8ff0df, 0xff9fb2, 0xffffff];

export function createFX(parent) {
  const group = new THREE.Group();
  group.name = 'fx';
  parent.add(group);

  /* ---------------- sparkles ---------------- */
  const sparkleGeo = new THREE.OctahedronGeometry(0.075, 0);
  const sparkleMats = SPARKLE_COLORS.map((c) => new THREE.MeshBasicMaterial({
    color: c, transparent: true, opacity: 1, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  const sparkles = [];
  for (let i = 0; i < 110; i++) {
    const m = new THREE.Mesh(sparkleGeo, sparkleMats[i % sparkleMats.length]);
    m.visible = false;
    m.frustumCulled = false;
    group.add(m);
    sparkles.push({ mesh: m, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 1, spin: 0, gravity: 0, baseScale: 1 });
  }

  function sparkle(pos, opts = {}) {
    const count = opts.count ?? 14;
    const speed = opts.speed ?? 2.6;
    const up = opts.up ?? 1.6;
    const spread = opts.spread ?? 0.35;
    const colorIndex = opts.colorIndex;
    let spawned = 0;
    for (let i = 0; i < sparkles.length && spawned < count; i++) {
      const s = sparkles[i];
      if (s.active) continue;
      s.active = true;
      s.life = 0;
      s.maxLife = (opts.life ?? 0.75) * (0.65 + Math.random() * 0.55);
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.25) * 1.1;
      const sp = speed * (0.35 + Math.random() * 0.75);
      s.vel.set(Math.cos(a) * Math.cos(el) * sp, up * (0.4 + Math.random() * 0.9) + Math.sin(el) * sp * 0.4, Math.sin(a) * Math.cos(el) * sp);
      s.gravity = opts.gravity ?? -5.2;
      s.spin = (Math.random() - 0.5) * 12;
      s.baseScale = (opts.size ?? 1) * (0.6 + Math.random() * 0.8);
      s.mesh.material = colorIndex !== undefined ? sparkleMats[colorIndex % sparkleMats.length] : sparkleMats[Math.floor(Math.random() * sparkleMats.length)];
      s.mesh.position.set(
        pos.x + (Math.random() - 0.5) * spread * 2,
        pos.y + (Math.random() - 0.5) * spread * 2,
        pos.z + (Math.random() - 0.5) * spread * 2,
      );
      s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      s.mesh.scale.setScalar(s.baseScale);
      s.mesh.visible = true;
      spawned++;
    }
  }

  /* ---------------- confetti ---------------- */
  const confettiGeo = new THREE.PlaneGeometry(0.17, 0.1);
  const confettiMats = CONFETTI_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, toneMapped: false }));
  const confetti = [];
  for (let i = 0; i < 200; i++) {
    const m = new THREE.Mesh(confettiGeo, confettiMats[i % confettiMats.length]);
    m.visible = false;
    m.frustumCulled = false;
    group.add(m);
    confetti.push({ mesh: m, active: false, vel: new THREE.Vector3(), rot: new THREE.Vector3(), life: 0, maxLife: 3, flutter: 1, phase: 0 });
  }

  function burstConfetti(pos, opts = {}) {
    const count = opts.count ?? 90;
    const power = opts.power ?? 1;
    const radius = opts.radius ?? 1.4;
    let spawned = 0;
    for (let i = 0; i < confetti.length && spawned < count; i++) {
      const c = confetti[i];
      if (c.active) continue;
      c.active = true;
      c.life = 0;
      c.maxLife = 2.4 + Math.random() * 1.8;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      c.mesh.position.set(pos.x + Math.cos(a) * r, pos.y + Math.random() * 0.8, pos.z + Math.sin(a) * r);
      c.mesh.material = confettiMats[Math.floor(Math.random() * confettiMats.length)];
      const out = (0.6 + Math.random() * 1.8) * power;
      c.vel.set(Math.cos(a) * out, (4.6 + Math.random() * 4.2) * power, Math.sin(a) * out);
      c.rot.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 10);
      c.flutter = 0.7 + Math.random() * 0.9;
      c.phase = Math.random() * Math.PI * 2;
      c.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      c.mesh.scale.setScalar(opts.size ?? 1);
      c.mesh.visible = true;
      spawned++;
    }
  }

  /* ---------------- dust puffs ---------------- */
  const puffGeo = new THREE.IcosahedronGeometry(0.26, 1);
  const puffs = [];
  for (let i = 0; i < 26; i++) {
    const pm = new THREE.MeshBasicMaterial({ color: 0xfff6e6, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    const m = new THREE.Mesh(puffGeo, pm);
    m.visible = false;
    group.add(m);
    puffs.push({ mesh: m, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 0.6, size: 1 });
  }

  function puff(pos, opts = {}) {
    const count = opts.count ?? 6;
    const color = opts.color ?? 0xfff6e6;
    let spawned = 0;
    for (let i = 0; i < puffs.length && spawned < count; i++) {
      const p = puffs[i];
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = (opts.life ?? 0.55) * (0.8 + Math.random() * 0.5);
      p.size = (opts.size ?? 1) * (0.7 + Math.random() * 0.9);
      const a = Math.random() * Math.PI * 2;
      const sp = (opts.speed ?? 1.1) * (0.3 + Math.random() * 0.8);
      p.vel.set(Math.cos(a) * sp + (opts.vx ?? 0), (opts.vy ?? 0.7) * (0.4 + Math.random() * 0.8), Math.sin(a) * sp + (opts.vz ?? 0));
      p.mesh.material.color.setHex(color);
      p.mesh.position.set(
        pos.x + Math.cos(a) * 0.15,
        pos.y + Math.random() * 0.15,
        pos.z + Math.sin(a) * 0.15,
      );
      p.mesh.scale.setScalar(0.4 * p.size);
      p.mesh.visible = true;
      spawned++;
    }
  }

  /* ---------------- shockwave rings ---------------- */
  const rings = [];
  const ringGeo = new THREE.RingGeometry(0.82, 1.0, 40);
  for (let i = 0; i < 8; i++) {
    const rm = new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const m = new THREE.Mesh(ringGeo, rm);
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    group.add(m);
    rings.push({ mesh: m, active: false, life: 0, maxLife: 0.55, from: 0.3, to: 2.2 });
  }

  function ring(pos, opts = {}) {
    const r = rings.find((x) => !x.active);
    if (!r) return;
    r.active = true;
    r.life = 0;
    r.maxLife = opts.life ?? 0.55;
    r.from = opts.from ?? 0.35;
    r.to = opts.to ?? 2.2;
    r.mesh.material.color.setHex(opts.color ?? 0xffd75e);
    r.mesh.position.set(pos.x, pos.y + 0.05, pos.z);
    r.mesh.scale.setScalar(r.from);
    r.mesh.visible = true;
  }

  const tmp = new THREE.Vector3();

  function update(dt) {
    for (const s of sparkles) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) { s.active = false; s.mesh.visible = false; continue; }
      s.vel.y += s.gravity * dt;
      s.vel.multiplyScalar(1 - Math.min(0.9, 1.6 * dt));
      s.mesh.position.addScaledVector(s.vel, dt);
      const k = s.life / s.maxLife;
      s.mesh.rotation.x += s.spin * dt;
      s.mesh.rotation.y += s.spin * 0.7 * dt;
      const sc = s.baseScale * (1 - k * k) * (0.7 + 0.3 * Math.sin(k * Math.PI));
      s.mesh.scale.setScalar(Math.max(0.001, sc));
    }

    for (const c of confetti) {
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= c.maxLife) { c.active = false; c.mesh.visible = false; continue; }
      c.phase += dt * 6 * c.flutter;
      c.vel.y -= 5.4 * dt;
      c.vel.x += Math.sin(c.phase) * 1.4 * dt;
      c.vel.z += Math.cos(c.phase * 0.8) * 1.1 * dt;
      const drag = Math.exp(-1.1 * dt);
      c.vel.x *= drag;
      c.vel.z *= drag;
      if (c.vel.y < -1.6) c.vel.y = -1.6;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.rot.x * dt;
      c.mesh.rotation.y += c.rot.y * dt;
      c.mesh.rotation.z += c.rot.z * dt;
      const k = c.life / c.maxLife;
      if (k > 0.8) {
        const f = 1 - (k - 0.8) / 0.2;
        c.mesh.scale.setScalar(Math.max(0.001, f));
      }
    }

    for (const p of puffs) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) { p.active = false; p.mesh.visible = false; continue; }
      p.vel.multiplyScalar(Math.exp(-2.2 * dt));
      p.mesh.position.addScaledVector(p.vel, dt);
      const k = p.life / p.maxLife;
      const sc = p.size * (0.4 + k * 1.25);
      p.mesh.scale.setScalar(sc);
      p.mesh.material.opacity = 0.46 * (1 - k) * (0.5 + 0.5 * Math.sin(Math.min(1, k * 4) * Math.PI * 0.5));
      p.mesh.rotation.x += dt * 0.8;
      p.mesh.rotation.y += dt * 0.6;
    }

    for (const r of rings) {
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) { r.active = false; r.mesh.visible = false; continue; }
      const k = r.life / r.maxLife;
      const e = 1 - Math.pow(1 - k, 3);
      const sc = r.from + (r.to - r.from) * e;
      r.mesh.scale.setScalar(sc);
      r.mesh.material.opacity = 0.85 * (1 - k);
    }
  }

  function clear() {
    for (const s of sparkles) { s.active = false; s.mesh.visible = false; }
    for (const c of confetti) { c.active = false; c.mesh.visible = false; }
    for (const p of puffs) { p.active = false; p.mesh.visible = false; }
    for (const r of rings) { r.active = false; r.mesh.visible = false; }
  }

  return { group, sparkle, burstConfetti, puff, ring, update, clear };
}
