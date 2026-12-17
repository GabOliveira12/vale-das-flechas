import { BASE_FOV } from './config.js';

// Estado compartilhado entre os módulos do jogo.
// Aqui ficam os objetos mutáveis que mais de um módulo precisa enxergar sem
// precisar importar o game.js (o que criaria dependências circulares).

// Progresso da partida (menu, playing, map, killcam, paused, won, lost...).
export const state = {
  mode: 'menu',
  time: 0,
  playTime: 0,
  endTimer: 0,
  endKind: null,
  shots: 0,
  hits: 0,
  kills: 0,
  firstDrawTipShown: false,
  campaign: {
    phase: 0,
    active: false,
    transitioning: false,
    completed: false,
    unlocked: {},
    flags: {},
  },
};

// Entidades e coleções vivas do jogo.
export const enemies = [];
export const arrows = [];
export const particles = [];
export const arrowPickups = [];

// Entrada: teclas seguradas e o último estado lido do gamepad.
export const keys = new Set();
export const gamepad = {
  connected: false,
  moveX: 0,
  moveY: 0,
  lookX: 0,
  lookY: 0,
  jumpHeld: false,
  crouchHeld: false,
  swallowA: false,
  prev: {},
};

// Objetos criados uma vez pelo game.js/render e consumidos pelos módulos.
// (player só existe depois do init; os módulos leem shared.player na hora
// em que rodam, nunca no topo do arquivo.)
export const shared = {
  scene: null,
  overlayEl: null,
  canvas: null,
  camera: null,
  renderer: null,
  world: null,
  verticalWorld: null,
  level: null,
  audio: null,
  player: null,
};

// Callbacks que o game.js conecta depois (evitam o game importar um módulo
// que, para funcionar, precisaria importar o game de volta).
export const inputState = {
  lastInput: 'keyboard',
  locked: false,
  pointerLockFailed: false,
};

export const cameraState = {
  camYaw: Math.PI,
  camPitch: 0.28,
  camDist: 4.3,
  camShake: 0,
  currentFov: BASE_FOV,
  debugCam: null,
};

export const hooks = {
  hitmarker: null,
  startHeadshotReplay: null,
  supportHeightAt: null,
  deckRimAt: null,
  activeHelixAt: null,
  colliderActiveAtY: null,
  canGrabGlider: null,
  ladderAction: null,
  enemyVisionRange: null,
  requestLock: null,
  startGame: null,
  pauseGame: null,
  moveOverlayFocus: null,
  activateOverlayFocus: null,
  tryShove: null,
  triggerWin: null,
  triggerLoss: null,
  drawWorldMap: null,
  drawHudMinimap: null,
};
