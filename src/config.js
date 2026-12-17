import * as THREE from 'three';

export const PLAY_RADIUS = 60.5;
export const WORLD_HALF = 95;
export const WATER = { x: 23, z: 14, radius: 10.8 };
export const SUN_DIR = new THREE.Vector3(-0.55, 0.31, -0.76).normalize();
export const MAX_HEALTH = 5;
export const FAINT_TIME = 2.5;
export const FAINT_DOWN_TIME = 2.0;
export const CROUCH_SPEED_FACTOR = 0.55;
export const PLAYER_RADIUS = 0.42;
export const DASH_SPEED = 6.5;
export const DASH_DURATION = 0.65;
export const DASH_COOLDOWN = 0.95;
export const STEP_UP_HEIGHT = 0.62;
export const STEP_DOWN_HEIGHT = 0.9;
export const DETECT_RANGE = 15;
export const VISION_HALF_ANGLE = Math.PI / 3;
export const VISION_CROUCH_FACTOR = 0.55;
export const VISION_NEAR = 2.2;
export const LEASH_RANGE = 24;
export const SHOVE_RANGE = 2.6;
export const SHOVE_COOLDOWN = 0.6;
export const SHOVE_STRENGTH = 5.5;

// Constantes de tiro/flechas (compartilhadas entre jogo, jogador e HUD).
export const FORWARD = new THREE.Vector3(0, 0, 1);
export const MAX_CHARGE = 0.7;
export const CHARGE_MIN_SPEED = 24;
export const CHARGE_MAX_SPEED = 64;
export const ARROW_GRAVITY = 8.0;

// Câmera em terceira pessoa.
export const BASE_FOV = 58;
export const MAX_ZOOM = 0.52;
export const CAM_SHOULDER = 1.0;
export const camDistBase = 4.3;

// Logo provisório das telas de menu (troque só o arquivo para mudar a arte).
export const LOGO = { src: 'assets/ui/logo.png', largura: 182, altura: 58 };
export const PLAYER_START = { x: 0, z: 38, yaw: Math.PI };

// As trilhas de pedra também orientam a exploração e aparecem no terreno.
export const PATHS = [
  [[0, 36.5], [0, 29], [-1, 23], [-4, 18], [-7.5, 12], [-10.5, 6], [-12, 4]],
  [[-4, 18], [2, 15.5], [9, 16], [15, 18.5]],
  [[0, 29], [2, 20], [5, 9], [9, -1], [11, -10], [11.5, -16]],
  [[5, 9], [7, 3], [6, -4], [4, -9], [1, -13], [-3, -22], [-4, -28]],
  [[-10.5, 6], [-17, 1], [-20, -5], [-23, -8]],
  // trilhas que sobem para as árvores gigantes
  [[11, -10], [15, -8], [18.5, -5.5]],
  [[-23, -8], [-27, -14], [-30, -20.5]],
  [[15, 18.5], [21, 21.5], [26, 24.5], [27.2, 27.5]],
  [[-4, 18], [-11, 21.5], [-19, 23], [-23.5, 23]],
];

// Anel de pedra em volta do tronco da Árvore do Comando (o centro do vale).
const CENTRAL_RING = [];
for (let i = 0; i <= 28; i++) {
  const a = (i / 28) * Math.PI * 2;
  CENTRAL_RING.push([Math.cos(a) * 8.9, Math.sin(a) * 8.9]);
}
PATHS.push(CENTRAL_RING);

export const LANDMARKS = [
  { id: 'ruinas', name: 'Ruínas do Corvo', x: -12, z: 1, r: 10 },
  { id: 'lago', name: 'Lago Espelho', x: WATER.x, z: WATER.z, r: 15 },
  { id: 'arvore', name: 'Árvore Antiga', x: -25, z: -11, r: 12 },
  { id: 'torre', name: 'Torre Vigia', x: 11, z: -18, r: 11 },
  { id: 'circulo', name: 'Círculo dos Antigos', x: -4, z: -30, r: 11 },
  { id: 'clareira', name: 'Clareira do Viajante', x: 0, z: 38, r: 6 },
];

export const ARCHER_SPAWNS = [
  { x: -11.2, z: 9.5 },
  { x: 15.6, z: 22.0 },
  { x: -21.5, z: -7.6 },
  { x: 14.2, z: -13.0 },
  { x: 0.8, z: -25.2 },
  { x: 32.5, z: -26.0 },
];

export function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function angleDelta(from, to) {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

export function dampAngle(current, target, lambda, dt) {
  return current + angleDelta(current, target) * (1 - Math.exp(-lambda * dt));
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function terrainHeight(x, z) {
  let h =
    0.85 * Math.sin(x * 0.085 + 0.4) +
    0.65 * Math.cos(z * 0.075 - 0.2) +
    0.38 * Math.sin((x + z) * 0.12 + 1.3) +
    0.24 * Math.sin((x - z) * 0.17);
  h += 1.35 * Math.exp(-((x + 26) * (x + 26) + (z + 12) * (z + 12)) / 260);
  h += 1.8 * Math.exp(-((x - 36) * (x - 36) + (z + 28) * (z + 28)) / 230);
  h += 0.7 * Math.exp(-((x + 5) * (x + 5) + (z + 31) * (z + 31)) / 160);

  const campFlatten = 1 - smoothstep(4, 12, Math.hypot(x + 12, z - 1));
  h = lerp(h, 0.55, campFlatten * 0.86);
  const spawnFlatten = 1 - smoothstep(3, 8.5, Math.hypot(x, z - 38));
  h = lerp(h, 0.35, spawnFlatten * 0.9);

  const pondDistance = Math.hypot(x - WATER.x, z - WATER.z);
  const basin = 1 - smoothstep(5.5, 11.2, pondDistance);
  h -= 2.7 * basin;

  const radius = Math.hypot(x, z);
  const rim = smoothstep(49, 89, radius);
  h += rim * rim * 34 + rim * 4;
  h += 0.1 * Math.sin(x * 0.43) * Math.cos(z * 0.37);
  return h;
}

export const WATER_LEVEL = (() => {
  // A cota d'água fica logo abaixo da margem e acima do fundo do lago.
  return terrainHeight(WATER.x, WATER.z) + 1.18;
})();

export function waterDepth(x, z) {
  if (Math.hypot(x - WATER.x, z - WATER.z) > WATER.radius) return 0;
  return Math.max(0, WATER_LEVEL - terrainHeight(x, z));
}

// Altura visual da superfície (o lago conta como superfície para flechas e câmera).
export function surfaceHeight(x, z) {
  return waterDepth(x, z) > 0 ? Math.max(terrainHeight(x, z), WATER_LEVEL) : terrainHeight(x, z);
}

// O jogador pode vadear: nunca afunda mais do que a canela dentro do lago.
export function playerGroundHeight(x, z) {
  const depth = waterDepth(x, z);
  if (depth <= 0.01) return terrainHeight(x, z);
  return terrainHeight(x, z) + Math.min(depth, 0.58);
}

export function terrainNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.55;
  const hL = surfaceHeight(x - e, z);
  const hR = surfaceHeight(x + e, z);
  const hD = surfaceHeight(x, z - e);
  const hU = surfaceHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

export function distanceToPaths(x, z) {
  let best = Infinity;
  for (const path of PATHS) {
    for (let i = 0; i < path.length - 1; i++) {
      const ax = path[i][0], az = path[i][1];
      const bx = path[i + 1][0], bz = path[i + 1][1];
      const vx = bx - ax, vz = bz - az;
      const len2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
      const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
      if (d < best) best = d;
    }
  }
  return best;
}

export function inClearing(x, z, margin = 0) {
  for (const landmark of LANDMARKS) {
    if (Math.hypot(x - landmark.x, z - landmark.z) < landmark.r + margin) return true;
  }
  return false;
}
