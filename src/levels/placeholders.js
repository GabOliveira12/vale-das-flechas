// Stubs mínimos da Etapa 2: só permitem carregar e trocar as três fases antes
// de os construtores reais (Etapas 4–7) existirem. Não representam a arte.
import * as THREE from 'three';
import { createLevelRuntime } from './level-runtime.js';

// Mapa principal único por enquanto: a cidade. Porão/Casa/Floresta seguem
// guardados nos arquivos (porao.js/casa.js/floresta.js), sem uso no fluxo.
export const PHASE_DEFS = [
  { id: 'cidade', name: 'Cidade', floor: 0x2c2f5c, accent: 0xff9a45 },
];

function makeSquareBounds(half) {
  return {
    contains(x, z, margin = 0) {
      return Math.abs(x) <= half + margin && Math.abs(z) <= half + margin;
    },
    clampXZ(pos, margin = 0) {
      const h = Math.max(0.001, half + margin);
      pos.x = Math.max(-h, Math.min(h, pos.x));
      pos.z = Math.max(-h, Math.min(h, pos.z));
      return pos;
    },
    isOutside(x, z, margin = 0) {
      return Math.abs(x) > half + margin || Math.abs(z) > half + margin;
    },
  };
}

export function createPlaceholderLevel(index) {
  const def = PHASE_DEFS[index];
  if (!def) throw new Error(`Fase de campanha inexistente: ${index}`);
  const group = new THREE.Group();
  group.name = `campanha-placeholder-${def.id}`;

  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(220, 16, 8),
    new THREE.MeshBasicMaterial({ color: 0x050810, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  group.add(backdrop);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshBasicMaterial({ color: def.floor, fog: false }),
  );
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  const grid = new THREE.GridHelper(80, 40, 0x6c7b8d, 0x344250);
  grid.position.y = 0.015;
  group.add(grid);

  const exit = { x: 0, y: 0, z: -7, radius: 1.5, kind: index === 2 ? 'glider' : 'exit' };
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.45, 24),
    new THREE.MeshBasicMaterial({ color: def.accent, side: THREE.DoubleSide, transparent: true, opacity: 0.85, fog: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(exit.x, 0.03, exit.z);
  group.add(ring);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6),
    new THREE.MeshBasicMaterial({ color: def.accent, fog: false }),
  );
  beacon.position.set(exit.x, 1.6, exit.z);
  group.add(beacon);

  return createLevelRuntime({
    id: def.id,
    index,
    name: def.name,
    floorY: 0,
    ceilingY: 12,
    spawn: { x: 0, y: 0, z: 7, yaw: Math.PI },
    exit,
    root: group,
    atmosphere: null,
    colliders: [],
    surfaces: [],
    targets: [],
    bounds: makeSquareBounds(30),
    groundAt: () => 0,
    surfaceAt: () => 0,
    terrainAt: () => 0,
    waterAt: () => 0,
    onArrowHit: null,
    interact: null,
    update(dt, time) {
      ring.rotation.z = time * 0.4;
    },
    reset() {},
    dispose() {
      group.removeFromParent();
      group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  });
}
