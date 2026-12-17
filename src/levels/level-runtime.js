// Runtime do nível ativo: chão, água, superfícies, colisores e limites.
// O vale aberto continua existindo como um runtime de fallback; os níveis da
// campanha fornecerão a mesma interface.
import {
  PLAY_RADIUS, PLAYER_START,
  playerGroundHeight, surfaceHeight, terrainHeight, waterDepth,
} from '../config.js';
import { shared } from '../state.js';

export function createCircularBounds(radius) {
  return {
    contains(x, z, margin = 0) {
      return Math.hypot(x, z) <= radius + margin;
    },
    clampXZ(pos, margin = 0) {
      const limit = Math.max(0.001, radius + margin);
      const r = Math.hypot(pos.x, pos.z);
      if (r > limit) {
        pos.x *= limit / r;
        pos.z *= limit / r;
      }
      return pos;
    },
    isOutside(x, z, margin = 0) {
      return Math.hypot(x, z) > radius + margin;
    },
  };
}

export function createRectBounds(width, depth) {
  return {
    contains(x, z, margin = 0) {
      return x >= -margin && x <= width + margin && z >= -margin && z <= depth + margin;
    },
    clampXZ(pos, margin = 0) {
      const x0 = -margin, x1 = width + margin;
      const z0 = -margin, z1 = depth + margin;
      if (x0 > x1) pos.x = width / 2;
      else pos.x = Math.max(x0, Math.min(x1, pos.x));
      if (z0 > z1) pos.z = depth / 2;
      else pos.z = Math.max(z0, Math.min(z1, pos.z));
      return pos;
    },
    isOutside(x, z, margin = 0) {
      return x < -margin || x > width + margin || z < -margin || z > depth + margin;
    },
  };
}

export function createLevelRuntime(spec) {
  return {
    id: 'level', index: 0, name: 'Nível',
    floorY: 0, ceilingY: Infinity,
    spawn: null, exit: null, root: null, atmosphere: null,
    colliders: [], surfaces: [], targets: [],
    groundAt: () => 0, surfaceAt: () => 0, terrainAt: () => 0, waterAt: () => 0,
    bounds: createCircularBounds(PLAY_RADIUS),
    onArrowHit: null, interact: null,
    update() {}, reset() {}, dispose() {},
    ...spec,
  };
}

// O nível `vale` usa o terreno/água global e os colisores criados por
// world.js/vertical.js. Ele é registrado antes de criar o jogador e os
// inimigos, para que todas as consultas usem shared.level desde o início.
export function createValeLevelRuntime() {
  const world = shared.world;
  const verticalWorld = shared.verticalWorld;
  if (!world || !verticalWorld) throw new Error('Vale precisa de world/verticalWorld antes do level runtime');
  return createLevelRuntime({
    id: 'vale',
    index: 0,
    name: 'Vale das Flechas',
    floorY: 0,
    ceilingY: Infinity,
    spawn: {
      x: PLAYER_START.x,
      y: playerGroundHeight(PLAYER_START.x, PLAYER_START.z),
      z: PLAYER_START.z,
      yaw: PLAYER_START.yaw,
    },
    colliders: world.colliders,
    surfaces: verticalWorld.surfaces,
    groundAt: playerGroundHeight,
    surfaceAt: surfaceHeight,
    terrainAt: terrainHeight,
    waterAt: waterDepth,
    bounds: createCircularBounds(PLAY_RADIUS),
  });
}

export function setActiveLevel(level) {
  shared.level = level;
  return level;
}

export function getActiveLevel() {
  return shared.level;
}
