import * as THREE from 'three';
import {
  PLAY_RADIUS,
  MAX_HEALTH,
  PLAYER_START,
  SUN_DIR,
  LANDMARKS,
  ARCHER_SPAWNS,
  WATER,
  PATHS,
  LOGO,
  terrainHeight,
  surfaceHeight,
  playerGroundHeight,
  waterDepth,
  clamp,
  lerp,
  damp,
  dampAngle,
  angleDelta,
} from './config.js';
import { createWorld } from './world.js';
import { createVerticalWorld, highestSurfaceAt, surfaceYAt } from './vertical.js';
import { createArcher, animateArcher, setNockedVisible, flashCharacter, setArcherTemplate, setEnemyTemplate } from './character.js';
import { AudioEngine } from './audio.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const FORWARD = new THREE.Vector3(0, 0, 1);
const DETECT_RANGE = 15;
const VISION_HALF_ANGLE = Math.PI / 3;
const VISION_CROUCH_FACTOR = 0.55;
const VISION_NEAR = 2.2;
const CROUCH_SPEED_FACTOR = 0.55;
const LEASH_RANGE = 24;
const PLAYER_RADIUS = 0.42;
const MAX_CHARGE = 0.7;
const CHARGE_MIN_SPEED = 24;
const CHARGE_MAX_SPEED = 64;
const ARROW_GRAVITY = 8.0;
const SHOVE_RANGE = 2.6;
const SHOVE_COOLDOWN = 0.6;
const SHOVE_STRENGTH = 5.5;
const DASH_SPEED = 6.5;
const DASH_DURATION = 0.65;
const DASH_COOLDOWN = 0.95;
const BASE_FOV = 58;
const MAX_ZOOM = 0.7;
const SLOW_MIN = 0.35;
const FAINT_TIME = 2.5;
const FAINT_DOWN_TIME = 2.0;

// ---- Elementos da interface --------------------------------------------
const canvas = document.querySelector('#game-canvas');
const overlayEl = document.querySelector('#overlay');
const ps1FxEl = document.querySelector('#ps1-fx');
let ps1FxReady = false;
let uiItems = [];
let uiIndex = 0;
const allSoundLabels = () => document.querySelectorAll('.sound-label');
let tipTimer = null;

// ---- HUD em canvas 2D (mesma resolução do alvo PS1) -----------------------
const hudCanvas = document.createElement('canvas');
hudCanvas.width = 1;
hudCanvas.height = 1;
const hudCtx = hudCanvas.getContext('2d');
const hudTexture = new THREE.CanvasTexture(hudCanvas);
hudTexture.minFilter = THREE.NearestFilter;
hudTexture.magFilter = THREE.NearestFilter;
hudTexture.generateMipmaps = false;
hudTexture.colorSpace = THREE.NoColorSpace;
const portraitImage = new Image();
portraitImage.src = window.__PORTRAIT_SRC || 'assets/reference/portrait.png';

// ---- Renderizador e cena ------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.13;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 700);
camera.position.set(0, 16, 42);

// ---- Pós-processamento PS1 (baixa resolução + dither + grão) ------------
const psTarget = new THREE.WebGLRenderTarget(1, 1, {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  type: THREE.HalfFloatType,
  depthBuffer: true,
  stencilBuffer: false,
});
const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postCamera.position.z = 1;
const postScene = new THREE.Scene();
const postMaterial = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: psTarget.texture },
    tHud: { value: hudTexture },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
  },
  depthTest: false,
  depthWrite: false,
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tHud;
    uniform vec2 uResolution;
    uniform float uTime;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float bayer2(vec2 a) {
      a = floor(a);
      return fract(a.x / 2.0 + a.y * a.y * 0.75);
    }
    float bayer4(vec2 a) {
      return bayer2(0.5 * a) * 0.25 + bayer2(a);
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>

      // HUD 2D na mesma resolução lógica: compõe depois do colorspace e
      // antes do dither, para receber também dither, grão e vinheta.
      vec4 hud = texture2D(tHud, vUv);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hud.rgb, hud.a);

      vec2 pix = floor(vUv * uResolution);
      // visual PS1: dithering + paleta reduzida
      float b = bayer4(pix);
      vec3 c = floor(gl_FragColor.rgb * 24.0 + b) / 24.0;

      // grão de filme animado, preso ao pixel
      float n = hash(pix + floor(uTime * 20.0) * 31.7) - 0.5;
      c += n * 0.085;

      // leve vinheta
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot(q, q) * 0.42;

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
});
postMaterial.toneMapped = true;
const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial);
postQuad.frustumCulled = false;
postScene.add(postQuad);

function renderPS1(time) {
  drawHud();
  hudTexture.needsUpdate = true;
  renderer.setRenderTarget(psTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  postMaterial.uniforms.uTime.value = time;
  renderer.render(postScene, postCamera);
}

const world = createWorld(scene);
// O vale vertical (árvores gigantes, casas, decks, hélice e planador) é
// construído sobre o mesmo mundo; ele acrescenta colisores e superfícies.
const verticalWorld = createVerticalWorld(scene, world);
if (scene.fog) { scene.fog.near = 28; scene.fog.far = 140; }
const audio = new AudioEngine();

const STEP_UP_HEIGHT = 0.62;
const STEP_DOWN_HEIGHT = 0.9;
// Altura de apoio: terreno/água do vale ou uma das superfícies verticais
// (degraus, decks, pontes, pisos de casa) que não passe de maxY.
function supportHeightAt(x, z, maxY) {
  let best = playerGroundHeight(x, z);
  const sy = highestSurfaceAt(verticalWorld.surfaces, x, z, maxY);
  if (sy > best) best = sy;
  return best;
}

// Se o jogador está em um deck com guarda-corpo registrado, devolve a
// superfície e os vãos; usado para o rail invisível das bordas.
function deckRimAt(x, z, ground) {
  for (const s of verticalWorld.surfaces) {
    if (s.kind !== 'circle' || !s.rimGaps) continue;
    if (Math.abs(s.y - ground) > 0.02) continue;
    const dx = x - s.x, dz = z - s.z;
    const r = Math.hypot(dx, dz);
    if (r > s.r + 0.25) continue;
    const a = Math.atan2(dz, dx);
    for (const g of s.rimGaps) {
      const d = Math.abs(((a - g + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
      if (d < (s.rimGapHalf || 0.28)) return null; // vão de passagem
    }
    return s;
  }
  return null;
}

// Devolve a hélice em que o jogador está pisando (se o piso escolhido veio
// de um degrau, e não de um deck/ponte de mesma altura). Serve para o trilho
// invisível que impede cair para fora da escada ao subir.
function activeHelixAt(x, z, maxY, ground) {
  for (const s of verticalWorld.surfaces) {
    if (s.kind === 'helix') continue;
    const y = surfaceYAt(s, x, z, maxY);
    if (y !== null && Math.abs(y - ground) < 0.02) return null;
  }
  let best = -Infinity, bs = null;
  for (const s of verticalWorld.surfaces) {
    if (s.kind !== 'helix') continue;
    const y = surfaceYAt(s, x, z, maxY);
    if (y !== null && y > best) { best = y; bs = s; }
  }
  return bs && Math.abs(best - ground) < 0.02 ? bs : null;
}

// Colisores antigos são objetos do chão; os novos (paredes de casas, postes,
// troncos) trazem y0/y1. Assim um deck a 30 m não esbarra em uma árvore do
// térreo, e uma casa suspensa não vira parede invisível lá embaixo.
function colliderActiveAtY(c, y) {
  if (c.y0 === undefined || c.y1 === undefined) {
    const g = terrainHeight(c.x, c.z);
    const lo = c.y0 === undefined ? g - 3 : c.y0;
    const hi = c.y1 === undefined ? g + (c.r > 1.2 ? 18 : 4.8) : c.y1;
    return y >= lo && y <= hi;
  }
  return y >= c.y0 && y <= c.y1;
}

// ---- Estado -------------------------------------------------------------
const state = {
  mode: 'menu',
  time: 0,
  playTime: 0,
  endTimer: 0,
  endKind: null,
  shots: 0,
  hits: 0,
  kills: 0,
  firstDrawTipShown: false,
};

// Câmera (terceira pessoa orbitável).
let camYaw = Math.PI;
let camPitch = 0.28;
const camDistBase = 4.3;
const CAM_SHOULDER = 1.0;
let camDist = camDistBase;
let camShake = 0;
let currentFov = BASE_FOV;
let shakeX = 0;
let shakeY = 0;
let menuAngle = 0;
let locked = false;
let pointerLockFailed = false;
let debugCam = null;
let killCam = null;

// Input.
const keys = new Set();
const gamepad = {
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
// Só aceita analógico de controle depois de um botão dele. Um Pro Controller
// conectado "parado" (com drift) não pode mais empurrar o jogador sozinho.
let lastInput = 'keyboard';

// Entidades.
const enemies = [];
let player = null;
const arrows = [];
const particles = [];
const arrowPickups = [];

// ---- Flechas -------------------------------------------------------------
const ARROW_GEO = (() => {
  const shaft = new THREE.CylinderGeometry(0.02, 0.02, 0.7, 5);
  const tip = new THREE.ConeGeometry(0.05, 0.16, 4);
  const fletch = new THREE.BoxGeometry(0.06, 0.14, 0.012);
  return { shaft, tip, fletch };
})();

function makeArrowMaterials(palette) {
  return {
    shaft: new THREE.MeshStandardMaterial({ color: palette.arrow, roughness: 0.6 }),
    tip: new THREE.MeshStandardMaterial({ color: palette.arrowTip, roughness: 0.3, metalness: 0.4 }),
    fletch: new THREE.MeshStandardMaterial({ color: palette.fletch, roughness: 0.8 }),
    glow: new THREE.MeshBasicMaterial({ color: palette.eyeGlow, transparent: true, opacity: 0.85 }),
  };
}

const PLAYER_ARROW_MAT = makeArrowMaterials({
  arrow: 0xd9c79d,
  arrowTip: 0xcdd6dc,
  fletch: 0xece3cb,
  eyeGlow: 0xfff3c0,
});
const ENEMY_ARROW_MAT = makeArrowMaterials({
  arrow: 0x6b4630,
  arrowTip: 0xc9ccd0,
  fletch: 0x8c3224,
  eyeGlow: 0xff8a3c,
});

function createArrowMesh(owner) {
  const mats = owner === 'player' ? PLAYER_ARROW_MAT : ENEMY_ARROW_MAT;
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(ARROW_GEO.shaft, mats.shaft);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.05;
  g.add(shaft);
  const tip = new THREE.Mesh(ARROW_GEO.tip, mats.tip);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.46;
  g.add(tip);
  const fl1 = new THREE.Mesh(ARROW_GEO.fletch, mats.fletch);
  fl1.position.set(0.05, 0, -0.28);
  g.add(fl1);
  const fl2 = new THREE.Mesh(ARROW_GEO.fletch, mats.fletch);
  fl2.position.set(-0.05, 0, -0.28);
  fl2.rotation.y = Math.PI / 2;
  g.add(fl2);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), mats.glow);
  glow.position.z = 0.5;
  g.add(glow);
  return g;
}

function makeTrail(color) {
  const N = 6;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  return { line, pos, N, history: [] };
}

// ---- Flechas coletáveis (drop dos inimigos / monte nas casas) ------------
const PICKUP_HALO_GEO = new THREE.RingGeometry(0.36, 0.5, 18);
const PICKUP_HALO_MAT = new THREE.MeshBasicMaterial({ color: 0xffd275, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });

function dropArrowPickup(x, floorY, z, amount = 1, source = 'enemy') {
  const y = supportHeightAt(x, z, floorY + 0.45);
  const g = new THREE.Group();
  g.position.set(x, y + 0.05, z);
  const shown = Math.min(4, Math.max(1, amount));
  for (let i = 0; i < shown; i++) {
    const a = createArrowMesh('player');
    a.rotation.y = (i / shown) * Math.PI * 2 + 0.4;
    a.rotation.x = -0.08;
    a.position.x = Math.sin(a.rotation.y) * 0.12;
    a.position.z = Math.cos(a.rotation.y) * 0.12;
    a.scale.setScalar(amount > 1 ? 1.05 : 1.25);
    g.add(a);
  }
  const halo = new THREE.Mesh(PICKUP_HALO_GEO, PICKUP_HALO_MAT);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.01;
  g.add(halo);
  // pequeno brilho no centro: fica legível mesmo no escuro do vale
  const glint = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), new THREE.MeshBasicMaterial({ color: 0xffe6a0 }));
  glint.position.y = 0.22;
  g.add(glint);
  g.userData.halo = halo;
  g.userData.glint = glint;
  scene.add(g);
  arrowPickups.push({
    group: g, x, z, baseY: y + 0.05, amount, source,
    phase: Math.random() * Math.PI * 2, age: 0,
  });
}

function removeArrowPickup(i) {
  const p = arrowPickups[i];
  scene.remove(p.group);
  arrowPickups.splice(i, 1);
}

function clearArrowPickups() {
  for (let i = arrowPickups.length - 1; i >= 0; i--) removeArrowPickup(i);
}

function updateArrowPickups(dt, time) {
  for (let i = arrowPickups.length - 1; i >= 0; i--) {
    const p = arrowPickups[i];
    p.age += dt;
    p.group.rotation.y += dt * 0.7;
    p.group.position.y = p.baseY + Math.sin(time * 2.1 + p.phase) * 0.055;
    const halo = p.group.userData.halo;
    if (halo) halo.scale.setScalar(0.92 + Math.sin(time * 3 + p.phase) * 0.1);
    const glint = p.group.userData.glint;
    if (glint) { glint.position.y = 0.22 + Math.sin(time * 2.6 + p.phase) * 0.035; glint.rotation.y += dt * 2; }
    if (!player || player.dead) continue;
    const dx = p.x - player.pos.x, dz = p.z - player.pos.z;
    const dy = p.baseY - player.pos.y;
    if (dx * dx + dz * dz < 1.22 * 1.22 && Math.abs(dy) < 1.85) {
      player.arrows += p.amount;
      audio.pickupArrow();
      spawnBurst(new THREE.Vector3(p.x, p.baseY + 0.2, p.z), [0xffe09a, 0xfff3c0, 0xd7a94e], 7, { speed: 1.8, gravity: -3.5, life: 0.45 });
      hudState.ammoFlashAt = performance.now();
      removeArrowPickup(i);
    }
  }
}

function spawnArrow(owner, origin, dir, speed, gravity, damage, source) {
  const mesh = createArrowMesh(owner);
  mesh.position.copy(origin);
  mesh.quaternion.setFromUnitVectors(FORWARD, dir);
  scene.add(mesh);
  const trail = makeTrail(owner === 'player' ? 0xfff3c0 : 0xff8a3c);
  trail.history = [origin.clone()];
  scene.add(trail.line);
  arrows.push({ owner, mesh, trail, vel: dir.clone().multiplyScalar(speed), gravity, damage, source, life: 5, stuck: false, stuckT: 0, path: [origin.clone()], age: 0, flybyPlayed: false });
}

function updateTrail(a) {
  const t = a.trail;
  t.history.unshift(a.mesh.position.clone());
  if (t.history.length > t.N) t.history.pop();
  const last = t.history[t.history.length - 1];
  for (let i = 0; i < t.N; i++) {
    const p = t.history[i] || last;
    t.pos[i * 3] = p.x;
    t.pos[i * 3 + 1] = p.y;
    t.pos[i * 3 + 2] = p.z;
  }
  t.line.geometry.attributes.position.needsUpdate = true;
}

function removeArrow(a) {
  if (killCam && killCam.arrow === a) killCam = null;
  scene.remove(a.mesh);
  scene.remove(a.trail.line);
  a.trail.line.geometry.dispose();
  a.trail.line.material.dispose();
}

function solveBallistic(origin, target, speed, gravity) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.001) return new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3(dx / d, 0, dz / d);
  const disc = speed * speed * speed * speed - gravity * (gravity * d * d + 2 * dy * speed * speed);
  if (disc < 0) {
    return new THREE.Vector3(dx, dy, dz).normalize();
  }
  const tan = (speed * speed - Math.sqrt(disc)) / (gravity * d);
  const cos = 1 / Math.sqrt(1 + tan * tan);
  const sin = tan * cos;
  return dir.multiplyScalar(cos).add(new THREE.Vector3(0, sin, 0)).normalize();
}

function segmentHitsSphere(a, b, center, radius) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz || 1;
  const t = clamp(((center.x - a.x) * abx + (center.y - a.y) * aby + (center.z - a.z) * abz) / len2, 0, 1);
  const cx = a.x + abx * t - center.x;
  const cy = a.y + aby * t - center.y;
  const cz = a.z + abz * t - center.z;
  return cx * cx + cy * cy + cz * cz <= radius * radius;
}

function arrowHitsCharacter(prev, next, pos, torsoY, torsoR, headY, headR) {
  const head = new THREE.Vector3(pos.x, pos.y + headY, pos.z);
  if (segmentHitsSphere(prev, next, head, headR)) return { hit: true, head: true };
  const torso = new THREE.Vector3(pos.x, pos.y + torsoY, pos.z);
  if (segmentHitsSphere(prev, next, torso, torsoR)) return { hit: true, head: false };
  return { hit: false, head: false };
}

function computeAimDistance(origin, dir) {
  let best = 70;
  for (let t = 2; t <= 70; t += 0.5) {
    const p = new THREE.Vector3().copy(origin).addScaledVector(dir, t);
    if (p.y <= surfaceHeight(p.x, p.z) + 0.05) {
      best = t;
      break;
    }
  }
  for (const e of enemies) {
    if (!e.alive) continue;
    const p = e.pos;
    for (const [oy, r] of [[1.2, 0.55], [1.9, 0.38]]) {
      const c = new THREE.Vector3(p.x, p.y + oy, p.z);
      const t = raySphere(origin, dir, c, r);
      if (t > 0 && t < best) best = t;
    }
  }
  return best;
}

function raySphere(origin, dir, center, radius) {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : -1;
}

// ---- Partículas ----------------------------------------------------------
const burstGeo = new THREE.OctahedronGeometry(0.06, 0);
const leafGeo = new THREE.PlaneGeometry(0.12, 0.12);

function spawnBurst(point, colors, count = 8, opts = {}) {
  const speed = opts.speed ?? 3;
  const gravity = opts.gravity ?? -8;
  const life = opts.life ?? 0.6;
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true });
    const mesh = new THREE.Mesh(burstGeo, mat);
    mesh.position.copy(point);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 0.8 + 0.2, (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7));
    scene.add(mesh);
    particles.push({ mesh, pos: point.clone(), vel, gravity, life, maxLife: life, spin: (Math.random() - 0.5) * 8 });
  }
}

function spawnLeafBurst(point) {
  const colors = [0x4c6b33, 0x63803b, 0x8a7a3f, 0x9a5a35, 0x7c8a41];
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true });
    const mesh = new THREE.Mesh(leafGeo, mat);
    mesh.position.copy(point);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 2.4, Math.random() * 1.6 + 0.5, (Math.random() - 0.5) * 2.4);
    scene.add(mesh);
    particles.push({ mesh, pos: point.clone(), vel, gravity: -3.4, life: 1.1, maxLife: 1.1, spin: (Math.random() - 0.5) * 12 });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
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

// ---- Jogador -------------------------------------------------------------
class Player {
  constructor() {
    this.rig = createArcher({ enemy: false });
    scene.add(this.rig.root);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.velY = 0;
    this.yaw = PLAYER_START.yaw;
    this.grounded = true;
    this.crouching = false;
    this.speed = 0;
    this.moveAmount = 0;
    this.walkPhase = 0;
    this.cooldown = 0;
    this.aimBlend = 0;
    this.draw = 0;
    this.charging = false;
    this.charge = 0;
    this.shove = 0;
    this.shoveTimer = 0;
    this.shoveCooldown = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashVel = new THREE.Vector2();
    this.moveDir = new THREE.Vector2();
    this.health = MAX_HEALTH;
    this.dead = false;
    this.invuln = 0;
    this.flash = 0;
    this.stepTimer = 0;
    this.deathT = 0;
    this.holdTime = 0;
    this.fainted = false;
    this.faintTimer = 0;
    this.moveLocalX = 0;
    this.moveLocalZ = 0;
    this.recoilTimer = 0;
    this.hitTimer = 0;
    this.hitHead = false;
    this.landTimer = 0;
    this.shoveAnimTimer = 0;
    this.deathClip = 'standing death backward 01';
    this.deathTimeScale = 1.9;
    this.faintClip = 'standing death forward 01';
    this.faintTimeScale = 1.6;
    // Munição: cada flecha disparada sai daqui; inimigos e casas devolvem.
    this.arrows = 8;
    // Planador: estado próprio de voo e velocidade suave.
    this.gliding = false;
    this.glideSpeed = 9;
    this.glideT = 0;
    this.reset();
  }

  reset() {
    this.pos.set(PLAYER_START.x, playerGroundHeight(PLAYER_START.x, PLAYER_START.z), PLAYER_START.z);
    this.vel.set(0, 0, 0);
    this.velY = 0;
    this.yaw = PLAYER_START.yaw;
    this.grounded = true;
    this.crouching = false;
    this.speed = 0;
    this.moveAmount = 0;
    this.walkPhase = 0;
    this.cooldown = 0;
    this.aimBlend = 0;
    this.draw = 0;
    this.charging = false;
    this.charge = 0;
    this.shove = 0;
    this.shoveTimer = 0;
    this.shoveCooldown = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashVel = new THREE.Vector2();
    this.moveDir = new THREE.Vector2();
    this.health = MAX_HEALTH;
    this.dead = false;
    this.invuln = 0;
    this.flash = 0;
    this.stepTimer = 0;
    this.deathT = 0;
    this.holdTime = 0;
    this.fainted = false;
    this.faintTimer = 0;
    this.moveLocalX = 0;
    this.moveLocalZ = 0;
    this.recoilTimer = 0;
    this.hitTimer = 0;
    this.hitHead = false;
    this.landTimer = 0;
    this.shoveAnimTimer = 0;
    this.deathClip = 'standing death backward 01';
    this.deathTimeScale = 1.8;
    this.faintClip = 'standing death forward 01';
    this.faintTimeScale = 1.6;
    this.arrows = 8;
    this.gliding = false;
    this.glideSpeed = 9;
    this.glideT = 0;
    this.rig.root.visible = true;
    this.rig.visual.rotation.set(0, 0, 0);
    this.rig.visual.position.set(0, 0, 0);
    this.rig.visual.scale.set(1, 1, 1);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
  }

  update(dt, realDt, time) {
    if (this.dead) {
      this.deathT += dt;
      this.pos.y = supportHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.05);
      if (this.rig.kind === 'glb') {
        animateArcher(this.rig, {
          dead: true,
          deathClip: this.deathClip,
          deathTimeScale: this.deathTimeScale,
          time, dt,
        });
      } else {
        this.rig.visual.rotation.x = -1.3 * clamp(this.deathT / 0.5, 0, 1);
      }
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      return;
    }

    if (this.fainted) {
      this.faintTimer -= dt;
      if (this.rig.kind === 'glb') {
        animateArcher(this.rig, {
          fainted: true,
          faintClip: this.faintClip,
          faintTimeScale: this.faintTimeScale,
          time, dt,
        });
      } else {
        const fall = clamp((FAINT_DOWN_TIME - this.faintTimer) / 0.3, 0, 1);
        this.rig.visual.rotation.x = -1.35 * fall;
      }
      if (this.faintTimer <= 0) {
        this.fainted = false;
        this.faintTimer = 0;
        this.rig.visual.rotation.x = 0;
      }
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      return;
    }

    if (this.gliding) {
      this.updateGlide(dt, realDt, time);
      return;
    }

    const control = state.endTimer <= 0 && state.mode === 'playing' && !killCam;

    if (control) {
    this.crouching = keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight') || gamepad.crouchHeld;
      const cf = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
      const cr = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw));
      let ix = 0;
      let iz = 0;
      const arrowsMove = !pointerLockFailed;
      if (keys.has('KeyW') || (arrowsMove && keys.has('ArrowUp'))) iz += 1;
      if (keys.has('KeyS') || (arrowsMove && keys.has('ArrowDown'))) iz -= 1;
      if (keys.has('KeyD') || (arrowsMove && keys.has('ArrowRight'))) ix += 1;
      if (keys.has('KeyA') || (arrowsMove && keys.has('ArrowLeft'))) ix -= 1;
      // Analógico esquerdo do controle.
      ix += gamepad.moveX;
      iz -= gamepad.moveY;
      this.moveLocalX = clamp(ix, -1, 1);
      this.moveLocalZ = clamp(iz, -1, 1);

      const move = new THREE.Vector3(cf.x * iz + cr.x * ix, 0, cf.z * iz + cr.z * ix);
      const len = move.length();
      if (len > 1) move.divideScalar(len);

      const inWater = waterDepth(this.pos.x, this.pos.z) > 0.08;
      this.moveDir.set(move.x, move.z);
      if (this.dashTimer > 0) {
        this.dashTimer -= dt;
        this.vel.x = this.dashVel.x;
        this.vel.z = this.dashVel.y;
      } else {
        const targetSpeed = 6.0 * (inWater ? 0.55 : 1) * (this.crouching ? CROUCH_SPEED_FACTOR : 1);
        const desired = move.multiplyScalar(targetSpeed);
        this.vel.x = damp(this.vel.x, desired.x, 10, dt);
        this.vel.z = damp(this.vel.z, desired.z, 10, dt);
      }
      this.dashCooldown = Math.max(0, this.dashCooldown - dt);
      this.speed = Math.hypot(this.vel.x, this.vel.z);

      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      resolvePlayer(this.pos);

      const wasWater = inWater;
      const nowWater = waterDepth(this.pos.x, this.pos.z) > 0.08;
      if (nowWater && !wasWater) audio.splash();

      if ((keys.has('Space') || gamepad.jumpHeld) && this.grounded) {
        this.velY = 7.5;
        this.grounded = false;
        this.landTimer = 0;
        audio.jump();
      }
    } else {
      this.crouching = false;
      this.speed = 0;
      this.moveLocalX = 0;
      this.moveLocalZ = 0;
      this.vel.x = damp(this.vel.x, 0, 8, dt);
      this.vel.z = damp(this.vel.z, 0, 8, dt);
    }

    // Vertical.
    if (!this.grounded) {
      this.velY -= 22 * dt;
      this.pos.y += this.velY * dt;
      const ground = supportHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.05);
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.grounded = true;
        this.velY = 0;
        this.landTimer = 0.7;
        audio.landing('grass', 0.6);
      }
    } else {
      const ground = supportHeightAt(this.pos.x, this.pos.z, this.pos.y + STEP_UP_HEIGHT);
      if (ground < this.pos.y - STEP_DOWN_HEIGHT) {
        // saiu da borda de um deck, escada ou cabana: cai de verdade
        this.grounded = false;
        this.velY = 0;
        this.landTimer = 0;
      } else {
        this.pos.y = ground;
        // Trilho invisível da escada em hélice: se o jogador está sobre
        // um degrau, o raio fica dentro da faixa dos degraus. Pode pular
        // para sair (no ar o trilho não atua).
        const hs = activeHelixAt(this.pos.x, this.pos.z, this.pos.y + STEP_UP_HEIGHT, this.pos.y);
        if (hs) {
          const hx = this.pos.x - hs.x, hz = this.pos.z - hs.z;
          const hr = Math.hypot(hx, hz) || 0.001;
          const nr = clamp(hr, hs.r - hs.halfWidth + 0.1, hs.r + hs.halfWidth - 0.1);
          if (nr !== hr) {
            this.pos.x = hs.x + (hx / hr) * nr;
            this.pos.z = hs.z + (hz / hr) * nr;
          }
        }
        // Guarda-corpo dos decks (exceto nos vãos de escada/pontes): não
        // dá para atravessar a borda andando; para sair, pule ou use um vão.
        const deck = deckRimAt(this.pos.x, this.pos.z, this.pos.y);
        if (deck) {
          const dx = this.pos.x - deck.x, dz = this.pos.z - deck.z;
          const rr = Math.hypot(dx, dz) || 0.001;
          const maxR = deck.r - 0.14;
          if (rr > maxR) {
            this.pos.x = deck.x + (dx / rr) * maxR;
            this.pos.z = deck.z + (dz / rr) * maxR;
          }
        }
      }
    }

    // Rotação. Durante o rolamento a orientação segue a direção do impulso.
    if (this.dashTimer > 0) this.yaw = dampAngle(this.yaw, Math.atan2(this.dashVel.x, this.dashVel.y), 20, dt);
    else this.yaw = dampAngle(this.yaw, camYaw, 14, dt);

    // Animações.
    if (this.grounded && this.speed > 0.6) {
      this.walkPhase += dt * (6 + this.speed * 0.85);
      this.moveAmount = clamp(this.speed / 6, 0, 1.25);
    } else {
      this.moveAmount = damp(this.moveAmount, 0, 8, dt);
    }

    if (this.grounded && this.speed > 1.2) {
      this.stepTimer -= dt * this.speed;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.55;
        audio.step('grass', clamp(this.speed / 6, 0.4, 1));
      }
    }

    // Carga do arco (botão direito).
    if (control && this.charging) {
      this.charge = Math.min(this.charge + realDt, MAX_CHARGE);
      this.holdTime += realDt;
      if (this.holdTime >= FAINT_TIME) {
        this.faint();
        return;
      }
    } else if (!this.charging) {
      this.charge = 0;
      this.holdTime = 0;
    }
    this.draw = this.charging ? clamp(this.charge / MAX_CHARGE, 0, 1) : 0;

    this.aimBlend = damp(this.aimBlend, this.charging ? 1 : 0, 12, dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.shoveTimer = Math.max(0, this.shoveTimer - dt);
    this.shoveCooldown = Math.max(0, this.shoveCooldown - dt);
    this.shove = this.shoveTimer > 0 ? clamp(this.shoveTimer / 0.22, 0, 1) : 0;
    this.recoilTimer = Math.max(0, this.recoilTimer - dt);
    this.hitTimer = Math.max(0, this.hitTimer - dt);
    this.landTimer = Math.max(0, this.landTimer - dt);
    this.shoveAnimTimer = Math.max(0, this.shoveAnimTimer - dt);

    if (this.flash > 0) flashCharacter(this.rig, this.flash);
    setNockedVisible(this.rig, this.charging || this.cooldown <= 0.06);

    animateArcher(this.rig, {
      walkPhase: this.walkPhase,
      move: this.moveAmount,
      moveX: this.moveLocalX,
      moveZ: this.moveLocalZ,
      charging: this.charging,
      holdTime: this.holdTime,
      charge: this.charge,
      dash: this.dashTimer > 0,
      recoil: this.recoilTimer,
      hit: this.hitTimer,
      hitHead: this.hitHead,
      land: this.landTimer,
      shoveTime: this.shoveAnimTimer,
      crouch: this.crouching ? 1 : 0,
      grounded: this.grounded,
      time,
      dt,
    });

    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
  }

  // ---- Planador ----------------------------------------------------------
  startGlide() {
    const gd = verticalWorld.glider;
    if (!gd.available || this.dead || this.fainted) return;
    gd.available = false;
    this.gliding = true;
    this.glideT = 0;
    this.glideSpeed = 9;
    this.pos.y += 0.38; // impulso inicial: ganha altura para sair da rampa
    this.velY = 0.55;
    this.grounded = false;
    this.charging = false;
    this.charge = 0;
    this.holdTime = 0;
    this.crouching = false;
    this.dashTimer = 0;
    this.moveLocalX = 0;
    this.moveLocalZ = 0;
    this.yaw = gd.launchYaw;
    camYaw = gd.launchYaw;
    camPitch = clamp(camPitch, 0.03, 0.28);
    gd.group.visible = true;
    audio.jump();
  }

  endGlide(landed = false) {
    this.gliding = false;
    this.grounded = landed;
    this.velY = 0;
    this.glideT = 0;
    this.rig.visual.rotation.x = 0;
    this.rig.visual.rotation.z = 0;
    verticalWorld.glider.group.visible = false;
    if (landed) {
      this.landTimer = 0.7;
      audio.landing('grass', 0.45);
    }
  }

  updateGlide(dt, realDt, time) {
    this.glideT += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.flash > 0) flashCharacter(this.rig, this.flash);
    if (keys.has('KeyA')) camYaw += 1.15 * dt;
    if (keys.has('KeyD')) camYaw -= 1.15 * dt;
    this.yaw = dampAngle(this.yaw, camYaw, 2.0, dt);

    let targetSpeed = 8.6;
    if (keys.has('KeyW')) targetSpeed = 11.8;
    else if (keys.has('KeyS')) targetSpeed = 6.2;
    this.glideSpeed = damp(this.glideSpeed, targetSpeed, 1.5, dt);

    const step = this.glideSpeed * dt;
    this.pos.x += Math.sin(this.yaw) * step;
    this.pos.z += Math.cos(this.yaw) * step;
    const rr = Math.hypot(this.pos.x, this.pos.z);
    if (rr > PLAY_RADIUS - 1.6) {
      this.pos.x *= (PLAY_RADIUS - 1.6) / rr;
      this.pos.z *= (PLAY_RADIUS - 1.6) / rr;
      this.glideSpeed *= 0.9;
    }
    resolvePlayer(this.pos);

    this.velY = damp(this.velY, -0.92, 1.4, dt);
    this.pos.y += this.velY * dt;

    // inclina o corpo e a asa de leve para o voo parecer planeado
    this.rig.visual.rotation.x = 0.12;
    this.rig.visual.rotation.z = clamp(angleDelta(this.yaw, camYaw) * -0.55, -0.28, 0.28);

    const ground = supportHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.25);
    // nos primeiros instantes o impulso tira o jogador da rampa; depois o
    // pouso é detectado normalmente.
    if (this.glideT > 0.32 && this.pos.y <= ground + 0.04) {
      this.pos.y = ground;
      this.endGlide(true);
      return;
    }

    animateArcher(this.rig, {
      gliding: true,
      grounded: false,
      time,
      dt,
    });
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;

    const gg = verticalWorld.glider.group;
    gg.position.set(this.pos.x, this.pos.y + 2.25, this.pos.z);
    gg.rotation.set(0, this.yaw, this.rig.visual.rotation.z * 0.6);
    gg.visible = true;
  }

  bowWorldPosition(out) {
    this.rig.root.updateMatrixWorld(true);
    return this.rig.bow.getWorldPosition(out);
  }

  takeHit(amount = 1) {
    if (this.invuln > 0 || this.dead) return;
    this.invuln = 0.4;
    this.health = Math.max(0, this.health - amount);
    this.flash = 0.8;
    this.hitTimer = 0.55;
    this.hitHead = amount > 1;
    audio.hurt();
    addShake(amount > 1 ? 0.75 : 0.5);
    vignetteFlash(amount > 1 ? 0.85 : 0.6);
    updateHearts(this.health);
    flashPortrait();
    if (this.health <= 0) {
      if (this.gliding) this.endGlide(false);
      this.dead = true;
      this.deathT = 0;
      this.deathClip = Math.random() < 0.5 ? 'standing death forward 01' : 'standing death backward 01';
      triggerLoss();
    }
  }

  dash() {
    if (this.dead || this.fainted || this.dashCooldown > 0) return;
    this.dashCooldown = DASH_COOLDOWN;
    this.dashTimer = DASH_DURATION;
    let dx;
    let dz;
    if (this.moveDir.lengthSq() > 0.02) {
      dx = this.moveDir.x;
      dz = this.moveDir.y;
    } else {
      dx = Math.sin(camYaw);
      dz = Math.cos(camYaw);
    }
    const len = Math.hypot(dx, dz) || 1;
    this.dashVel.set((dx / len) * DASH_SPEED, (dz / len) * DASH_SPEED);
    audio.dash();
  }

  faint() {
    this.fainted = true;
    this.faintTimer = FAINT_DOWN_TIME;
    this.charging = false;
    this.charge = 0;
    this.holdTime = 0;
    this.draw = 0;
    this.aimBlend = 0;
    this.recoilTimer = 0;
    this.hitTimer = 0;
    this.landTimer = 0;
    this.shoveAnimTimer = 0;
    audio.faint();
    addShake(0.35);
    vignetteFlash(0.4);
    animateArcher(this.rig, {
      fainted: true,
      faintClip: this.faintClip,
      faintTimeScale: this.faintTimeScale,
      time: 0,
      dt: 0,
    });
    setNockedVisible(this.rig, false);
    spawnBurst(new THREE.Vector3(this.pos.x, this.pos.y + 0.3, this.pos.z), [0x9a917c, 0x7b7462], 6, { speed: 1.6, gravity: -6 });
  }
}

function resolvePlayer(pos) {
  for (const c of world.colliders) {
    if (!colliderActiveAtY(c, pos.y)) continue;
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const min = PLAYER_RADIUS + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min) {
      const d = Math.sqrt(d2) || 0.001;
      const push = (min - d) / d;
      pos.x += dx * push;
      pos.z += dz * push;
    }
  }
  for (const e of enemies) {
    if (!e.alive) continue;
    if (Math.abs(e.pos.y - pos.y) > 1.9) continue;
    const dx = pos.x - e.pos.x;
    const dz = pos.z - e.pos.z;
    const min = PLAYER_RADIUS + 0.5;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min) {
      const d = Math.sqrt(d2) || 0.001;
      const push = (min - d) / d;
      pos.x += dx * push;
      pos.z += dz * push;
    }
  }
  const r = Math.hypot(pos.x, pos.z);
  if (r > PLAY_RADIUS) {
    pos.x *= PLAY_RADIUS / r;
    pos.z *= PLAY_RADIUS / r;
  }
}

// ---- Arqueiro inimigo ----------------------------------------------------
let alertTexture = null;
function getAlertTexture() {
  if (alertTexture) return alertTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff7352';
  ctx.font = 'bold 48px Georgia';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 32, 34);
  alertTexture = new THREE.CanvasTexture(canvas);
  alertTexture.colorSpace = THREE.SRGBColorSpace;
  return alertTexture;
}

function createAlertMark() {
  const mat = new THREE.SpriteMaterial({ map: getAlertTexture(), transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.6, 0.6, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function createAimLine() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xff7352, transparent: true, opacity: 0, depthWrite: false });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  return line;
}

const VISION_SEGMENTS = 14;
function createVisionCone() {
  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array((VISION_SEGMENTS + 2) * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  const idx = [];
  for (let i = 0; i < VISION_SEGMENTS; i++) idx.push(0, i + 1, i + 2);
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffb463,
    transparent: true,
    opacity: 0.055,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;

  // Borda do cone: mesma posição, sem os triângulos (contorno bem legível).
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', geo.attributes.position);
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xffc27a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    depthTest: false,
  });
  const outline = new THREE.LineLoop(lineGeo, lineMat);
  outline.frustumCulled = false;
  outline.renderOrder = 4;
  mesh.add(outline);
  return mesh;
}

function enemyVisionRange(e) {
  return DETECT_RANGE * (player && player.crouching ? VISION_CROUCH_FACTOR : 1);
}

function enemyHasLineOfSight(e) {
  if (!player) return false;
  const ax = e.pos.x, az = e.pos.z;
  const dx = player.pos.x - ax, dz = player.pos.z - az;
  const len = Math.hypot(dx, dz) || 1;
  // Objetos do cenário bloqueiam a visão (é o que permite usar cobertura).
  for (const c of world.colliders) {
    const t = ((c.x - ax) * dx + (c.z - az) * dz) / (len * len);
    if (t <= 0.02 || t >= 0.98) continue;
    const ly = (e.pos.y + 1.6) + (player.pos.y + (player.crouching ? 0.95 : 1.25) - (e.pos.y + 1.6)) * t;
    if (!colliderActiveAtY(c, ly)) continue;
    const px = ax + dx * t, pz = az + dz * t;
    if (Math.hypot(px - c.x, pz - c.z) < c.r * 0.9) return false;
  }
  // O relevo também pode esconder o jogador.
  const eyeY = e.pos.y + 1.6;
  const targetY = player.pos.y + (player.crouching ? 0.95 : 1.25);
  for (let t = 0.12; t < 0.95; t += 0.1) {
    if (terrainHeight(ax + dx * t, az + dz * t) + 0.18 > eyeY + (targetY - eyeY) * t) return false;
  }
  return true;
}

function enemyCanSeePlayer(e) {
  if (!player || player.dead) return false;
  const dx = player.pos.x - e.pos.x, dz = player.pos.z - e.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > enemyVisionRange(e)) return false;
  if (dist > VISION_NEAR) {
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    if ((dx * fx + dz * fz) / (dist || 1) < Math.cos(VISION_HALF_ANGLE)) return false;
  }
  return enemyHasLineOfSight(e);
}

function updateVisionCone(e, active) {
  // No mundo, o cone aparece só no modo furtivo (agachado); o mapa mostra sempre.
  if (!active || e.alerted || killCam || !player.crouching || e.anchored) {
    e.visionCone.visible = false;
    return;
  }
  e.visionCone.visible = true;
  const arr = e.visionCone.geometry.attributes.position.array;
  const range = enemyVisionRange(e);
  arr[0] = e.pos.x; arr[1] = e.pos.y + 0.18; arr[2] = e.pos.z;
  const a0 = e.yaw - VISION_HALF_ANGLE;
  for (let i = 0; i <= VISION_SEGMENTS; i++) {
    const a = a0 + (VISION_HALF_ANGLE * 2 * i) / VISION_SEGMENTS;
    const px = e.pos.x + Math.sin(a) * range;
    const pz = e.pos.z + Math.cos(a) * range;
    const j = (i + 1) * 3;
    arr[j] = px;
    // Arqueiros de copa projetam o cone no plano do deck; os do chão
    // continuam colados ao relevo.
    arr[j + 1] = e.anchored ? e.pos.y + 0.18 : terrainHeight(px, pz) + 0.18;
    arr[j + 2] = pz;
  }
  e.visionCone.geometry.attributes.position.needsUpdate = true;
}

function createHealthBar() {
  const group = new THREE.Group();
  const bg = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 0.14),
    new THREE.MeshBasicMaterial({ color: 0x160f0a, transparent: true, opacity: 0.72, depthWrite: false }),
  );
  const fill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.22, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xe75e3d, depthWrite: false }),
  );
  fill.position.z = 0.002;
  group.add(bg, fill);
  group.renderOrder = 20;
  return { group, fill, bg, width: 1.22 };
}

class Archer {
  constructor(spawn, index) {
    this.index = index;
    const homeY = spawn.y !== undefined ? spawn.y : terrainHeight(spawn.x, spawn.z);
    this.home = new THREE.Vector3(spawn.x, homeY, spawn.z);
    this.anchored = !!spawn.anchored;
    this.level = spawn.level || 0;
    this.homeYaw = spawn.yaw !== undefined ? spawn.yaw : null;
    this.aggression = 1 + Math.min(2, this.level) * 0.13;
    this.spawnKind = spawn.type || 'ground';
    this.rig = createArcher({ enemy: true });
    scene.add(this.rig.root);
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;
    this.walkPhase = 0;
    this.moveAmount = 0;
    this.alive = true;
    this.alerted = false;
    this.hp = 100;
    this.stagger = 0;
    this.flash = 0;
    this.idleTimer = 1;
    this.idleTarget = new THREE.Vector3();
    this.cooldown = 1.2 + Math.random() * 1.4;
    this.drawing = false;
    this.draw = 0;
    this.hitTimer = 0;
    this.hitHead = false;
    this.recoilTimer = 0;
    this.deathClip = this.index % 2 ? 'standing death forward 01' : 'standing death backward 01';
    this.deathTimeScale = 1.8;
    this.drawDuration = 1.15;
    this.strafeDir = 1;
    this.strafeTimer = 1.5;
    this.deathT = 0;
    this.alertMarkTimer = 0;
    this.knock = new THREE.Vector2();
    this.bar = createHealthBar();
    scene.add(this.bar.group);
    this.aimLine = createAimLine();
    scene.add(this.aimLine);
    this.visionCone = createVisionCone();
    scene.add(this.visionCone);
    this.alertMark = createAlertMark();
    scene.add(this.alertMark);
    this.reset();
  }

  reset() {
    this.pos.set(this.home.x, this.home.y, this.home.z);
    this.alive = true;
    this.alerted = false;
    this.hp = 100;
    this.stagger = 0;
    this.flash = 0;
    this.idleTimer = 1;
    this.cooldown = 1.2 + Math.random() * 1.4;
    this.drawing = false;
    this.draw = 0;
    this.hitTimer = 0;
    this.hitHead = false;
    this.recoilTimer = 0;
    this.deathClip = this.index % 2 ? 'standing death forward 01' : 'standing death backward 01';
    this.deathTimeScale = 1.8;
    this.deathT = 0;
    this.knock.set(0, 0);
    this.yaw = this.anchored && this.homeYaw !== null ? this.homeYaw : Math.random() * Math.PI * 2;
    this.rig.root.visible = true;
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    this.rig.visual.rotation.set(0, 0, 0);
    this.rig.visual.position.set(0, 0, 0);
    this.rig.visual.scale.set(1, 1, 1);
    this.bar.group.visible = false;
    this.aimLine.visible = false;
    this.visionCone.visible = false;
    this.alertMark.visible = false;
    this.updateBar();
  }

  alert() {
    if (!this.alive || this.alerted) return;
    this.alerted = true;
    this.cooldown = 0.9 + Math.random() * 0.8;
    this.alertMark.visible = true;
    this.alertMarkTimer = 0.9;
    this.bar.group.visible = true;
    this.updateBar();
    audio.alert(spatialVolume(Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z)));
  }

  updateBar() {
    const ratio = clamp(this.hp / 100, 0, 1);
    this.bar.fill.scale.x = ratio;
    this.bar.fill.position.x = -(this.bar.width / 2) * (1 - ratio);
  }

  takeDamage(dmg, point, headshot = false) {
    if (!this.alive) return false;
    this.hp -= dmg;
    this.flash = 0.6;
    this.stagger = 0.22;
    this.alerted = true;
    this.drawing = false;
    this.draw = 0;
    this.hitTimer = 0.42;
    this.hitHead = headshot;
    this.recoilTimer = 0;
    this.bar.group.visible = true;
    this.updateBar();
    const vol = spatialVolume(Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z));
    if (headshot) audio.headshot(vol); else audio.hit(vol);
    if (this.hp <= 0) {
      this.die(point);
      return true;
    }
    spawnBurst(point, [0xffb24a, 0xffe07a, 0xff8a3c], 8);
    return true;
  }

  die(point) {
    this.alive = false;
    this.deathT = 0;
    this.aimLine.visible = false;
    this.visionCone.visible = false;
    this.bar.group.visible = false;
    this.alertMark.visible = false;
    this.rig.visual.rotation.x = 0;
    state.kills++;
    audio.kill();
    spawnLeafBurst(new THREE.Vector3(point.x, this.pos.y + 1.3, point.z));
    // Todo inimigo derrotado solta exatamente uma flecha coletável.
    dropArrowPickup(this.pos.x + Math.cos(this.yaw + 1.2) * 0.45, this.pos.y,
      this.pos.z + Math.sin(this.yaw + 1.2) * 0.45, 1, 'enemy');
    updateHUD();
    if (state.kills >= enemies.length) triggerWin();
  }

  update(dt, time, active) {
    if (!this.alive) {
      this.deathT += dt;
      if (this.rig.kind === 'glb') {
        animateArcher(this.rig, {
          dead: true,
          deathClip: this.deathClip,
          deathTimeScale: this.deathTimeScale,
          time, dt,
        });
      } else {
        const t = clamp(this.deathT / 0.45, 0, 1);
        this.rig.visual.rotation.x = -1.35 * t;
        if (this.deathT > 0.55) this.rig.root.position.y = this.pos.y - (this.deathT - 0.55) * 0.9;
      }
      if (this.deathT > 3.4) this.rig.root.visible = false;
      this.rig.root.rotation.y = this.yaw;
      return;
    }

    this.flash = Math.max(0, this.flash - dt * 3);
    this.hitTimer = Math.max(0, this.hitTimer - dt);
    this.recoilTimer = Math.max(0, this.recoilTimer - dt);
    if (this.flash > 0) flashCharacter(this.rig, this.flash);

    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const toPlayerYaw = Math.atan2(dx, dz);

    // Detecção por visão: cone frontal + alcance + linha de visão (cobertura).
    if (active && !this.alerted && !player.dead && state.endTimer <= 0 && enemyCanSeePlayer(this)) {
      this.alert();
    }
    updateVisionCone(this, active);

    if (this.alertMarkTimer > 0) {
      this.alertMarkTimer -= dt;
      if (this.alertMarkTimer <= 0) this.alertMark.visible = false;
    }

    let moveX = 0;
    let moveZ = 0;
    let speed = 0;

    if (!this.alerted) {
      // Vagueia perto de casa.
      this.idleTimer -= dt;
      if (this.idleTimer <= 0) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * 2.6;
        this.idleTarget.set(this.home.x + Math.cos(a) * rr, 0, this.home.z + Math.sin(a) * rr);
        this.idleTimer = 2 + Math.random() * 3;
      }
      const tdx = this.idleTarget.x - this.pos.x;
      const tdz = this.idleTarget.z - this.pos.z;
      const td = Math.hypot(tdx, tdz);
      if (td > 0.5) {
        moveX = tdx / td;
        moveZ = tdz / td;
        speed = 0.9;
      } else {
        this.idleTimer = Math.min(this.idleTimer, 0.8);
      }
      this.yaw = dampAngle(this.yaw, Math.atan2(tdx, tdz), 8, dt);
      if (this.anchored) {
        // Sentinela de deck: varre o horizonte de fora para dentro.
        this.yaw = this.homeYaw + Math.sin(time * 0.45 + this.index * 1.3) * 0.55;
      }
    } else {
      this.yaw = dampAngle(this.yaw, toPlayerYaw, 12, dt);
      const distHome = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
      if (this.stagger > 0) {
        this.stagger -= dt;
      } else {
        if (this.drawing) {
          this.draw += dt;
          this.strafeTimer -= dt;
          if (this.strafeTimer <= 0) {
            this.strafeTimer = 1.2 + Math.random() * 1.4;
            this.strafeDir *= -1;
          }
          moveX = -dz / (horiz || 1) * this.strafeDir;
          moveZ = dx / (horiz || 1) * this.strafeDir;
          speed = 1.5;
          if (this.draw >= this.drawDuration) this.fire();
        } else {
          this.cooldown -= dt;
          if (horiz < 9) {
            moveX = -dx / (horiz || 1);
            moveZ = -dz / (horiz || 1);
            speed = 3.1;
          } else if (horiz > 19 && distHome < LEASH_RANGE) {
            moveX = dx / horiz;
            moveZ = dz / horiz;
            speed = 2.7;
          } else {
            this.strafeTimer -= dt;
            if (this.strafeTimer <= 0) {
              this.strafeTimer = 1.2 + Math.random() * 1.4;
              this.strafeDir *= -1;
            }
            moveX = -dz / (horiz || 1) * this.strafeDir;
            moveZ = dx / (horiz || 1) * this.strafeDir;
            speed = 1.6;
          }
          if (this.cooldown <= 0 && horiz < 19 && !player.dead) {
            this.drawing = true;
            this.draw = 0;
            this.drawDuration = clamp(1.45 - horiz * 0.008, 1.0, 1.5) / this.aggression;
          }
        }
      }
    }

    // Movimento (com empurrão do jogador).
    if (this.anchored) {
      // Guarda de deck/plataforma: mantém a posição e o posto; não cai
      // quando o jogador empurra, mas continua mirando e atirando.
      this.pos.set(this.home.x, this.home.y, this.home.z);
      this.knock.set(0, 0);
      speed = 0;
      moveX = 0;
      moveZ = 0;
    } else {
      const prevX = this.pos.x;
      const prevZ = this.pos.z;
      if (this.knock.lengthSq() > 0.02) {
        this.pos.x += this.knock.x * dt;
        this.pos.z += this.knock.y * dt;
        this.knock.multiplyScalar(Math.exp(-6 * dt));
        if (this.knock.lengthSq() < 0.04) this.knock.set(0, 0);
      } else {
        this.pos.x += moveX * speed * dt;
        this.pos.z += moveZ * speed * dt;
      }
      resolveEnemy(this, prevX, prevZ);
      const r = Math.hypot(this.pos.x, this.pos.z);
      if (r > PLAY_RADIUS) {
        this.pos.x *= PLAY_RADIUS / r;
        this.pos.z *= PLAY_RADIUS / r;
      }
      this.pos.y = terrainHeight(this.pos.x, this.pos.z);
    }
    this.speed = speed;
    this.moveAmount = clamp(speed / 3, 0, 1);
    if (speed > 0.4) this.walkPhase += dt * (4 + speed * 1.4);

    const drawBlend = this.drawing ? clamp(this.draw / this.drawDuration, 0, 1) : 0;
    const fwdMove = moveX * Math.sin(this.yaw) + moveZ * Math.cos(this.yaw);
    const rightMove = moveX * -Math.cos(this.yaw) + moveZ * Math.sin(this.yaw);

    animateArcher(this.rig, {
      walkPhase: this.walkPhase,
      move: this.moveAmount,
      moveX: rightMove,
      moveZ: fwdMove,
      charging: this.drawing,
      holdTime: this.draw,
      charge: drawBlend,
      recoil: this.recoilTimer,
      hit: this.hitTimer,
      hitHead: this.hitHead,
      grounded: true,
      time,
      dt,
    });
    setNockedVisible(this.rig, this.alerted && (this.drawing || this.cooldown < 0.15));

    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;

    // Barra de vida (billboard).
    if (this.bar.group.visible) {
      this.bar.group.position.set(this.pos.x, this.pos.y + 2.85, this.pos.z);
      this.bar.group.quaternion.copy(camera.quaternion);
      const s = clamp(horiz / 16, 0.7, 1.15);
      this.bar.group.scale.setScalar(s);
    }

    // Linha de mira.
    if (this.drawing && this.aimLine) {
      const start = new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z).addScaledVector(
        new THREE.Vector3(dx, 0, dz).normalize(),
        0.7,
      );
      const end = new THREE.Vector3(player.pos.x, player.pos.y + 1.25, player.pos.z);
      const attr = this.aimLine.geometry.attributes.position;
      attr.setXYZ(0, start.x, start.y, start.z);
      attr.setXYZ(1, end.x, end.y, end.z);
      attr.needsUpdate = true;
      this.aimLine.visible = true;
      this.aimLine.material.opacity = clamp(this.draw / this.drawDuration * 1.4, 0, 1) * 0.55;
    } else if (this.aimLine) {
      this.aimLine.visible = false;
    }
  }

  applyKnockback(x, z) {
    this.knock.set(x, z);
    this.stagger = Math.max(this.stagger, 0.18);
  }

  interruptDraw() {
    if (this.drawing) {
      this.drawing = false;
      this.draw = 0;
      this.cooldown = 0.9;
    }
  }

  fire() {
    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const dirHoriz = new THREE.Vector3(dx / (horiz || 1), 0, dz / (horiz || 1));
    const origin = new THREE.Vector3(this.pos.x, this.pos.y + 1.6, this.pos.z).addScaledVector(dirHoriz, 0.6);
    const lead = (horiz / 25) * 0.5;
    const target = new THREE.Vector3(player.pos.x, player.pos.y + 1.25, player.pos.z).addScaledVector(player.vel, lead);
    const dir = solveBallistic(origin, target, 25, 2.2);
    // Dispersão para dar chance de esquiva.
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.05);
    dir.y += (Math.random() - 0.5) * 0.02;
    dir.normalize();
    spawnArrow('enemy', origin, dir, 25, 2.2, 1, this);
    audio.enemyShoot(spatialVolume(horiz));
    this.drawing = false;
    this.draw = 0;
    this.recoilTimer = 0.7;
    this.cooldown = (1.3 + Math.random() * 1.1) / this.aggression;
  }
}

function resolveEnemy(e, prevX, prevZ) {
  // Reverte se entrou na água.
  if (waterDepth(e.pos.x, e.pos.z) > 0.1) {
    e.pos.x = prevX;
    e.pos.z = prevZ;
  }
  for (const c of world.colliders) {
    if (!colliderActiveAtY(c, e.pos.y)) continue;
    const dx = e.pos.x - c.x;
    const dz = e.pos.z - c.z;
    const min = 0.45 + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min) {
      const d = Math.sqrt(d2) || 0.001;
      const push = (min - d) / d;
      e.pos.x += dx * push;
      e.pos.z += dz * push;
    }
  }
  for (const other of enemies) {
    if (other === e || !other.alive) continue;
    if (Math.abs(e.pos.y - other.pos.y) > 1.9) continue;
    const dx = e.pos.x - other.pos.x;
    const dz = e.pos.z - other.pos.z;
    const min = 0.9;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min) {
      const d = Math.sqrt(d2) || 0.001;
      const push = (min - d) / d;
      e.pos.x += dx * push;
      e.pos.z += dz * push;
    }
  }
  // Não atravessa o jogador (a não ser que esteja em outro patamar).
  const pdx = e.pos.x - player.pos.x;
  const pdz = e.pos.z - player.pos.z;
  const pmin = 0.95;
  const pd2 = pdx * pdx + pdz * pdz;
  if (Math.abs(e.pos.y - player.pos.y) <= 1.9 && pd2 < pmin * pmin) {
    const d = Math.sqrt(pd2) || 0.001;
    const push = (pmin - d) / d;
    e.pos.x += pdx * push;
    e.pos.z += pdz * push;
  }
}

function spatialVolume(dist) {
  return clamp(1 - dist / 55, 0, 1);
}

// ---- Câmera --------------------------------------------------------------
function updateCamera(dt, realDt) {
  if (debugCam) {
    camYaw = debugCam.yaw;
    camPitch = debugCam.pitch;
    camDist = debugCam.dist;
  }
  const gl = player.gliding;
  const target = new THREE.Vector3(player.pos.x, player.pos.y + (gl ? 2.05 : 1.55), player.pos.z);
  const right = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw));
  target.addScaledVector(right, CAM_SHOULDER);
  const cosP = Math.cos(camPitch);
  const sinP = Math.sin(camPitch);
  const dir = new THREE.Vector3(Math.sin(camYaw) * cosP, -sinP, Math.cos(camYaw) * cosP);
  const desired = target.clone().sub(dir.clone().multiplyScalar(gl ? 6.8 : camDist));

  const ground = supportHeightAt(desired.x, desired.z, desired.y + 3.0) + 0.45;
  if (desired.y < ground) desired.y = ground;
  const cr = Math.hypot(desired.x, desired.z);
  if (cr > PLAY_RADIUS + 8) {
    desired.x *= (PLAY_RADIUS + 8) / cr;
    desired.z *= (PLAY_RADIUS + 8) / cr;
  }

  if (camShake > 0) {
    camShake = Math.max(0, camShake - dt * 2.4);
    desired.x += (Math.random() - 0.5) * camShake * 0.5;
    desired.y += (Math.random() - 0.5) * camShake * 0.5;
    desired.z += (Math.random() - 0.5) * camShake * 0.5;
  }

  camera.position.lerp(desired, 1 - Math.exp(-16 * dt));
  camera.lookAt(target);

  const zoomRatio = player.charging && !player.dead && !player.fainted && !gl ? clamp(player.charge / MAX_CHARGE, 0, 1) : 0;
  const targetFov = gl ? 66 : lerp(BASE_FOV, BASE_FOV * MAX_ZOOM, zoomRatio);
  currentFov = damp(currentFov, targetFov, 12, realDt);
  camera.fov = currentFov;
  camera.updateProjectionMatrix();
}

function updateKillCamCamera(realDt, snap = false) {
  const a = killCam.arrow;
  const p = a.mesh.position;
  const v = new THREE.Vector3(0, 0, 1).applyQuaternion(a.mesh.quaternion).normalize();
  const side = new THREE.Vector3(-v.z, 0, v.x);
  if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
  else side.normalize();
  const desired = new THREE.Vector3(
    p.x - v.x * 2.8 + side.x * 1.35,
    p.y + 0.85,
    p.z - v.z * 2.8 + side.z * 1.35,
  );
  const ground = surfaceHeight(desired.x, desired.z) + 0.3;
  if (desired.y < ground) desired.y = ground;
  if (snap) camera.position.copy(desired);
  else camera.position.lerp(desired, 1 - Math.exp(-8 * realDt));
  camera.lookAt(p.x + v.x * 1.5, p.y + 0.12, p.z + v.z * 1.5);
  currentFov = snap ? 42 : damp(currentFov, 42, 4, realDt);
  camera.fov = currentFov;
  camera.updateProjectionMatrix();
}

// A câmera de headshot só é iniciada AQUI, depois que a colisão da flecha
// com a cabeça foi confirmada pelo próprio updateArrows. Antes havia uma
// previsão que disparava a câmera em tiros que acabavam passando de lado.
function startHeadshotReplay(a, e, dmg, impact) {
  const all = (a.path && a.path.length ? a.path.slice() : [a.mesh.position.clone()]);
  all.push(impact.clone());
  // Remonta os últimos ~15 m do voo (30 amostras no máximo).
  let start = all.length - 1;
  let total = 0;
  while (start > 0) {
    total += all[start].distanceTo(all[start - 1]);
    start--;
    if (total >= 15 || all.length - start >= 30) break;
  }
  const pts = all.slice(start).filter((p, i, arr) => i === 0 || p.distanceToSquared(arr[i - 1]) > 1e-8);
  if (pts.length < 2) pts.push(impact.clone());
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += pts[i].distanceTo(pts[i - 1]);
  const duration = clamp(length * 0.085, 0.65, 1.25);
  killCam = {
    arrow: a, enemy: e, damage: dmg, impact: impact.clone(), pts,
    t: 0, duration, hold: 0.2, holdT: 0, started: false, camStarted: false,
  };
  state.mode = 'killcam';
  for (const en of enemies) en.visionCone.visible = false;
  a.trail.history = [];
  a.trail.line.visible = true;
}

function updateKillCamReplay(realDt) {
  const kc = killCam;
  if (!kc) { state.mode = 'playing'; return; }
  const a = kc.arrow;
  const n = kc.pts.length;
  if (!kc.started) {
    kc.started = true;
    a.trail.history = [];
  }
  if (kc.t < kc.duration) {
    kc.t = Math.min(kc.duration, kc.t + realDt);
    const f = (kc.t / kc.duration) * (n - 1);
    const i0 = Math.min(n - 2, Math.floor(f));
    const i1 = i0 + 1;
    const fr = clamp(f - i0, 0, 1);
    a.mesh.position.lerpVectors(kc.pts[i0], kc.pts[i1], fr);
    const dir = new THREE.Vector3().subVectors(kc.pts[i1], kc.pts[i0]);
    if (dir.lengthSq() > 1e-8) a.mesh.quaternion.setFromUnitVectors(FORWARD, dir.normalize());
    updateTrail(a);
    updateKillCamCamera(realDt, !kc.camStarted);
    kc.camStarted = true;
  } else {
    kc.holdT += realDt;
    updateKillCamCamera(realDt);
    if (kc.holdT >= kc.hold) finishHeadshotReplay(kc);
  }
}

function finishHeadshotReplay(kc) {
  if (killCam !== kc) return;
  killCam = null;
  state.mode = 'playing';
  const a = kc.arrow, e = kc.enemy;
  state.hits++;
  hitmarker();
  addShake(0.24);
  spawnBurst(kc.impact, [0xffe07a, 0xfff3c0, 0xff7a4a], 12, { speed: 3.2, gravity: -5 });
  e.takeDamage(kc.damage, kc.impact, true);
  removeArrow(a);
}

function updateSunlight(targetPos) {
  world.sun.position.copy(targetPos).addScaledVector(SUN_DIR, 70);
  world.sun.target.position.copy(targetPos);
  world.sun.target.updateMatrixWorld();
}

function addShake(v) {
  camShake = Math.max(camShake, v);
}

function computeTimeScale() {
  if (player && player.charging && !player.dead && !player.fainted && state.mode === 'playing') {
    const ratio = clamp(player.charge / MAX_CHARGE, 0, 1);
    return 1 - (1 - SLOW_MIN) * Math.pow(ratio, 3);
  }
  return 1;
}

// ---- HUD (canvas 2D na resolução lógica do PS1) ---------------------------
const HUDC = {
  bg: '#17132e',
  border: '#c7d3fa',
  gold: '#ffd36a',
  cream: '#f4ead4',
  light: '#e8e2ff',
  dark: '#06030f',
  card: '#c5d2f6',
  cardLine: '#14112b',
  cardText: '#1e2044',
  clockBg: '#1e2148',
  clockLine: '#0f0e25',
  statusText: '#17142d',
  heart: '#ff4f68',
  heartEmpty: 'rgba(76, 66, 114, 0.55)',
};

const HUD_HEART_BMP = [
  '.##...##.',
  '####.####',
  '#########',
  '#########',
  '.#######.',
  '..#####..',
  '...###...',
  '....#....',
];
const HUD_STAR_BMP = [
  '....#....',
  '...#.#...',
  '..#...#..',
  '.#..#..#.',
  '#########',
  '.#..#..#.',
  '..#...#..',
  '...#.#...',
  '....#....',
];
const HUD_SUN_BMP = [
  '....#....',
  '.#..#..#.',
  '..#.#.#..',
  '...###...',
  '##.###.##',
  '...###...',
  '..#.#.#..',
  '.#..#..#.',
  '....#....',
];
const HUD_SPEAKER_BMP = [
  '..##....',
  '.###..#.',
  '####.#.#',
  '####.#.#',
  '####.#.#',
  '.###..#.',
  '..##....',
];

const HUD_ARROW_BMP = [
  '.....#.',
  '....##.',
  '#######',
  '....##.',
  '.....#.',
];

const HUD_TIP_TEXT = 'Segure o botão direito para prender a respiração e carregar a flecha. Solte para atirar — se prender demais, você desmaia!';
const HUD_CONTROLS_TEXT = 'WASD mover · Mouse mirar · Segure dir. p/ armar · Solte p/ atirar · Clique esq. empurra · Shift dash · Espaço pular · E planador no topo / escadinhas';

const hudState = {
  visible: false,
  shownAt: 0,
  lostHeart: -1,
  heartLostAt: 0,
  portraitFlashAt: 0,
  vignetteFrom: 0,
  vignetteAt: 0,
  ammoFlashAt: 0,
  hitmarkerAt: 0,
  tipVisible: false,
  tipShownAt: 0,
  tipHiddenAt: 0,
  toastText: '',
  toastVisible: false,
  toastShownAt: 0,
  toastHiddenAt: 0,
  weekday: '',
  date: '',
  clock: '18:40',
  status: 'Calmo',
  reticleEnemy: false,
  reticleAiming: false,
  reticleCharged: false,
  chargeShow: false,
  chargeRatio: 0,
};

function updateHearts(justLost = -1) {
  if (justLost >= 0) {
    hudState.lostHeart = justLost;
    hudState.heartLostAt = performance.now();
  } else {
    hudState.lostHeart = -1;
    hudState.heartLostAt = 0;
  }
}

function flashPortrait() {
  hudState.portraitFlashAt = performance.now();
}

function setHudDate() {
  const now = new Date();
  const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  hudState.weekday = days[now.getDay()];
  hudState.date = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;
}

let lastClockText = '';
let lastStatusText = '';

function updateCozyHud() {
  const total = Math.floor(18 * 60 + 40 + state.playTime * 0.25) % 1440;
  const text = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  if (text !== lastClockText) {
    lastClockText = text;
    hudState.clock = text;
  }
  let status = 'Calmo';
  if (state.mode === 'playing') {
    if (player.fainted) status = 'Desmaiado';
    else if (player.dead) status = 'Caído';
    else if (player.gliding) status = 'Planando';
    else if (player.charging) {
      if (player.holdTime >= FAINT_TIME - 0.7) status = 'Sem ar!';
      else if (player.charge >= MAX_CHARGE) status = 'Carga máx.';
      else status = 'Mirando';
    } else if (player.crouching) status = 'Furtivo';
    else if (player.health <= 2) status = 'Ferido';
  } else if (state.mode === 'paused') status = 'Pausa';
  if (status !== lastStatusText) {
    lastStatusText = status;
    hudState.status = status;
  }
}

function updateHUD() {
  updateHearts();
  // O contador é lido de state.kills no desenho; mantém o reset igual ao antigo.
}

function updateSoundLabels() {
  allSoundLabels().forEach((el) => {
    el.textContent = audio.enabled ? 'som ligado' : 'som desligado';
    el.classList.toggle('off', !audio.enabled);
  });
}

function showToast(text, ms = 1900) {
  hudState.toastText = text;
  hudState.toastShownAt = performance.now();
  hudState.toastVisible = true;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    hudState.toastVisible = false;
    hudState.toastHiddenAt = performance.now();
  }, ms);
}

function showTutorialTip() {
  hudState.tipVisible = true;
  hudState.tipShownAt = performance.now();
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    hudState.tipVisible = false;
    hudState.tipHiddenAt = performance.now();
  }, 5600);
}

function hideTutorialTip() {
  clearTimeout(tipTimer);
  if (hudState.tipVisible) {
    hudState.tipVisible = false;
    hudState.tipHiddenAt = performance.now();
  }
}

function vignetteFlash(v = 0.5) {
  hudState.vignetteFrom = v;
  hudState.vignetteAt = performance.now();
}

function hitmarker() {
  hudState.hitmarkerAt = performance.now();
}

function drawHudBox(ctx, x, y, w, h, line = HUDC.border, bg = HUDC.bg, bw = 2, shadow = 2) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  if (shadow > 0) {
    ctx.fillStyle = HUDC.dark;
    ctx.fillRect(x + shadow, y + shadow, w, h);
  }
  ctx.fillStyle = line;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(x + bw, y + bw, w - bw * 2, h - bw * 2);
}

function drawBitmap(ctx, rows, x, y, color) {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = color;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== '.') ctx.fillRect(x + c, y + r, 1, 1);
    }
  }
}

function hudWrapLines(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(test).width <= maxWidth) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function hudOctagonPath(ctx, x, y, s, ch) {
  ctx.beginPath();
  ctx.moveTo(x + ch, y);
  ctx.lineTo(x + s - ch, y);
  ctx.lineTo(x + s, y + ch);
  ctx.lineTo(x + s, y + s - ch);
  ctx.lineTo(x + s - ch, y + s);
  ctx.lineTo(x + ch, y + s);
  ctx.lineTo(x, y + s - ch);
  ctx.lineTo(x, y + ch);
  ctx.closePath();
}

function drawHudPortrait(ctx, x, y, s, now) {
  const since = now - hudState.portraitFlashAt;
  let dx = 0, dy = 0;
  if (since >= 0 && since < 420) {
    const frame = Math.min(5, Math.floor(since / 84));
    const off = [[0, 0], [-2, 1], [2, -1], [-1, 0], [1, 0], [0, 0]][frame];
    dx = off[0]; dy = off[1];
  }
  const px = x + dx, py = y + dy;
  ctx.save(); hudOctagonPath(ctx, px + 2, py + 2, s, 4); ctx.fillStyle = HUDC.dark; ctx.fill(); ctx.restore();
  ctx.save(); hudOctagonPath(ctx, px, py, s, 4); ctx.fillStyle = HUDC.card; ctx.fill(); ctx.restore();

  const inset = 2;
  ctx.save();
  hudOctagonPath(ctx, px + inset, py + inset, s - inset * 2, 3);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  if (portraitImage.complete && portraitImage.naturalWidth > 0) {
    ctx.drawImage(portraitImage, px + inset, py + inset, s - inset * 2, s - inset * 2);
  } else {
    ctx.fillStyle = '#1e1a38';
    ctx.fillRect(px + inset, py + inset, s - inset * 2, s - inset * 2);
  }
  if (since >= 0 && since < 550) {
    const a = 0.9 * (1 - since / 550);
    ctx.fillStyle = `rgba(255, 59, 53, ${a.toFixed(3)})`;
    ctx.fillRect(px, py, s, s);
  }
  ctx.restore();
}

function drawHudHearts(ctx, x, y, now) {
  const hp = player ? player.health : 0;
  for (let i = 0; i < MAX_HEALTH; i++) {
    const hx = x + i * 11;
    if (i < hp) {
      drawBitmap(ctx, HUD_HEART_BMP, hx, y, HUDC.heart);
    } else if (i === hudState.lostHeart) {
      const el = now - hudState.heartLostAt;
      if (el >= 0 && el < 550) {
        const step = Math.min(5, Math.floor(el / (550 / 6)));
        const p = step / 6;
        const scale = 1.35 - 0.95 * p;
        const alpha = 1 - 0.85 * p;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(hx + 4.5, y + 4.5);
        ctx.rotate(-0.14 + 0.21 * p);
        ctx.scale(scale, scale);
        drawBitmap(ctx, HUD_HEART_BMP, -4.5, -4, HUDC.heart);
        ctx.restore();
      }
    } else {
      drawBitmap(ctx, HUD_HEART_BMP, hx, y, HUDC.heartEmpty);
    }
  }
}

function drawHudTopLeft(ctx) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = "700 7px Silkscreen";
  ctx.fillStyle = HUDC.dark;
  ctx.fillText('VALE DAS FLECHAS', 9, 8);
  ctx.fillStyle = HUDC.light;
  ctx.fillText('VALE DAS FLECHAS', 8, 7);

  ctx.font = "400 4px 'Press Start 2P'";
  const label = 'ARQUEIROS';
  const lw = ctx.measureText(label).width;
  ctx.font = "700 11px Silkscreen";
  const num = String(state.kills);
  const nw = ctx.measureText(num).width;
  const totalEnemies = enemies.length || 6;
  const ofText = `/ ${totalEnemies}`;
  ctx.font = "400 10px VT323";
  const fw = ctx.measureText(ofText).width;
  const padX = 4, gapA = 3, gapB = 2;
  const sw = Math.ceil(padX * 2 + lw + gapA + Math.max(nw, 6) + gapB + fw);
  const sy = 17, sh = 16;
  drawHudBox(ctx, 8, sy, sw, sh);

  const midY = sy + sh / 2 + 0.5;
  const nx = 8 + padX + lw + gapA;
  ctx.textBaseline = 'middle';
  ctx.font = "400 4px 'Press Start 2P'";
  ctx.fillStyle = HUDC.border;
  ctx.fillText(label, 8 + padX, midY);
  ctx.font = "700 11px Silkscreen";
  ctx.fillStyle = HUDC.dark;
  ctx.fillText(num, nx + 1, midY + 1);
  ctx.fillStyle = HUDC.gold;
  ctx.fillText(num, nx, midY);
  ctx.font = "400 10px VT323";
  ctx.fillStyle = HUDC.light;
  ctx.fillText(ofText, nx + Math.max(nw, 6) + gapB, midY);

  // Contador de flechas: mesmo estilo dos outros blocos, com ícone.
  const ammo = player ? player.arrows : 0;
  const now = performance.now();
  const ammoLabel = 'FLECHAS';
  ctx.font = "400 4px 'Press Start 2P'";
  const alw = ctx.measureText(ammoLabel).width;
  ctx.font = "700 11px Silkscreen";
  const anum = String(ammo);
  const anw = ctx.measureText(anum).width;
  const iconW = 7;
  const aw = Math.ceil(padX * 2 + alw + gapA + iconW + gapB + Math.max(anw, 5));
  const ax = 8 + sw + 4;
  const flash = now - (hudState.ammoFlashAt || 0) < 280;
  drawHudBox(ctx, ax, sy, aw, sh, flash ? HUDC.gold : HUDC.border, HUDC.bg);
  ctx.textBaseline = 'middle';
  ctx.font = "400 4px 'Press Start 2P'";
  ctx.fillStyle = ammo === 0 ? '#d96a59' : HUDC.border;
  ctx.fillText(ammoLabel, ax + padX, midY);
  const amx = ax + padX + alw + gapA;
  drawBitmap(ctx, HUD_ARROW_BMP, amx, midY - 3, ammo === 0 ? '#d96a59' : HUDC.cream);
  ctx.font = "700 11px Silkscreen";
  ctx.fillStyle = HUDC.dark;
  ctx.fillText(anum, amx + iconW + gapB + 1, midY + 1);
  ctx.fillStyle = ammo === 0 ? '#ff5a4a' : HUDC.gold;
  ctx.fillText(anum, amx + iconW + gapB, midY);

  const soundY = sy + sh + 3;
  ctx.font = "700 5px Silkscreen";
  const soundText = audio.enabled ? 'SOM LIGADO' : 'SOM DESLIGADO';
  const tw = ctx.measureText(soundText).width;
  const shw = Math.ceil(3 + 8 + 3 + tw + 4);
  const shh = 13;
  drawHudBox(ctx, 8, soundY, shw, shh, HUDC.border, HUDC.bg, 2, 2);
  drawBitmap(ctx, HUD_SPEAKER_BMP, 11, soundY + 3, audio.enabled ? HUDC.cream : '#777092');
  ctx.font = "700 5px Silkscreen";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = audio.enabled ? HUDC.light : '#928cb0';
  ctx.fillText(soundText, 11 + 8 + 3, soundY + shh / 2 + 0.5);
}

function drawHudTopRight(ctx, w, now) {
  const avS = 36, gap = 4, margin = 8, top = 8;
  const avX = w - margin - avS, avY = top;
  const cardW = 68, cardH = 46;
  const cardX = avX - gap - cardW, cardY = top;

  ctx.fillStyle = HUDC.dark; ctx.fillRect(cardX + 2, cardY + 2, cardW, cardH);
  ctx.fillStyle = HUDC.cardLine; ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.fillStyle = HUDC.card; ctx.fillRect(cardX + 2, cardY + 2, cardW - 4, cardH - 4);

  ctx.save();
  ctx.beginPath(); ctx.rect(cardX + 2, cardY + 2, cardW - 4, cardH - 4); ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  for (let yy = 0; yy < cardH; yy += 4) {
    for (let xx = 0; xx < cardW; xx += 4) {
      if ((((xx / 4) | 0) + ((yy / 4) | 0)) % 2 === 0) ctx.fillRect(cardX + xx, cardY + yy, 4, 4);
    }
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(238, 240, 255, 0.85)';
  ctx.fillRect(cardX + 3, cardY + 3, cardW - 6, 1);
  ctx.fillRect(cardX + 3, cardY + 3, 1, cardH - 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(cardX + 3, cardY + cardH - 4, cardW - 6, 1);
  ctx.fillRect(cardX + cardW - 4, cardY + 3, 1, cardH - 6);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = HUDC.cardText;
  ctx.font = "700 6px Silkscreen";
  ctx.fillText((hudState.weekday || '').toUpperCase(), cardX + 5, cardY + 4);
  ctx.font = "700 10px Silkscreen";
  ctx.fillText(hudState.date, cardX + 5, cardY + 10);

  drawBitmap(ctx, HUD_STAR_BMP, cardX + cardW - 12, cardY + 3, '#3d4275');

  const ckx = cardX + 4, cky = cardY + 24, ckw = cardW - 8, ckh = 11;
  ctx.fillStyle = HUDC.clockLine; ctx.fillRect(ckx, cky, ckw, ckh);
  ctx.fillStyle = HUDC.clockBg; ctx.fillRect(ckx + 1, cky + 1, ckw - 2, ckh - 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "700 10px Silkscreen";
  ctx.fillStyle = '#0a081a';
  ctx.fillText(hudState.clock, Math.round(ckx + ckw / 2) + 1, cky + 6 + 1);
  ctx.fillStyle = HUDC.cream;
  ctx.fillText(hudState.clock, Math.round(ckx + ckw / 2), cky + 6);

  drawBitmap(ctx, HUD_SUN_BMP, cardX + 4, cardY + 36, '#e8a03c');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = "400 4px 'Press Start 2P'";
  ctx.fillStyle = '#343968';
  ctx.fillText('ENTARDECER', cardX + 4 + 9 + 3, cardY + 41);

  drawHudPortrait(ctx, avX, avY, avS, now);

  const st = (hudState.status || 'Calmo').toUpperCase();
  ctx.font = "700 5px Silkscreen";
  const stw = Math.max(avS, Math.ceil(ctx.measureText(st).width) + 8);
  const stx = Math.round(avX + avS / 2 - stw / 2);
  const sty = avY + avS + 4;
  drawHudBox(ctx, stx, sty, stw, 11, HUDC.cardLine, HUDC.card, 2, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = HUDC.statusText;
  ctx.font = "700 5px Silkscreen";
  ctx.fillText(st, Math.round(avX + avS / 2), sty + 6);

  drawHudHearts(ctx, cardX + 3, cardY + cardH + 3, now);
}

function drawHudReticle(ctx, w, h) {
  if (player && player.gliding) return;
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const size = hudState.reticleAiming ? 10 : 12;
  const half = size >> 1;
  const x = cx - half, y = cy - half;
  let color = '#ffffff';
  if (hudState.reticleEnemy) color = '#ff9b62';
  if (hudState.reticleCharged) color = '#ff5a4a';

  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(x + 1, y + 1, size, 2);
  ctx.fillRect(x + 1, y + size - 1, size, 2);
  ctx.fillRect(x + 1, y + 1, 2, size);
  ctx.fillRect(x + size - 1, y + 1, 2, size);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, size, 2);
  ctx.fillRect(x, y + size - 2, size, 2);
  ctx.fillRect(x, y, 2, size);
  ctx.fillRect(x + size - 2, y, 2, size);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(cx, cy, 2, 2);
  ctx.fillStyle = color;
  ctx.fillRect(cx - 1, cy - 1, 2, 2);
}

function drawHudCharge(ctx, w, h, now) {
  const bw = Math.round(w * 0.28), bh = 9;
  const full = hudState.chargeRatio >= 1;
  const vibr = full ? (Math.floor(now / 80) % 2 ? 1 : 0) : 0;
  const bx = Math.round((w - bw) / 2) + vibr;
  const by = h - 30;
  drawHudBox(ctx, bx, by, bw, bh, HUDC.cream, HUDC.bg, 2, 2);
  const innerW = bw - 4;
  const fillW = Math.round(innerW * clamp(hudState.chargeRatio, 0, 1));
  const c1 = full ? '#ff5a4a' : '#ffd36a';
  const c2 = full ? '#c93535' : '#e6a83f';
  for (let i = 0, seg = 0; i < fillW; i += 3, seg++) {
    ctx.fillStyle = seg % 2 ? c2 : c1;
    ctx.fillRect(bx + 2 + i, by + 2, Math.min(3, fillW - i), bh - 4);
  }
}

function drawHudTip(ctx, w, h, now) {
  let alpha;
  if (hudState.tipVisible) alpha = Math.min(1, (now - hudState.tipShownAt) / 350);
  else alpha = Math.max(0, 1 - (now - hudState.tipHiddenAt) / 350);
  if (alpha <= 0.01) return 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "400 12px VT323";
  const lines = hudWrapLines(ctx, HUD_TIP_TEXT, Math.min(210, w * 0.46));
  let textW = 0;
  for (const ln of lines) textW = Math.max(textW, ctx.measureText(ln).width);
  const padX = 7, padY = 5, lineH = 12;
  const boxW = Math.ceil(textW) + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const bx = Math.round((w - boxW) / 2), by = 30;
  drawHudBox(ctx, bx, by, boxW, boxH, HUDC.border, HUDC.bg, 2, 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = HUDC.cream;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], Math.round(w / 2), by + padY + i * lineH);
  }
  ctx.restore();
  return by + boxH + 4;
}

function drawHudToast(ctx, w, h, now, tipBottom) {
  if (!hudState.toastText) return;
  let alpha;
  if (hudState.toastVisible) alpha = Math.min(1, (now - hudState.toastShownAt) / 350);
  else alpha = Math.max(0, 1 - (now - hudState.toastHiddenAt) / 350);
  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "400 11px VT323";
  const lines = hudWrapLines(ctx, hudState.toastText, Math.min(250, w * 0.58));
  let textW = 0;
  for (const ln of lines) textW = Math.max(textW, ctx.measureText(ln).width);
  const padX = 6, padY = 4, lineH = 11;
  const boxW = Math.ceil(textW) + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const bx = Math.round((w - boxW) / 2);
  const by = tipBottom > 0 ? tipBottom : Math.max(52, 30);
  drawHudBox(ctx, bx, by, boxW, boxH, HUDC.gold, HUDC.bg, 2, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = HUDC.cream;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], Math.round(w / 2), by + padY + i * lineH);
  }
  ctx.restore();
}

function drawHudVignette(ctx, w, h, now) {
  if (hudState.vignetteFrom <= 0) return;
  const el = now - hudState.vignetteAt;
  if (el < 0 || el >= 500) return;
  const p = el / 500;
  const k = 1 - p * p * (3 - 2 * p);
  const a = hudState.vignetteFrom * 0.55 * k;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, 'rgba(190, 30, 25, 0)');
  g.addColorStop(0.5, 'rgba(190, 30, 25, 0)');
  g.addColorStop(1, `rgba(190, 30, 25, ${a.toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawHudHitmarker(ctx, w, h, now) {
  const el = now - hudState.hitmarkerAt;
  if (el < 0 || el >= 220) return;
  const alpha = 1 - el / 220;
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const bars = [
    [cx - 3, cy - 6, 1, 5],
    [cx + 2, cy - 6, 1, 5],
    [cx - 6, cy + 1, 5, 1],
    [cx + 1, cy + 1, 5, 1],
  ];
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.45 * alpha).toFixed(3)})`;
  for (const [x, y, bw, bh] of bars) ctx.fillRect(x + 1, y + 1, bw, bh);
  ctx.fillStyle = `rgba(255, 224, 122, ${alpha.toFixed(3)})`;
  for (const [x, y, bw, bh] of bars) ctx.fillRect(x, y, bw, bh);
}

function drawHudControlsHint(ctx, w, h, now) {
  const elapsed = (now - hudState.shownAt) / 1000;
  let alpha = 1;
  if (elapsed > 5.85) alpha = 1 - 0.88 * Math.min(1, (elapsed - 5.85) / 3.15);
  let fs = 8;
  ctx.font = `400 ${fs}px VT323`;
  while (fs > 5 && ctx.measureText(HUD_CONTROLS_TEXT).width > w - 16) {
    fs--;
    ctx.font = `400 ${fs}px VT323`;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = HUDC.dark;
  ctx.fillText(HUD_CONTROLS_TEXT, Math.round(w / 2) + 1, h - 5 + 1);
  ctx.fillStyle = HUDC.cream;
  ctx.fillText(HUD_CONTROLS_TEXT, Math.round(w / 2), h - 5);
  ctx.restore();
}


// ---- Mapa do vale (Tab) ---------------------------------------------------
function drawWorldMap(ctx, w, h, now) {
  ctx.fillStyle = '#060a0c';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = "700 10px Silkscreen";
  ctx.fillStyle = '#06030f';
  ctx.fillText('MAPA DO VALE', 11, 9);
  ctx.fillStyle = '#f4ead4';
  ctx.fillText('MAPA DO VALE', 10, 8);
  ctx.textAlign = 'right';
  ctx.font = "400 5px 'Press Start 2P'";
  ctx.fillStyle = '#c7d3fa';
  ctx.fillText('TAB FECHAR', w - 10, 12);

  const size = Math.min(h - 32, Math.round(w * 0.54));
  const mx = 10, my = 24;
  const cx = mx + size / 2, cy = my + size / 2;
  const R = size / 2 - 2;
  const sc = R / (PLAY_RADIUS + 2);
  const mapX = (x) => cx + x * sc;
  const mapZ = (z) => cy + z * sc;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#0a171b';
  ctx.fillRect(mx, my, size, size);

  // grade e eixos
  ctx.strokeStyle = 'rgba(199,211,250,0.12)';
  ctx.lineWidth = 1;
  for (const r of [0.33, 0.66]) {
    ctx.beginPath(); ctx.arc(cx, cy, R * r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();

  // água
  ctx.beginPath();
  ctx.arc(mapX(WATER.x), mapZ(WATER.z), WATER.radius * sc, 0, Math.PI * 2);
  ctx.fillStyle = '#34507a';
  ctx.fill();
  ctx.strokeStyle = '#7ea2d2';
  ctx.stroke();

  // trilhas
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const path of PATHS) {
    ctx.beginPath();
    path.forEach(([x, z], i) => (i ? ctx.lineTo(mapX(x), mapZ(z)) : ctx.moveTo(mapX(x), mapZ(z))));
    ctx.strokeStyle = '#5f523f';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#c2aa8c';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Árvores gigantes: marcos verdes; a do centro é o Comando.
  for (const t of verticalWorld.trees) {
    const tx = mapX(t.x), tz = mapZ(t.z);
    ctx.beginPath();
    ctx.arc(tx, tz, t.command ? 10 : 7, 0, Math.PI * 2);
    ctx.fillStyle = t.command ? 'rgba(104, 128, 70, 0.9)' : 'rgba(72, 102, 62, 0.8)';
    ctx.fill();
    ctx.strokeStyle = t.command ? '#ffd36a' : '#91aa7a';
    ctx.lineWidth = t.command ? 2 : 1;
    ctx.stroke();
    if (t.command) {
      ctx.beginPath();
      ctx.arc(tx, tz, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd36a';
      ctx.fill();
    }
  }

  // locais numerados
  LANDMARKS.forEach((lm, i) => {
    const x = mapX(lm.x), z = mapZ(lm.z);
    ctx.beginPath();
    ctx.moveTo(x, z - 4.5); ctx.lineTo(x + 4.5, z); ctx.lineTo(x, z + 4.5); ctx.lineTo(x - 4.5, z);
    ctx.closePath();
    ctx.fillStyle = '#ffd36a';
    ctx.fill();
    ctx.strokeStyle = '#17132e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#17132e';
    ctx.font = "700 5px Silkscreen";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, z + 0.5);
  });

  // arqueiros + cones de visão (mostra o alcance real; diminui ao agachar)
  for (const e of enemies) {
    if (!e.alive || e.anchored) continue;
    const ex = mapX(e.pos.x), ez = mapZ(e.pos.z);
    const range = enemyVisionRange(e) * sc;
    const dirA = Math.atan2(Math.cos(e.yaw), Math.sin(e.yaw));
    ctx.beginPath();
    ctx.moveTo(ex, ez);
    ctx.arc(ex, ez, range, dirA - VISION_HALF_ANGLE, dirA + VISION_HALF_ANGLE);
    ctx.closePath();
    ctx.fillStyle = e.alerted ? 'rgba(255, 80, 60, 0.10)' : 'rgba(255, 180, 80, 0.09)';
    ctx.fill();
    if (!e.alerted) {
      ctx.strokeStyle = 'rgba(255, 180, 80, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = e.alerted ? '#ff4a3c' : '#ff9b62';
    ctx.fillRect(Math.round(ex) - 2, Math.round(ez) - 2, 4, 4);
  }

  // jogador
  const px = mapX(player.pos.x), pz = mapZ(player.pos.z);
  ctx.save();
  ctx.translate(px, pz);
  ctx.rotate(Math.PI - player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -5.5); ctx.lineTo(4.2, 4); ctx.lineTo(0, 1.8); ctx.lineTo(-4.2, 4);
  ctx.closePath();
  ctx.fillStyle = '#f4ead4';
  ctx.fill();
  ctx.strokeStyle = '#17132e';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  ctx.strokeStyle = '#c7d3fa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#14112b';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx - 1, my - 1, size + 2, size + 2);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = "700 6px Silkscreen";
  ctx.fillStyle = '#f4ead4';
  ctx.fillText('N', cx, cy - R + 4);

  // painel lateral
  const sx = mx + size + 10;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = "400 5px 'Press Start 2P'";
  ctx.fillStyle = '#ffd36a';
  ctx.fillText('LEGENDA', sx, my + 1);
  ctx.fillStyle = '#17132e'; ctx.fillRect(sx, my + 16, 7, 5); ctx.fillStyle = '#ffd36a'; ctx.fillRect(sx, my + 16, 7, 5);
  ctx.font = "400 12px VT323"; ctx.fillStyle = '#f4ead4';
  ctx.fillText('VOCÊ', sx + 12, my + 10);
  ctx.fillStyle = '#ff9b62'; ctx.fillRect(sx + 2, my + 27, 4, 4);
  ctx.fillText('ARQUEIRO', sx + 12, my + 22);
  ctx.strokeStyle = '#ffb463'; ctx.lineWidth = 1; ctx.strokeRect(sx + 1, my + 37, 6, 6);
  ctx.fillStyle = '#f4ead4'; ctx.fillText('CAMPO DE VISÃO', sx + 12, my + 34);

  ctx.beginPath(); ctx.arc(sx + 4, my + 49, 4, 0, Math.PI * 2); ctx.fillStyle = '#6d8e5f'; ctx.fill();
  ctx.font = "400 12px VT323"; ctx.fillStyle = '#f4ead4'; ctx.fillText('ÁRVORE GIGANTE', sx + 12, my + 42);
  ctx.font = "400 5px 'Press Start 2P'"; ctx.fillStyle = '#ffd36a';
  ctx.fillText('LOCAIS', sx, my + 64);
  ctx.font = "400 12px VT323";
  LANDMARKS.forEach((lm, i) => {
    const yy = my + 76 + i * 13;
    ctx.fillStyle = '#ffd36a';
    ctx.fillText(`${i + 1}`, sx, yy);
    ctx.fillStyle = '#f4ead4';
    ctx.fillText(lm.name.toUpperCase(), sx + 12, yy);
  });

  ctx.font = "400 12px VT323";
  ctx.fillStyle = player.crouching ? '#ffd36a' : '#87927f';
  ctx.fillText(player.crouching ? 'FURTIVO' : 'EM PÉ', sx, my + 162);

}

function toggleMap() {
  if (state.mode === 'playing' && !killCam && !player.dead && state.endTimer <= 0) {
    state.mode = 'map';
    if (player.charging) {
      player.charging = false;
      player.charge = 0;
    }
    // Mantém o pointer lock: assim o mouse não gira a câmera e não é preciso
    // re-capturar o mouse (alguns navegadores aplicam um cooldown após sair).
  } else if (state.mode === 'map') {
    state.mode = 'playing';
    if (document.pointerLockElement !== canvas) requestLock();
  }
}


// ---- Minimapa de papel (canto inferior direito) ---------------------------
const MM_SIZE = 112;
const MM_CX = MM_SIZE / 2;
const MM_CY = MM_SIZE / 2 + 4;
const MM_R = 46;
const MM_SCALE = MM_R / (PLAY_RADIUS + 2);
let mmPaper = null;

function buildMinimapPaper() {
  const c = document.createElement('canvas');
  c.width = MM_SIZE;
  c.height = MM_SIZE;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  let seed = 0x5eed1234;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  // Papel velho, com borda queimada e algumas manchas.
  g.fillStyle = '#3a2b1c';
  g.fillRect(0, 0, MM_SIZE, MM_SIZE);
  const grad = g.createLinearGradient(0, 0, MM_SIZE, MM_SIZE);
  grad.addColorStop(0, '#e2d0a7');
  grad.addColorStop(0.52, '#d6c195');
  grad.addColorStop(1, '#c4ac7f');
  g.fillStyle = grad;
  g.fillRect(1.5, 1.5, MM_SIZE - 3, MM_SIZE - 3);
  g.fillStyle = 'rgba(91, 58, 26, 0.12)';
  g.fillRect(2, 2, MM_SIZE - 4, 2);
  g.fillRect(2, MM_SIZE - 4, MM_SIZE - 4, 2);
  for (let i = 0; i < 5; i++) {
    const sx = 8 + rnd() * (MM_SIZE - 16), sy = 12 + rnd() * (MM_SIZE - 22);
    const rr = 4 + rnd() * 12;
    g.beginPath();
    g.ellipse(sx, sy, rr, rr * (0.45 + rnd() * 0.35), rnd() * 3, 0, Math.PI * 2);
    g.fillStyle = `rgba(103, 70, 31, ${0.025 + rnd() * 0.04})`;
    g.fill();
  }
  for (let i = 0; i < 34; i++) {
    g.fillStyle = `rgba(80, 55, 28, ${0.05 + rnd() * 0.1})`;
    g.fillRect(3 + Math.floor(rnd() * (MM_SIZE - 6)), 3 + Math.floor(rnd() * (MM_SIZE - 6)), 1, 1);
  }
  // Dobra no canto e borda; uma linha irregular segura o "papel".
  g.fillStyle = '#b39a6e';
  g.beginPath();
  g.moveTo(MM_SIZE - 12, MM_SIZE - 2);
  g.lineTo(MM_SIZE - 2, MM_SIZE - 12);
  g.lineTo(MM_SIZE - 2, MM_SIZE - 2);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(76, 49, 22, 0.6)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(MM_SIZE - 12, MM_SIZE - 2);
  g.lineTo(MM_SIZE - 2, MM_SIZE - 12);
  g.stroke();
  g.strokeStyle = '#5b3e21';
  g.lineWidth = 1;
  g.strokeRect(3.5, 3.5, MM_SIZE - 7, MM_SIZE - 7);
  g.strokeStyle = 'rgba(107, 77, 44, 0.7)';
  g.strokeRect(5.5, 5.5, MM_SIZE - 11, MM_SIZE - 11);

  // Interior do mapa (recorte circular).
  g.save();
  g.beginPath();
  g.arc(MM_CX, MM_CY, MM_R, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = 'rgba(142, 112, 68, 0.16)';
  g.fillRect(0, 0, MM_SIZE, MM_SIZE);
  // vegetação rabiscada
  for (const c0 of world.colliders) {
    if (c0.r > 1.15 || c0.r < 0.2) continue;
    const x = MM_CX + c0.x * MM_SCALE;
    const y = MM_CY + c0.z * MM_SCALE;
    if (Math.hypot(x - MM_CX, y - MM_CY) > MM_R - 1) continue;
    g.fillStyle = `rgba(61, 67, 40, ${0.12 + (c0.r % 0.2) * 1.6})`;
    g.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  // linhas guia / rosa dos ventos
  g.strokeStyle = 'rgba(96, 66, 34, 0.22)';
  g.lineWidth = 0.6;
  for (const f of [0.35, 0.68]) {
    g.beginPath(); g.arc(MM_CX, MM_CY, MM_R * f, 0, Math.PI * 2); g.stroke();
  }
  g.beginPath();
  g.moveTo(MM_CX - MM_R, MM_CY); g.lineTo(MM_CX + MM_R, MM_CY);
  g.moveTo(MM_CX, MM_CY - MM_R); g.lineTo(MM_CX, MM_CY + MM_R);
  g.stroke();

  // água com lavagem azulada e ondas
  g.beginPath();
  g.arc(MM_CX + WATER.x * MM_SCALE, MM_CY + WATER.z * MM_SCALE, WATER.radius * MM_SCALE, 0, Math.PI * 2);
  g.fillStyle = 'rgba(101, 132, 137, 0.62)';
  g.fill();
  g.strokeStyle = 'rgba(61, 80, 78, 0.8)';
  g.lineWidth = 0.8;
  g.stroke();
  g.strokeStyle = 'rgba(65, 91, 93, 0.55)';
  g.lineWidth = 0.6;
  for (let k = -2; k <= 2; k++) {
    const wy = MM_CY + WATER.z * MM_SCALE + k * 4;
    g.beginPath();
    g.moveTo(MM_CX + WATER.x * MM_SCALE - 7, wy);
    g.quadraticCurveTo(MM_CX + WATER.x * MM_SCALE, wy - 2, MM_CX + WATER.x * MM_SCALE + 7, wy);
    g.stroke();
  }

  // trilhas a nanquim
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const path of PATHS) {
    g.beginPath();
    path.forEach(([x, z], i) => (i ? g.lineTo(MM_CX + x * MM_SCALE, MM_CY + z * MM_SCALE) : g.moveTo(MM_CX + x * MM_SCALE, MM_CY + z * MM_SCALE)));
    g.strokeStyle = 'rgba(81, 56, 30, 0.86)';
    g.lineWidth = 2.1;
    g.stroke();
    g.strokeStyle = 'rgba(234, 214, 167, 0.65)';
    g.lineWidth = 0.7;
    g.stroke();
  }

  // locais: pequenos losangos de tinta, numerados
  g.font = "700 4px Silkscreen";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  LANDMARKS.forEach((lm, i) => {
    const x = MM_CX + lm.x * MM_SCALE, y = MM_CY + lm.z * MM_SCALE;
    g.beginPath();
    g.moveTo(x, y - 3.2); g.lineTo(x + 3.2, y); g.lineTo(x, y + 3.2); g.lineTo(x - 3.2, y);
    g.closePath();
    g.fillStyle = '#8a3727';
    g.fill();
    g.fillStyle = '#f2dfb6';
    g.fillText(String(i + 1), x, y + 0.3);
  });
  g.restore();

  // borda do mundo
  g.strokeStyle = 'rgba(71, 47, 25, 0.9)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(MM_CX, MM_CY, MM_R, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(94, 64, 34, 0.4)';
  g.lineWidth = 0.6;
  g.beginPath();
  g.arc(MM_CX, MM_CY, MM_R - 2, 0, Math.PI * 2);
  g.stroke();

  // título escrito e a rosa dos ventos
  g.font = "400 7px VT323";
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.fillStyle = '#4d3218';
  g.fillText('MAPA DO VALE', MM_CX, 4.4);
  g.font = "700 5px Silkscreen";
  g.fillStyle = '#4d3218';
  g.fillText('N', 104, 4.5);
  g.beginPath();
  g.moveTo(106.5, 11); g.lineTo(104.5, 14); g.lineTo(108.5, 14); g.closePath();
  g.fillStyle = '#8a3727';
  g.fill();
  return c;
}

function drawHudGliderPrompt(ctx, w, h, now) {
  const glider = canGrabGlider();
  const ladder = glider ? null : ladderAction();
  if (!glider && !ladder) return;
  const text = glider ? 'E  PEGAR O PLANADOR' : (ladder.up ? 'E  SUBIR A ESCADINHA' : 'E  DESCER A ESCADINHA');
  ctx.font = "700 5px Silkscreen";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = Math.ceil(ctx.measureText(text).width);
  const bw = tw + 16, bh = 14;
  const bx = Math.round((w - bw) / 2), by = h - 48 + Math.round(Math.sin(now * 0.004) * 1.2);
  drawHudBox(ctx, bx, by, bw, bh, HUDC.gold, HUDC.bg, 2, 2);
  ctx.fillStyle = HUDC.light;
  ctx.fillText(text, bx + 8, by + bh / 2 + 0.5);
}

function drawHudMinimap(ctx, vw, vh, now) {
  if (!player) return;
  if (!mmPaper) mmPaper = buildMinimapPaper();
  // O desenho continua em coordenadas 112x112, mas é reduzido à metade
  // (56x56 lógicos) no canto inferior direito.
  const box = MM_SIZE / 2;
  const x0 = Math.round(vw - 8 - box);
  const y0 = Math.round(vh - 8 - box);
  ctx.save();
  ctx.translate(x0, y0);
  ctx.scale(box / MM_SIZE, box / MM_SIZE);
  // sombra dura, como um pedaço de papel pousado sobre a tela
  ctx.fillStyle = 'rgba(2, 2, 6, 0.55)';
  ctx.fillRect(2, 2, MM_SIZE, MM_SIZE);
  ctx.drawImage(mmPaper, 0, 0);

  const cx = MM_CX, cy = MM_CY;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, MM_R, 0, Math.PI * 2);
  ctx.clip();

  // As gigantes aparecem como manchas de copa; a central com ponto dourado.
  for (const t of verticalWorld.trees) {
    const tx = cx + t.x * MM_SCALE, tz = cy + t.z * MM_SCALE;
    ctx.beginPath();
    ctx.arc(tx, tz, t.command ? 3.2 : 2.1, 0, Math.PI * 2);
    ctx.fillStyle = t.command ? 'rgba(85, 112, 67, 0.85)' : 'rgba(77, 103, 65, 0.7)';
    ctx.fill();
    if (t.command) { ctx.fillStyle = '#b58636'; ctx.fillRect(tx - 0.7, tz - 0.7, 1.4, 1.4); }
  }

  // Cones de visão dos inimigos: o alcance REAL (encolhe quando você agacha).
  for (const e of enemies) {
    if (!e.alive || e.anchored) continue;
    const ex = cx + e.pos.x * MM_SCALE, ez = cy + e.pos.z * MM_SCALE;
    const range = enemyVisionRange(e) * MM_SCALE;
    const dirA = Math.atan2(Math.cos(e.yaw), Math.sin(e.yaw));
    const a0 = dirA - VISION_HALF_ANGLE, a1 = dirA + VISION_HALF_ANGLE;
    ctx.beginPath();
    ctx.moveTo(ex, ez);
    ctx.arc(ex, ez, range, a0, a1);
    ctx.closePath();
    ctx.fillStyle = e.alerted ? 'rgba(126, 31, 22, 0.27)' : 'rgba(134, 55, 28, 0.20)';
    ctx.fill();
    ctx.strokeStyle = e.alerted ? 'rgba(95, 20, 15, 0.85)' : 'rgba(93, 44, 24, 0.72)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(ex, ez, range, a0, a1);
    ctx.stroke();
    ctx.setLineDash([]);
    // pequenas linhas radiais para parecer traçado a pena
    ctx.strokeStyle = 'rgba(96, 48, 25, 0.26)';
    ctx.lineWidth = 0.6;
    for (const f of [0.5, 0.75]) {
      const a = dirA + (f - 0.5) * 2 * VISION_HALF_ANGLE;
      ctx.beginPath();
      ctx.moveTo(ex, ez);
      ctx.lineTo(ex + Math.sin(a) * range, ez + Math.cos(a) * range);
      ctx.stroke();
    }
  }

  // Marcas dos arqueiros.
  for (const e of enemies) {
    if (!e.alive) continue;
    const ex = cx + e.pos.x * MM_SCALE, ez = cy + e.pos.z * MM_SCALE;
    if (e.alerted) {
      ctx.beginPath();
      ctx.arc(ex, ez, 4.3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(118, 26, 20, 0.95)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(ex, ez, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = e.alerted ? '#741d15' : '#7c3520';
    ctx.fill();
    ctx.strokeStyle = '#eed9ae';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Sua seta (posição + direção da câmera).
  const px = cx + player.pos.x * MM_SCALE, pz = cy + player.pos.z * MM_SCALE;
  ctx.save();
  ctx.translate(px, pz);
  ctx.rotate(Math.PI - player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -6.5); ctx.lineTo(4.8, 4.5); ctx.lineTo(0, 2.2); ctx.lineTo(-4.8, 4.5);
  ctx.closePath();
  ctx.fillStyle = player.crouching ? '#d7b44f' : '#fff4d5';
  ctx.fill();
  ctx.strokeStyle = '#24170d';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Se o jogador foi visto, a borda do papel pulsa em tinta vermelha.
  const seen = enemies.some((e) => e.alive && e.alerted) || player.dead;
  if (seen) {
    ctx.save();
    ctx.globalAlpha = 0.5 + 0.35 * Math.sin(now * 0.012);
    ctx.strokeStyle = '#9c3324';
    ctx.lineWidth = 2;
    ctx.strokeRect(1.5, 1.5, MM_SIZE - 3, MM_SIZE - 3);
    ctx.restore();
  }
  ctx.restore();
}

const HUD_ZOOM = 1.5;

function drawHud() {
  const ctx = hudCtx;
  const w = hudCanvas.width, h = hudCanvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  if (!hudState.visible || w < 10 || h < 10) return;
  const now = performance.now();
  if (killCam) {
    const bar = Math.max(10, Math.round(h * 0.075));
    ctx.fillStyle = '#020305';
    ctx.fillRect(0, 0, w, bar);
    ctx.fillRect(0, h - bar, w, bar);
    return;
  }
  if (state.mode === 'map') {
    drawWorldMap(ctx, w, h, now);
    return;
  }
  // HUD maior: desenha em unidades lógicas 427x240 (1.5x) e deixa o PS1 ampliar.
  ctx.save();
  ctx.scale(HUD_ZOOM, HUD_ZOOM);
  const vw = w / HUD_ZOOM, vh = h / HUD_ZOOM;
  drawHudTopLeft(ctx);
  drawHudTopRight(ctx, vw, now);
  drawHudReticle(ctx, vw, vh);
  if (hudState.chargeShow) drawHudCharge(ctx, vw, vh, now);
  drawHudGliderPrompt(ctx, vw, vh, now);
  drawHudToast(ctx, vw, vh, now, 0);
  drawHudVignette(ctx, vw, vh, now);
  drawHudHitmarker(ctx, vw, vh, now);
  drawHudMinimap(ctx, vw, vh, now);
  ctx.restore();
}

// ---- Tiros ---------------------------------------------------------------
function releaseArrow() {
  if (state.mode !== 'playing' || player.dead || player.fainted || player.gliding || state.endTimer > 0) return;
  if (!player.charging) return;
  if (player.arrows <= 0) { player.charging = false; player.charge = 0; return; }
  player.arrows -= 1;
  const ratio = clamp(player.charge / MAX_CHARGE, 0, 1);
  const speed = lerp(CHARGE_MIN_SPEED, CHARGE_MAX_SPEED, ratio);
  player.charging = false;
  player.charge = 0;
  player.cooldown = 0.35;
  player.recoilTimer = 0.7;
  state.shots++;
  audio.shoot(0.7 + ratio * 0.4);

  const origin = player.bowWorldPosition(new THREE.Vector3());
  const aimDir = new THREE.Vector3();
  camera.getWorldDirection(aimDir);
  const dist = computeAimDistance(camera.position, aimDir);
  const aimPoint = camera.position.clone().addScaledVector(aimDir, dist);
  const dir = aimPoint.sub(origin).normalize();
  spawnArrow('player', origin, dir, speed, ARROW_GRAVITY, 50, null);
}

function tryShove() {
  if (state.mode !== 'playing' || player.dead || player.fainted || player.gliding || state.endTimer > 0) return;
  if (player.shoveCooldown > 0) return;
  player.shoveCooldown = SHOVE_COOLDOWN;
  player.shoveTimer = 0.22;
  player.shoveAnimTimer = 0.55;
  audio.shove();

  const fx = Math.sin(camYaw);
  const fz = Math.cos(camYaw);
  let hitAny = false;
  for (const e of enemies) {
    if (!e.alive) continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SHOVE_RANGE || Math.abs(e.pos.y - player.pos.y) > 2.0) continue;
    const fwd = (dx * fx + dz * fz) / (dist || 1);
    if (fwd < 0.1) continue;
    const nx = dx / (dist || 1);
    const nz = dz / (dist || 1);
    e.applyKnockback(nx * SHOVE_STRENGTH, nz * SHOVE_STRENGTH);
    e.interruptDraw();
    spawnBurst(new THREE.Vector3(e.pos.x, e.pos.y + 1.3, e.pos.z), [0xd8cbb2, 0x9a917c], 5, { speed: 2.2, gravity: -5 });
    hitAny = true;
  }
  if (hitAny) addShake(0.18);
}

function updateArrows(dt) {
  for (let i = arrows.length - 1; i >= 0; i--) {
    const a = arrows[i];
    if (a.stuck) {
      a.stuckT -= dt;
      if (a.stuckT <= 0) {
        removeArrow(a);
        arrows.splice(i, 1);
      }
      continue;
    }
    a.age = (a.age || 0) + dt;
    if (!a.flybyPlayed) {
      if (a.owner === 'player' && a.age > 0.06) {
        audio.arrowFlyby(0.75);
        a.flybyPlayed = true;
      } else if (a.owner !== 'player') {
        const pd = Math.hypot(player.pos.x - a.mesh.position.x, player.pos.z - a.mesh.position.z);
        if (pd < 11) {
          audio.arrowFlyby(spatialVolume(pd) * 0.85);
          a.flybyPlayed = true;
        }
      }
    }
    const prev = a.mesh.position.clone();
    a.vel.y -= a.gravity * dt;
    const next = prev.clone().addScaledVector(a.vel, dt);
    let hit = false;
    let replayStarted = false;

    if (a.owner === 'player') {
      for (const e of enemies) {
        if (!e.alive) continue;
        const res = arrowHitsCharacter(prev, next, e.pos, 1.2, 0.55, 1.9, 0.38);
        if (res.hit) {
          const dmg = res.head ? 100 : 50; // dano dobrado na cabeça
          if (res.head && e.hp <= dmg) {
            // Colisão real na cabeça (e letal) confirmada: só agora a câmera lenta começa.
            startHeadshotReplay(a, e, dmg, next);
            arrows.splice(i, 1);
            replayStarted = true;
            break;
          }
          e.takeDamage(dmg, next, res.head);
          state.hits++;
          hitmarker();
          hit = true;
          break;
        }
      }
    } else if (!player.dead && state.endTimer <= 0) {
      const res = arrowHitsCharacter(prev, next, player.pos, 1.25, 0.6, 1.95, 0.42);
      if (res.hit) {
        player.takeHit(res.head ? 2 : 1);
        hit = true;
      }
    }

    if (replayStarted) continue;
    if (hit) {
      spawnBurst(next, a.owner === 'player' ? [0xffe07a, 0xfff3c0] : [0xff8a3c, 0xff4a2a], 6);
      removeArrow(a);
      arrows.splice(i, 1);
      continue;
    }

    const sy = surfaceHeight(next.x, next.z);
    if (next.y <= sy + 0.05) {
      if (waterDepth(next.x, next.z) > 0.1) {
        spawnBurst(new THREE.Vector3(next.x, sy + 0.1, next.z), [0x9ad8d0, 0xd8f0ee], 5, { gravity: -6, speed: 2.4 });
      } else {
        spawnBurst(new THREE.Vector3(next.x, sy + 0.05, next.z), [0xa89a72, 0x7b7462], 4, { gravity: -6, speed: 1.8 });
      }
      if (killCam && killCam.arrow === a) killCam = null;
      a.stuck = true;
      a.stuckT = 2.2;
      a.mesh.position.copy(next);
      a.mesh.position.y = sy + 0.04;
      a.trail.line.visible = false;
      continue;
    }

    if (Math.hypot(next.x, next.z) > PLAY_RADIUS + 4) {
      removeArrow(a);
      arrows.splice(i, 1);
      continue;
    }

    a.life -= dt;
    if (a.life <= 0) {
      removeArrow(a);
      arrows.splice(i, 1);
      continue;
    }

    a.mesh.position.copy(next);
    a.mesh.quaternion.setFromUnitVectors(FORWARD, a.vel.clone().normalize());
    if (a.path) {
      a.path.push(next.clone());
      if (a.path.length > 90) a.path.shift();
    }
    updateTrail(a);
  }
}

// ---- Fluxo de jogo -------------------------------------------------------
function requestLock() {
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => setPointerLockFailed());
  } catch {
    setPointerLockFailed();
  }
}

function setPointerLockFailed() {
  pointerLockFailed = true;
  showToast('Captura de mouse indisponível — use Q/E para olhar e WASD para mover.');
}

function logoMarkup(extraClass = '') {
  const w = LOGO.largura;
  const h = LOGO.altura;
  return `<div class="ui-logo ${extraClass}" style="width:${w}px;height:${h}px">
    <img src="${LOGO.src}" width="${w}" height="${h}" alt="Vale das Flechas" draggable="false" onerror="this.parentElement.classList.add('is-missing')">
    <span class="ui-logo-fallback">Vale das<br>Flechas</span>
  </div>`;
}

function menuItem(action, label, autofocus = false) {
  return `<button type="button" class="menu-item" role="menuitem" data-action="${action}"${autofocus ? ' data-autofocus' : ''}>${label}</button>`;
}

function uiFooterHint() {
  return '<span class="ui-keys"><b>W</b><b>S</b> escolher <i>·</i> <b>ENTER</b> confirmar</span>';
}

function applyOverlayFocus() {
  uiItems.forEach((el, i) => {
    el.classList.toggle('is-selected', i === uiIndex);
    el.setAttribute('aria-selected', i === uiIndex ? 'true' : 'false');
  });
}

function setupOverlayNav() {
  uiItems = Array.from(overlayEl.querySelectorAll('.menu-item'));
  uiIndex = uiItems.findIndex((el) => el.hasAttribute('data-autofocus'));
  if (uiIndex < 0) uiIndex = 0;
  uiItems.forEach((el, i) => {
    el.addEventListener('pointerenter', () => {
      if (uiIndex !== i) {
        uiIndex = i;
        applyOverlayFocus();
      }
    });
  });
  applyOverlayFocus();
  overlayEl.querySelectorAll('.ui-logo img').forEach((img) => {
    if (img.complete && img.naturalWidth === 0) img.parentElement.classList.add('is-missing');
  });
}

function moveOverlayFocus(delta) {
  if (!uiItems.length) return;
  uiIndex = (uiIndex + delta + uiItems.length) % uiItems.length;
  applyOverlayFocus();
}

function activateOverlayFocus() {
  const el = uiItems[uiIndex];
  if (el) el.click();
}

function updateOverlayScale() {
  const s = Math.max(1, Math.floor(Math.min(window.innerWidth / 427, window.innerHeight / 240)));
  overlayEl.style.setProperty('--ui-scale', String(s));
}

// ---- Pós-processamento 2D da HUD/menus (grão + dither) -------------------
function initPs1Fx() {
  if (ps1FxReady || !ps1FxEl) return;
  const grainEl = ps1FxEl.querySelector('.ps1-grain');
  const ditherEl = ps1FxEl.querySelector('.ps1-dither');
  if (!grainEl || !ditherEl) return;

  // Tile de ruído 128x128 gerado por canvas (sem arquivo externo).
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = grainCanvas.height = 128;
  const gctx = grainCanvas.getContext('2d');
  const gimg = gctx.createImageData(128, 128);
  let seed = 0x9e3779b9;
  for (let i = 0; i < 128 * 128; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = seed >>> 24;
    gimg.data[i * 4] = v;
    gimg.data[i * 4 + 1] = v;
    gimg.data[i * 4 + 2] = v;
    gimg.data[i * 4 + 3] = 255;
  }
  gctx.putImageData(gimg, 0, 0);

  // Matsuura/Thrun 4x4 Bayer clássico.
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const ditherCanvas = document.createElement('canvas');
  ditherCanvas.width = ditherCanvas.height = 4;
  const dctx = ditherCanvas.getContext('2d');
  const dimg = dctx.createImageData(4, 4);
  for (let i = 0; i < 16; i++) {
    const v = Math.round(((bayer[i] + 0.5) / 16) * 255);
    dimg.data[i * 4] = v;
    dimg.data[i * 4 + 1] = v;
    dimg.data[i * 4 + 2] = v;
    dimg.data[i * 4 + 3] = 255;
  }
  dctx.putImageData(dimg, 0, 0);

  grainEl.style.backgroundImage = `url(${grainCanvas.toDataURL()})`;
  ditherEl.style.backgroundImage = `url(${ditherCanvas.toDataURL()})`;
  ps1FxReady = true;
}

function setPs1FxScale(scale) {
  if (!ps1FxEl) return;
  ps1FxEl.dataset.scale = String(scale);
  const grainEl = ps1FxEl.querySelector('.ps1-grain');
  const ditherEl = ps1FxEl.querySelector('.ps1-dither');
  if (grainEl) grainEl.style.backgroundSize = `${128 * scale}px ${128 * scale}px`;
  if (ditherEl) ditherEl.style.backgroundSize = `${4 * scale}px ${4 * scale}px`;
  // 15 passos por segundo (1s / steps(15)): passo de 37 x 53 pixels lógicos.
  ps1FxEl.style.setProperty('--ps1-grain-dx', `${-37 * scale * 15}px`);
  ps1FxEl.style.setProperty('--ps1-grain-dy', `${-53 * scale * 15}px`);
}

function showOverlay(kind) {
  killCam = null;
  overlayEl.dataset.kind = kind;
  overlayEl.classList.remove('hidden');
  hudState.visible = false;
  hudState.chargeShow = false;
  hideTutorialTip();
  overlayEl.innerHTML = overlayMarkup(kind);
  updateSoundLabels();
  setupOverlayNav();
  updateOverlayScale();
}

function hideOverlay() {
  overlayEl.classList.add('hidden');
  hudState.visible = true;
  hudState.shownAt = performance.now();
  updateSoundLabels();
}

function overlayMarkup(kind) {
  if (kind === 'menu') {
    return `<div class="overlay-root ui-menu">
      ${logoMarkup('ui-logo--menu')}
      <div class="ui-overline">UM CONTO DO ENTARDECER</div>
      <nav class="menu-list ui-menu-list" role="menu" aria-label="Menu principal">
        ${menuItem('start', 'Novo jogo', true)}
        ${menuItem('help', 'Como jogar')}
        ${menuItem('sound', '<span class="sound-label">som ligado</span>')}
      </nav>
      <div class="ui-footer"><span>${enemies.length || 6} ARQUEIROS · 5 CORAÇÕES</span>${uiFooterHint()}</div>
    </div>`;
  }
  if (kind === 'help') {
    return `<div class="overlay-root ui-help">
      ${logoMarkup()}
      <div class="ui-help-title">COMO JOGAR</div>
      <div class="bevel ui-help-panel">
        <div class="ui-help-cols">
          <div class="ui-help-col">
            <div class="ui-help-head">TECLADO · MOUSE</div>
            <p><b>WASD</b> mover · <b>Mouse</b> mirar</p>
            <p><b>Botão direito</b> segura pra armar</p>
            <p><b>Soltar direito</b> atira a flecha</p>
            <p><b>Botão esquerdo</b> empurra</p>
            <p><b>Shift</b> dash · <b>Espaço</b> pula</p>
            <p><b>E</b> pega o planador no topo da árvore central / sobe escadinhas</p>
            <p><b>Esc</b> pausa · <b>R</b> reinicia · <b>M</b> som</p>
            <p><b>Tab</b> mapa · <b>C</b> furtivo</p>
          </div>
          <div class="ui-help-col">
            <div class="ui-help-head">CONTROLE</div>
            <p><b>Analógico esq.</b> mover</p>
            <p><b>Analógico dir.</b> mirar</p>
            <p><b>R2</b> segura e solta: arma e atira</p>
            <p><b>L2</b> empurra · <b>A</b> pula</p>
            <p><b>R1</b> dash · <b>Start</b> pausa</p>
            <p><b>A / Start</b> confirmam o menu</p>
            <p><b>Select</b> mapa · segure <b>L3</b> furtivo</p>
          </div>
        </div>
        <div class="ui-help-warn">Cada flecha conta: 8 no início, 1 por inimigo derrubado e montes extras nas cabanas. Prender a respiração por 2,5 s faz o arqueiro desmaiar.</div>
      </div>
      <nav class="menu-list ui-help-nav" role="menu">
        ${menuItem('back', 'Voltar', true)}
      </nav>
    </div>`;
  }
  if (kind === 'paused') {
    return `<div class="overlay-root ui-pause">
      ${logoMarkup()}
      <div class="ui-top-title">PAUSA</div>
      <div class="bevel ui-panel ui-panel--pause">
        <div class="ui-panel-head">JOGO PAUSADO</div>
        <nav class="menu-list" role="menu" aria-label="Jogo pausado">
          ${menuItem('resume', 'Continuar', true)}
          ${menuItem('restart', 'Reiniciar')}
          ${menuItem('title', 'Voltar ao título')}
          ${menuItem('sound', '<span class="sound-label">som ligado</span>')}
        </nav>
      </div>
      <div class="ui-footer"><span>O VALE ESPERA POR VOCÊ</span>${uiFooterHint()}</div>
    </div>`;
  }
  if (kind === 'won') {
    const acc = state.shots ? Math.round((state.hits / state.shots) * 100) : 0;
    const mins = Math.floor(state.playTime / 60);
    const secs = String(Math.floor(state.playTime % 60)).padStart(2, '0');
    return `<div class="overlay-root ui-won">
      ${logoMarkup()}
      <div class="ui-top-title">MISSÃO CUMPRIDA</div>
      <h2 class="ui-result-title">O VALE VOLTOU<br>A RESPIRAR</h2>
      <div class="ui-stats">
        <div class="bevel ui-stat"><span class="ui-stat-label">TEMPO</span><span class="ui-stat-num">${mins}:${secs}</span></div>
        <div class="bevel ui-stat"><span class="ui-stat-label">ACERTOS</span><span class="ui-stat-num">${state.hits}/${state.shots}</span></div>
        <div class="bevel ui-stat"><span class="ui-stat-label">PRECISÃO</span><span class="ui-stat-num">${acc}%</span></div>
      </div>
      <nav class="menu-list ui-menu-center ui-menu--result" role="menu">
        ${menuItem('restart', 'Jogar de novo', true)}
        ${menuItem('title', 'Voltar ao título')}
      </nav>
      <div class="ui-footer"><span>FIM DA JORNADA</span>${uiFooterHint()}</div>
    </div>`;
  }
  if (kind === 'lost') {
    const remaining = enemies.filter((e) => e.alive).length;
    return `<div class="overlay-root ui-lost">
      ${logoMarkup('ui-logo--lost')}
      <h2 class="ui-death-title">VOCÊ MORREU</h2>
      <div class="ui-death-sub">OS ARQUEIROS VENCERAM DESSA VEZ</div>
      <div class="ui-death-remain">${remaining} ARQUEIRO${remaining === 1 ? '' : 'S'} AINDA NO VALE</div>
      <nav class="menu-list ui-menu-center ui-menu--death" role="menu" aria-label="Você morreu">
        ${menuItem('restart', 'Tentar de novo', true)}
        ${menuItem('title', 'Voltar ao título')}
      </nav>
      <div class="ui-death-foot"><b>ENTER / A</b> confirmar <i>·</i> <b>W S</b> escolher</div>
    </div>`;
  }
  return '';
}

function returnToTitle() {
  if (document.pointerLockElement) document.exitPointerLock();
  state.mode = 'menu';
  state.endTimer = 0;
  state.endKind = null;
  player.controlLocked = false;
  showOverlay('menu');
}

function startGame() {
  resetGame();
  hideOverlay();
  state.mode = 'playing';
  state.endTimer = 0;
  state.endKind = null;
  player.controlLocked = false;
  updateHUD();
  requestLock();
}

function resetGame() {
  killCam = null;
  player.reset();
  for (const e of enemies) e.reset();
  for (const a of arrows) removeArrow(a);
  arrows.length = 0;
  clearArrowPickups();
  verticalWorld.reset();
  for (const c of verticalWorld.arrowCaches) dropArrowPickup(c.x, c.y, c.z, c.amount, 'cache');
  for (const p of particles) {
    scene.remove(p.mesh);
    p.mesh.material.dispose();
  }
  particles.length = 0;
  state.kills = 0;
  state.shots = 0;
  state.hits = 0;
  state.playTime = 0;
  state.endTimer = 0;
  state.endKind = null;
  state.firstDrawTipShown = false;
  hideTutorialTip();
  world.discovered.clear();
  camYaw = PLAYER_START.yaw;
  camPitch = 0.28;
  camDist = camDistBase;
  camShake = 0;
  currentFov = BASE_FOV;
  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  updateHUD();
}

function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  if (player) {
    player.charging = false;
    player.charge = 0;
  }
  if (document.pointerLockElement) document.exitPointerLock();
  showOverlay('paused');
}

function resumeGame() {
  hideOverlay();
  state.mode = 'playing';
  requestLock();
}

function triggerWin() {
  if (state.endTimer > 0) return;
  state.endTimer = 1.0;
  state.endKind = 'won';
  player.controlLocked = true;
  if (player) {
    player.charging = false;
    player.charge = 0;
  }
}

function triggerLoss() {
  if (state.endTimer > 0) return;
  state.endTimer = 1.8;
  state.endKind = 'lost';
  player.controlLocked = true;
  if (player) {
    player.charging = false;
    player.charge = 0;
  }
  addShake(0.7);
  vignetteFlash(0.75);
}

function concludeEnd() {
  const kind = state.endKind;
  state.mode = kind;
  state.endTimer = 0;
  if (kind === 'won') audio.win();
  else if (kind === 'lost') audio.lose();
  if (document.pointerLockElement) document.exitPointerLock();
  showOverlay(kind);
}

// ---- Descoberta de locais ------------------------------------------------
function updateDiscovery() {
  for (const lm of LANDMARKS) {
    if (world.discovered.has(lm.id)) continue;
    if (Math.hypot(player.pos.x - lm.x, player.pos.z - lm.z) < lm.r) {
      world.discovered.add(lm.id);
    }
  }
}

// ---- Entrada -------------------------------------------------------------
function onKeyDown(e) {
  lastInput = 'keyboard';
  audio.init();
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'Tab') {
    e.preventDefault();
    if (overlayEl.classList.contains('hidden') && (state.mode === 'playing' || state.mode === 'map')) toggleMap();
    return;
  }
  const wasDown = keys.has(e.code);
  keys.add(e.code);
  if (!overlayEl.classList.contains('hidden') && !e.repeat) {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); moveOverlayFocus(-1); return; }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); moveOverlayFocus(1); return; }
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); activateOverlayFocus(); return; }
    if (e.code === 'Escape') {
      const back = overlayEl.querySelector('[data-action="back"]');
      const resume = overlayEl.querySelector('[data-action="resume"]');
      if (back) { e.preventDefault(); back.click(); return; }
      if (resume) { e.preventDefault(); resume.click(); return; }
    }
  }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && state.mode === 'playing' && !wasDown) {
    player.dash();
  }
  if (e.code === 'KeyE' && state.mode === 'playing' && !e.repeat) {
    if (!tryGrabGlider()) tryUseLadder();
  }
  if (e.code === 'KeyM') {
    audio.init();
    audio.toggle();
    updateSoundLabels();
  }
  if (e.code === 'KeyR' && state.mode !== 'menu') {
    startGame();
  }
}

function onKeyUp(e) {
  keys.delete(e.code);
}

function onMouseMove(e) {
  if (document.pointerLockElement === canvas && state.mode === 'playing') {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) lastInput = 'keyboard';
    camYaw -= e.movementX * 0.0022;
    camPitch += e.movementY * 0.0020;
    camPitch = clamp(camPitch, -1.55, 1.55);
  }
}

function canGrabGlider() {
  if (!player || !verticalWorld.glider.available || player.gliding || player.dead || player.fainted) return false;
  const g = verticalWorld.glider;
  if (Math.abs(player.pos.y - g.topY) > 0.85) return false;
  const dx = player.pos.x - g.dock.x, dz = player.pos.z - g.dock.z;
  return dx * dx + dz * dz < (g.radius + 1.45) * (g.radius + 1.45);
}

function tryGrabGlider() {
  if (canGrabGlider()) { player.startGlide(); return true; }
  return false;
}

function ladderAction() {
  if (!player || player.dead || player.fainted || player.gliding) return null;
  for (const l of verticalWorld.ladders) {
    const dBase = Math.hypot(player.pos.x - l.ax, player.pos.z - l.az);
    if (Math.abs(player.pos.y - l.ay) < 1.0 && dBase < 1.1) return { l, up: true };
    const dTop = Math.hypot(player.pos.x - l.bx, player.pos.z - l.bz);
    if (Math.abs(player.pos.y - l.by) < 1.0 && dTop < 1.1) return { l, up: false };
  }
  return null;
}

function tryUseLadder() {
  const act = ladderAction();
  if (!act) return false;
  const l = act.l;
  if (act.up) player.pos.set(l.bx, l.by, l.bz);
  else player.pos.set(l.ax, l.ay, l.az);
  player.grounded = true;
  player.velY = 0;
  player.charging = false;
  player.charge = 0;
  player.holdTime = 0;
  player.landTimer = 0;
  audio.jump();
  return true;
}

function beginCharge() {
  if (state.mode !== 'playing' || state.endTimer > 0 || player.dead || player.fainted || player.gliding) return;
  if (player.charging) return;
  if (player.arrows <= 0) {
    hudState.ammoFlashAt = performance.now();
    audio.empty();
    return;
  }
  player.charging = true;
  player.charge = 0;
  audio.draw();
  if (!state.firstDrawTipShown) {
    state.firstDrawTipShown = true;
    showTutorialTip();
  }
}

function endCharge() {
  if (player.charging) releaseArrow();
  player.charging = false;
  player.charge = 0;
}

function onMouseDown(e) {
  lastInput = 'keyboard';
  if (state.mode !== 'playing' || state.endTimer > 0 || player.dead || player.fainted || player.gliding) return;
  if (e.button === 0) tryShove();
  if (e.button === 2) beginCharge();
}

function onMouseUp(e) {
  if (e.button === 2) endCharge();
}

function onContextMenu(e) {
  e.preventDefault();
}

function onPointerLockChange() {
  locked = document.pointerLockElement === canvas;
  if (!locked && state.mode === 'playing' && state.endTimer <= 0) {
    pauseGame();
  }
}

// ---- Controle (Gamepad API) ---------------------------------------------
function pollGamepad() {
  let gp = null;
  try {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (p && p.connected) {
        gp = p;
        break;
      }
    }
  } catch {
    /* sem suporte */
  }

  if (!gp) {
    if (gamepad.connected) {
      gamepad.connected = false;
      gamepad.moveX = 0;
      gamepad.moveY = 0;
      gamepad.lookX = 0;
      gamepad.lookY = 0;
      gamepad.jumpHeld = false;
      gamepad.crouchHeld = false;
      gamepad.prev = {};
    }
    return;
  }

  if (!gamepad.connected) {
    gamepad.connected = true;
    showToast('Controle conectado.', 1800);
  }

  const ax = gp.axes || [];
  const dead = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
  gamepad.moveX = dead(ax[0] || 0);
  gamepad.moveY = dead(ax[1] || 0);
  gamepad.lookX = dead(ax[2] || 0);
  gamepad.lookY = dead(ax[3] || 0);

  const btns = gp.buttons || [];
  const val = (i) => (btns[i] ? Math.max(btns[i].value || 0, btns[i].pressed ? 1 : 0) : 0);
  const dn = (i) => !!(btns[i] && btns[i].pressed);
  const cur = {
    a: dn(0),
    b: dn(1),
    x: dn(2),
    y: dn(3),
    lb: dn(4),
    rb: dn(5),
    lt: Math.max(val(6), ax[4] || 0) > 0.35,
    rt: Math.max(val(7), ax[5] || 0) > 0.35,
    start: dn(9),
    back: dn(8),
    up: dn(12),
    down: dn(13),
  };
  const prev = gamepad.prev;
  const edge = (k) => cur[k] && !prev[k];
  const anyPadEdge = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'start', 'back', 'up', 'down'].some((k) => edge(k));
  if (anyPadEdge) lastInput = 'gamepad';
  if (lastInput !== 'gamepad') {
    gamepad.moveX = 0; gamepad.moveY = 0; gamepad.lookX = 0; gamepad.lookY = 0;
    gamepad.jumpHeld = false; gamepad.crouchHeld = false;
    gamepad.prev = cur;
    return;
  }

  if (state.mode === 'playing') {
    if (!cur.a) gamepad.swallowA = false;
    gamepad.jumpHeld = cur.a && !gamepad.swallowA;
    if (edge('lt')) tryShove();
    if (edge('rt')) beginCharge();
    if (!cur.rt && prev.rt) endCharge();
    if (edge('rb')) player.dash();
    if (edge('start')) pauseGame();
    gamepad.crouchHeld = dn(10);
    if (edge('back')) toggleMap();
  } else if (state.mode === 'map') {
    gamepad.jumpHeld = false;
    gamepad.crouchHeld = false;
    if (edge('back')) toggleMap();
  } else if (state.mode === 'menu' || state.mode === 'paused' || state.mode === 'won' || state.mode === 'lost') {
    gamepad.jumpHeld = false;
    if (edge('up')) moveOverlayFocus(-1);
    if (edge('down')) moveOverlayFocus(1);
    if (edge('a') || edge('start')) {
      gamepad.swallowA = cur.a;
      activateOverlayFocus();
    }
  } else {
    gamepad.jumpHeld = false;
    gamepad.crouchHeld = false;
  }

  gamepad.prev = cur;
}

// ---- Loop principal ------------------------------------------------------
let last = performance.now();

function loop(now) {
  requestAnimationFrame(loop);
  const realDt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now / 1000;
  const dt = realDt * computeTimeScale();
  pollGamepad();
  if (state.mode === 'killcam' && !killCam) state.mode = 'playing';

  if (state.mode === 'menu') {
    menuAngle += dt * 0.05;
    const R = 38;
    const H = 15;
    const ax = Math.sin(menuAngle) * R;
    const az = Math.cos(menuAngle) * R;
    const target = new THREE.Vector3(ax, H, az);
    camera.position.lerp(target, 1 - Math.exp(-2.5 * dt));
    camera.lookAt(0, 2.5, -6);
    updateEnemies(dt, time, false);
    updateSunlight(new THREE.Vector3(0, 0, 0));
  } else if (state.mode === 'playing') {
    state.playTime += realDt;
    if (state.endTimer > 0) {
      state.endTimer -= dt;
      if (state.endTimer <= 0) concludeEnd();
    }

    // Fallback de olhar por teclado quando não há pointer lock.
    if (pointerLockFailed && state.endTimer <= 0) {
      if (keys.has('KeyQ')) camYaw += 2.2 * dt;
      if (keys.has('KeyE')) camYaw -= 2.2 * dt;
      if (keys.has('ArrowLeft')) camYaw += 2.2 * dt;
      if (keys.has('ArrowRight')) camYaw -= 2.2 * dt;
      if (keys.has('ArrowUp')) camPitch -= 1.5 * dt;
      if (keys.has('ArrowDown')) camPitch += 1.5 * dt;
      camPitch = clamp(camPitch, -1.55, 1.55);
    }

    // Câmera pelo analógico direito do controle.
    if (gamepad.lookX !== 0 || gamepad.lookY !== 0) {
      camYaw -= gamepad.lookX * 2.4 * realDt;
      camPitch += gamepad.lookY * 1.9 * realDt;
      camPitch = clamp(camPitch, -1.55, 1.55);
    }

    player.update(dt, realDt, time);
    updateCamera(dt, realDt);
    updateSunlight(player.pos);
    updateEnemies(dt, time, true);
    updateArrows(dt);
    updateArrowPickups(dt, time);
    updateParticles(dt);
    updateDiscovery();
    updateReticle();
    updateChargeBar();
  } else if (state.mode === 'killcam' && killCam) {
    updateKillCamReplay(realDt);
    updateSunlight(killCam ? killCam.arrow.mesh.position : player.pos);
  } else {
    updateParticles(dt);
    updateSunlight(player ? player.pos : new THREE.Vector3(0, 0, 0));
  }

  const anyAlerted = (state.mode === 'playing' || state.mode === 'killcam') && enemies.some((e) => e.alive && e.alerted);
  audio.setCombat(anyAlerted);
  audio.setMenu(state.mode === 'menu' || state.mode === 'won' || state.mode === 'lost');
  world.updateAmbient(dt, time, camera);
  verticalWorld.update(dt, time);
  audio.updateAmbient(time, realDt);
  updateCozyHud();
  renderPS1(time);
}

function updateEnemies(dt, time, active) {
  for (const e of enemies) e.update(dt, time, active);
}

function updateReticle() {
  const aimDir = new THREE.Vector3();
  camera.getWorldDirection(aimDir);
  let targeting = false;
  for (const e of enemies) {
    if (!e.alive) continue;
    for (const [oy, r] of [[1.2, 0.55], [1.9, 0.38]]) {
      const c = new THREE.Vector3(e.pos.x, e.pos.y + oy, e.pos.z);
      if (raySphere(camera.position, aimDir, c, r) > 0) targeting = true;
    }
  }
  hudState.reticleEnemy = targeting;
  hudState.reticleAiming = player.charging;
  hudState.reticleCharged = player.charging && player.charge >= MAX_CHARGE;
}

function updateChargeBar() {
  if (player && player.charging && !player.gliding && state.mode === 'playing' && !player.dead && state.endTimer <= 0) {
    hudState.chargeShow = true;
    hudState.chargeRatio = clamp(player.charge / MAX_CHARGE, 0, 1);
  } else {
    hudState.chargeShow = false;
    hudState.chargeRatio = 0;
  }
}

// ---- Inicialização -------------------------------------------------------
function init() {
  initPs1Fx();
  player = new Player();
  ARCHER_SPAWNS.forEach((s, i) => enemies.push(new Archer(s, i)));
  verticalWorld.enemySpawns.forEach((s, i) => enemies.push(new Archer(s, ARCHER_SPAWNS.length + i)));
  updateHUD();
  updateSoundLabels();
  setHudDate();

  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('pointerdown', () => { lastInput = 'keyboard'; }, true);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  window.addEventListener('resize', onResize);

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    audio.init();
    if (action === 'start') startGame();
    else if (action === 'resume') resumeGame();
    else if (action === 'restart') startGame();
    else if (action === 'title') returnToTitle();
    else if (action === 'help') showOverlay('help');
    else if (action === 'back') showOverlay('menu');
    else if (action === 'sound') {
      audio.toggle();
      updateSoundLabels();
    }
  });

  onResize();
  showOverlay('menu');
  requestAnimationFrame(loop);
}

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const ps1Scale = Math.max(2, Math.round(h / 360));
  const rw = Math.max(1, Math.round(w / ps1Scale));
  const rh = Math.max(1, Math.round(h / ps1Scale));
  psTarget.setSize(rw, rh);
  postMaterial.uniforms.uResolution.value.set(rw, rh);
  hudCanvas.width = rw;
  hudCanvas.height = rh;
  hudCtx.imageSmoothingEnabled = false;
  hudTexture.needsUpdate = true;
  updateOverlayScale();
  setPs1FxScale(ps1Scale);
}

// ---- Inicialização do app -----------------------------------------------
function startGameApp() {
  init();
  window.__vale = {
  startGame,
  resetGame,
  shoot: releaseArrow,
  shove: tryShove,
  getState: () => ({
    mode: state.mode,
    health: player?.health,
    kills: state.kills,
    shots: state.shots,
    hits: state.hits,
    enemies: enemies.map((e) => ({ alive: e.alive, hp: e.hp, alerted: e.alerted })),
    playerPos: player ? { x: player.pos.x, y: player.pos.y, z: player.pos.z } : null,
    playTime: state.playTime,
    arrows: arrows.length,
    camYaw,
    camPitch,
    pad: gamepad.connected,
    killCam: !!killCam,
    crouching: !!(player && player.crouching),
    ammo: player ? player.arrows : 0,
    pickups: arrowPickups.length,
    gliding: !!(player && player.gliding),
    gliderAvailable: !!verticalWorld.glider.available,
  }),
  teleport: (x, z) => {
    player.pos.set(x, playerGroundHeight(x, z), z);
  },
  hudDraw: { canvas: hudCanvas, texture: hudTexture, state: hudState },
  debug: {
    setCam: (yaw, pitch, dist) => {
      debugCam = { yaw, pitch, dist };
    },
    clearCam: () => {
      debugCam = null;
    },
    arrowStates: () => arrows.map((a) => ({ owner: a.owner, x: +a.mesh.position.x.toFixed(2), y: +a.mesh.position.y.toFixed(2), z: +a.mesh.position.z.toFixed(2), vx: +a.vel.x.toFixed(1), vy: +a.vel.y.toFixed(1), vz: +a.vel.z.toFixed(1), stuck: a.stuck })),
    aimAtPoint: (x, y, z) => {
      const target = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const camPos = new THREE.Vector3();
      for (let i = 0; i < 10; i++) {
        const right = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw));
        target.set(player.pos.x, player.pos.y + 1.55, player.pos.z).addScaledVector(right, CAM_SHOULDER);
        const cp = Math.cos(camPitch);
        const sp = Math.sin(camPitch);
        dir.set(Math.sin(camYaw) * cp, -sp, Math.cos(camYaw) * cp);
        camPos.copy(target).sub(dir.clone().multiplyScalar(camDist));
        const dx = x - camPos.x;
        const dy = y - camPos.y;
        const dz = z - camPos.z;
        camYaw = Math.atan2(dx, dz);
        camPitch = Math.asin(clamp(-dy / (Math.hypot(dx, dz) || 1), -1, 1));
      }
      debugCam = { yaw: camYaw, pitch: camPitch, dist: camDist };
    },
  },
  audio,
  player,
  enemies,
  vertical: verticalWorld,
  world,
  };
}

function parseGlbB64(b64) {
  return new Promise((resolve, reject) => {
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      new GLTFLoader().parse(bytes.buffer, '', resolve, reject);
    } catch (err) {
      reject(err);
    }
  });
}

async function loadTemplatesFromEmbedded() {
  const archerB64 = window.__ARCHER_GLB_B64 || '';
  if (!archerB64 || archerB64.startsWith('/*')) {
    startGameApp();
    return;
  }
  try {
    setArcherTemplate(await parseGlbB64(archerB64));
  } catch (err) {
    console.warn('GLB do arqueiro não carregou; usando o modelo procedural.', err);
  }
  const otterB64 = window.__OTTER_GLB_B64 || '';
  if (otterB64 && !otterB64.startsWith('/*')) {
    try {
      setEnemyTemplate(await parseGlbB64(otterB64));
    } catch (err) {
      console.warn('GLB da lontra não carregou; inimigos usam o arqueiro antigo.', err);
    }
  }
  startGameApp();
}

loadTemplatesFromEmbedded();
