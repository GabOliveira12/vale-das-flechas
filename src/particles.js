// Partículas simples (faíscas, folhas e poeira) desenhadas como meshes 2D/3D.
import * as THREE from 'three';
import { clamp } from './config.js';
import { particles, shared } from './state.js';

const burstGeo = new THREE.OctahedronGeometry(0.06, 0);
const leafGeo = new THREE.PlaneGeometry(0.12, 0.12);

export function spawnBurst(point, colors, count = 8, opts = {}) {
  const speed = opts.speed ?? 3;
  const gravity = opts.gravity ?? -8;
  const life = opts.life ?? 0.6;
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true });
    const mesh = new THREE.Mesh(burstGeo, mat);
    mesh.position.copy(point);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 0.8 + 0.2, (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7));
    shared.scene.add(mesh);
    particles.push({ mesh, pos: point.clone(), vel, gravity, life, maxLife: life, spin: (Math.random() - 0.5) * 8 });
  }
}

export function spawnLeafBurst(point) {
  const colors = [0x4c6b33, 0x63803b, 0x8a7a3f, 0x9a5a35, 0x7c8a41];
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true });
    const mesh = new THREE.Mesh(leafGeo, mat);
    mesh.position.copy(point);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 2.4, Math.random() * 1.6 + 0.5, (Math.random() - 0.5) * 2.4);
    shared.scene.add(mesh);
    particles.push({ mesh, pos: point.clone(), vel, gravity: -3.4, life: 1.1, maxLife: 1.1, spin: (Math.random() - 0.5) * 12 });
  }
}

export function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      shared.scene.remove(p.mesh);
      p.mesh.material.dispose();
      particles.splice(i, 1);
      continue;
    }
    p.vel.y += p.gravity * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.position.copy(p.pos);
    p.mesh.rotation.x += p.spin * dt;
    p.mesh.rotation.z += p.spin * dt;
    const s = clamp(p.life / p.maxLife, 0, 1);
    p.mesh.scale.setScalar(s);
    p.mesh.material.opacity = s;
  }
}
