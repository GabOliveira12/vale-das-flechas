import * as THREE from 'three';
import {
  PLAY_RADIUS,
  MAX_HEALTH,
  PLAYER_START,
  SUN_DIR,
  LANDMARKS,
  ARCHER_SPAWNS,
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
import { createArcher, animateArcher, setNockedVisible, flashCharacter, setArcherTemplate } from './character.js';
import { AudioEngine } from './audio.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const FORWARD = new THREE.Vector3(0, 0, 1);
const DETECT_RANGE = 30;
const LEASH_RANGE = 24;
const PLAYER_RADIUS = 0.42;
const MAX_CHARGE = 0.7;
const CHARGE_MIN_SPEED = 24;
const CHARGE_MAX_SPEED = 64;
const ARROW_GRAVITY = 8.0;
const SHOVE_RANGE = 2.6;
const SHOVE_COOLDOWN = 0.6;
const SHOVE_STRENGTH = 5.5;
const DASH_SPEED = 17;
const DASH_DURATION = 0.16;
const DASH_COOLDOWN = 0.7;
const BASE_FOV = 58;
const MAX_ZOOM = 0.7;
const SLOW_MIN = 0.35;
const FAINT_TIME = 2.5;
const FAINT_DOWN_TIME = 2.0;

// ---- Elementos da interface --------------------------------------------
const canvas = document.querySelector('#game-canvas');
const hudEl = document.querySelector('#hud');
const overlayEl = document.querySelector('#overlay');
const ps1FxEl = document.querySelector('#ps1-fx');
let ps1FxReady = false;
let uiItems = [];
let uiIndex = 0;
const reticleEl = document.querySelector('#reticle');
const heartsEl = document.querySelector('#hearts');
const enemyCountEl = document.querySelector('#enemy-count');
const toastEl = document.querySelector('#toast');
const vignetteEl = document.querySelector('#vignette');
const hitmarkerEl = document.querySelector('#hitmarker');
const hintEl = document.querySelector('#controls-hint');
const chargeWrapEl = document.querySelector('#charge-wrap');
const chargeFillEl = document.querySelector('#charge-fill');
const tipEl = document.querySelector('#tip');
const weekdayEl = document.querySelector('#hud-weekday');
const dateEl = document.querySelector('#hud-date');
const clockEl = document.querySelector('#hud-clock');
const statusEl = document.querySelector('#hud-status');
const portraitEl = document.querySelector('#portrait');
let portraitFlashTimer = null;
const allSoundLabels = () => document.querySelectorAll('.sound-label');
let tipTimer = null;

// ---- Renderizador e cena ------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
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
  renderer.setRenderTarget(psTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  postMaterial.uniforms.uTime.value = time;
  renderer.render(postScene, postCamera);
}

const world = createWorld(scene);
const audio = new AudioEngine();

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

// Input.
const keys = new Set();
const gamepad = {
  connected: false,
  moveX: 0,
  moveY: 0,
  lookX: 0,
  lookY: 0,
  jumpHeld: false,
  swallowA: false,
  prev: {},
};

// Entidades.
const enemies = [];
let player = null;
const arrows = [];
const particles = [];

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

function spawnArrow(owner, origin, dir, speed, gravity, damage, source) {
  const mesh = createArrowMesh(owner);
  mesh.position.copy(origin);
  mesh.quaternion.setFromUnitVectors(FORWARD, dir);
  scene.add(mesh);
  const trail = makeTrail(owner === 'player' ? 0xfff3c0 : 0xff8a3c);
  trail.history = [origin.clone()];
  scene.add(trail.line);
  arrows.push({ owner, mesh, trail, vel: dir.clone().multiplyScalar(speed), gravity, damage, source, life: 5, stuck: false, stuckT: 0 });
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
    this.reset();
  }

  reset() {
    this.pos.set(PLAYER_START.x, playerGroundHeight(PLAYER_START.x, PLAYER_START.z), PLAYER_START.z);
    this.vel.set(0, 0, 0);
    this.velY = 0;
    this.yaw = PLAYER_START.yaw;
    this.grounded = true;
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
      this.pos.y = playerGroundHeight(this.pos.x, this.pos.z);
      this.rig.visual.rotation.x = -1.3 * clamp(this.deathT / 0.5, 0, 1);
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      return;
    }

    if (this.fainted) {
      this.faintTimer -= dt;
      const fall = clamp((FAINT_DOWN_TIME - this.faintTimer) / 0.3, 0, 1);
      this.rig.visual.rotation.x = -1.35 * fall;
      if (this.faintTimer <= 0) {
        this.fainted = false;
        this.faintTimer = 0;
        this.rig.visual.rotation.x = 0;
      }
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      return;
    }

    const control = state.endTimer <= 0 && state.mode === 'playing';

    if (control) {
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
        const targetSpeed = 6.0 * (inWater ? 0.55 : 1);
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
        audio.jump();
      }
    } else {
      this.speed = 0;
      this.vel.x = damp(this.vel.x, 0, 8, dt);
      this.vel.z = damp(this.vel.z, 0, 8, dt);
    }

    // Vertical.
    if (!this.grounded) {
      this.velY -= 22 * dt;
      this.pos.y += this.velY * dt;
      const ground = playerGroundHeight(this.pos.x, this.pos.z);
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.grounded = true;
        this.velY = 0;
        audio.landing('grass', 0.6);
      }
    } else {
      this.pos.y = playerGroundHeight(this.pos.x, this.pos.z);
    }

    // Rotação.
    this.yaw = dampAngle(this.yaw, camYaw, 14, dt);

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

    if (this.flash > 0) flashCharacter(this.rig, this.flash);
    setNockedVisible(this.rig, this.charging || this.cooldown <= 0.06);

    animateArcher(this.rig, {
      walkPhase: this.walkPhase,
      move: this.moveAmount,
      sprint: this.dashTimer > 0 ? 1 : 0,
      aim: this.aimBlend,
      draw: this.draw,
      shove: this.shove,
      grounded: this.grounded,
      time,
      dt,
    });

    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
  }

  bowWorldPosition(out) {
    this.rig.root.updateMatrixWorld(true);
    return this.rig.bow.getWorldPosition(out);
  }

  takeHit() {
    if (this.invuln > 0 || this.dead) return;
    this.invuln = 0.4;
    this.health--;
    this.flash = 0.8;
    audio.hurt();
    addShake(0.5);
    vignetteFlash(0.6);
    updateHearts(this.health);
    flashPortrait();
    if (this.health <= 0) {
      this.dead = true;
      this.deathT = 0;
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
    audio.faint();
    addShake(0.35);
    vignetteFlash(0.4);
    animateArcher(this.rig, {
      walkPhase: 0,
      move: 0,
      sprint: 0,
      aim: 0,
      draw: 0,
      shove: 0,
      grounded: true,
      time: 0,
    });
    setNockedVisible(this.rig, false);
    spawnBurst(new THREE.Vector3(this.pos.x, this.pos.y + 0.3, this.pos.z), [0x9a917c, 0x7b7462], 6, { speed: 1.6, gravity: -6 });
  }
}

function resolvePlayer(pos) {
  for (const c of world.colliders) {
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
    this.home = new THREE.Vector3(spawn.x, 0, spawn.z);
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
    this.alertMark = createAlertMark();
    scene.add(this.alertMark);
    this.reset();
  }

  reset() {
    this.pos.set(this.home.x, terrainHeight(this.home.x, this.home.z), this.home.z);
    this.alive = true;
    this.alerted = false;
    this.hp = 100;
    this.stagger = 0;
    this.flash = 0;
    this.idleTimer = 1;
    this.cooldown = 1.2 + Math.random() * 1.4;
    this.drawing = false;
    this.draw = 0;
    this.deathT = 0;
    this.knock.set(0, 0);
    this.yaw = Math.random() * Math.PI * 2;
    this.rig.root.visible = true;
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    this.rig.visual.rotation.set(0, 0, 0);
    this.rig.visual.position.set(0, 0, 0);
    this.rig.visual.scale.set(1, 1, 1);
    this.bar.group.visible = false;
    this.aimLine.visible = false;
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

  takeDamage(dmg, point) {
    if (!this.alive) return false;
    this.hp -= dmg;
    this.flash = 0.6;
    this.stagger = 0.22;
    this.alerted = true;
    this.drawing = false;
    this.draw = 0;
    this.bar.group.visible = true;
    this.updateBar();
    if (this.hp <= 0) {
      this.die(point);
      return true;
    }
    audio.hit(spatialVolume(Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z)));
    spawnBurst(point, [0xffb24a, 0xffe07a, 0xff8a3c], 8);
    return true;
  }

  die(point) {
    this.alive = false;
    this.deathT = 0;
    this.aimLine.visible = false;
    this.bar.group.visible = false;
    this.alertMark.visible = false;
    this.rig.visual.rotation.x = 0;
    state.kills++;
    audio.kill();
    spawnLeafBurst(new THREE.Vector3(point.x, this.pos.y + 1.3, point.z));
    updateHUD();
    const remaining = enemies.filter((e) => e.alive).length;
    showToast(remaining > 0 ? `Arqueiro derrotado — ${remaining} restante(s)` : 'O vale voltou a respirar');
    if (state.kills >= enemies.length) triggerWin();
  }

  update(dt, time, active) {
    if (!this.alive) {
      this.deathT += dt;
      const t = clamp(this.deathT / 0.45, 0, 1);
      this.rig.visual.rotation.x = -1.35 * t;
      if (this.deathT > 0.55) this.rig.root.position.y = this.pos.y - (this.deathT - 0.55) * 0.9;
      if (this.deathT > 2.5) this.rig.root.visible = false;
      this.rig.root.rotation.y = this.yaw;
      return;
    }

    this.flash = Math.max(0, this.flash - dt * 3);
    if (this.flash > 0) flashCharacter(this.rig, this.flash);

    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const toPlayerYaw = Math.atan2(dx, dz);

    // Detecção.
    if (active && !this.alerted && !player.dead && state.endTimer <= 0 && horiz < DETECT_RANGE) {
      this.alert();
    }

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
          if (this.cooldown <= 0 && horiz < 38 && !player.dead) {
            this.drawing = true;
            this.draw = 0;
            this.drawDuration = clamp(1.45 - horiz * 0.008, 1.0, 1.5);
          }
        }
      }
    }

    // Movimento (com empurrão do jogador).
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
    this.speed = speed;
    this.moveAmount = clamp(speed / 3, 0, 1);
    if (speed > 0.4) this.walkPhase += dt * (4 + speed * 1.4);

    const aimBlend = this.drawing ? 1 : this.alerted ? 0.35 : 0;
    const drawBlend = this.drawing ? clamp(this.draw / this.drawDuration, 0, 1) : 0;

    animateArcher(this.rig, {
      walkPhase: this.walkPhase,
      move: this.moveAmount,
      sprint: 0,
      aim: aimBlend,
      draw: drawBlend,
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
    this.cooldown = 1.3 + Math.random() * 1.1;
  }
}

function resolveEnemy(e, prevX, prevZ) {
  // Reverte se entrou na água.
  if (waterDepth(e.pos.x, e.pos.z) > 0.1) {
    e.pos.x = prevX;
    e.pos.z = prevZ;
  }
  for (const c of world.colliders) {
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
  // Não atravessa o jogador.
  const pdx = e.pos.x - player.pos.x;
  const pdz = e.pos.z - player.pos.z;
  const pmin = 0.95;
  const pd2 = pdx * pdx + pdz * pdz;
  if (pd2 < pmin * pmin) {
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
  const target = new THREE.Vector3(player.pos.x, player.pos.y + 1.55, player.pos.z);
  const right = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw));
  target.addScaledVector(right, CAM_SHOULDER);
  const cosP = Math.cos(camPitch);
  const sinP = Math.sin(camPitch);
  const dir = new THREE.Vector3(Math.sin(camYaw) * cosP, -sinP, Math.cos(camYaw) * cosP);
  const desired = target.clone().sub(dir.clone().multiplyScalar(camDist));

  const ground = surfaceHeight(desired.x, desired.z) + 0.45;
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

  const zoomRatio = player.charging && !player.dead && !player.fainted ? clamp(player.charge / MAX_CHARGE, 0, 1) : 0;
  const targetFov = lerp(BASE_FOV, BASE_FOV * MAX_ZOOM, zoomRatio);
  currentFov = damp(currentFov, targetFov, 12, realDt);
  camera.fov = currentFov;
  camera.updateProjectionMatrix();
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

// ---- HUD -----------------------------------------------------------------
function updateHearts(justLost = -1) {
  let html = '';
  for (let i = 0; i < MAX_HEALTH; i++) {
    let cls = 'heart';
    if (i < player.health) cls += ' full';
    else if (i === justLost) cls += ' lost';
    else cls += ' empty';
    html += `<span class="${cls}"></span>`;
  }
  heartsEl.innerHTML = html;
}

function flashPortrait() {
  if (!portraitEl) return;
  portraitEl.classList.remove('flash');
  void portraitEl.offsetWidth;
  portraitEl.classList.add('flash');
  clearTimeout(portraitFlashTimer);
  portraitFlashTimer = setTimeout(() => portraitEl.classList.remove('flash'), 620);
}

function setHudDate() {
  const now = new Date();
  const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  if (weekdayEl) weekdayEl.textContent = days[now.getDay()];
  if (dateEl) dateEl.textContent = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;
}

let lastClockText = '';
let lastStatusText = '';

function updateCozyHud() {
  if (clockEl) {
    const total = Math.floor(18 * 60 + 40 + state.playTime * 0.25) % 1440;
    const text = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    if (text !== lastClockText) {
      lastClockText = text;
      clockEl.textContent = text;
    }
  }
  if (statusEl) {
    let status = 'Calmo';
    if (state.mode === 'playing') {
      if (player.fainted) status = 'Desmaiado';
      else if (player.dead) status = 'Caído';
      else if (player.charging) {
        if (player.holdTime >= FAINT_TIME - 0.7) status = 'Sem ar!';
        else if (player.charge >= MAX_CHARGE) status = 'Carga máx.';
        else status = 'Mirando';
      } else if (player.health <= 2) status = 'Ferido';
    } else if (state.mode === 'paused') status = 'Pausa';
    if (status !== lastStatusText) {
      lastStatusText = status;
      statusEl.textContent = status;
    }
  }
}

function updateHUD() {
  updateHearts();
  enemyCountEl.textContent = String(state.kills);
}

function updateSoundLabels() {
  allSoundLabels().forEach((el) => {
    el.textContent = audio.enabled ? 'som ligado' : 'som desligado';
    el.classList.toggle('off', !audio.enabled);
  });
}

function showToast(text, ms = 1900) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove('show'), ms);
}

function showTutorialTip() {
  if (!tipEl) return;
  tipEl.classList.add('show');
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => tipEl.classList.remove('show'), 5600);
}

function hideTutorialTip() {
  clearTimeout(tipTimer);
  if (tipEl) tipEl.classList.remove('show');
}

function vignetteFlash(v = 0.5) {
  vignetteEl.style.transition = 'none';
  vignetteEl.style.opacity = String(v);
  requestAnimationFrame(() => {
    vignetteEl.style.transition = 'opacity 0.5s ease';
    vignetteEl.style.opacity = '0';
  });
}

function hitmarker() {
  hitmarkerEl.classList.remove('pop');
  void hitmarkerEl.offsetWidth;
  hitmarkerEl.classList.add('pop');
}

// ---- Tiros ---------------------------------------------------------------
function releaseArrow() {
  if (state.mode !== 'playing' || player.dead || player.fainted || state.endTimer > 0) return;
  if (!player.charging) return;
  const ratio = clamp(player.charge / MAX_CHARGE, 0, 1);
  const speed = lerp(CHARGE_MIN_SPEED, CHARGE_MAX_SPEED, ratio);
  player.charging = false;
  player.charge = 0;
  player.cooldown = 0.35;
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
  if (state.mode !== 'playing' || player.dead || player.fainted || state.endTimer > 0) return;
  if (player.shoveCooldown > 0) return;
  player.shoveCooldown = SHOVE_COOLDOWN;
  player.shoveTimer = 0.22;
  audio.shove();

  const fx = Math.sin(camYaw);
  const fz = Math.cos(camYaw);
  let hitAny = false;
  for (const e of enemies) {
    if (!e.alive) continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SHOVE_RANGE) continue;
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
    const prev = a.mesh.position.clone();
    a.vel.y -= a.gravity * dt;
    const next = prev.clone().addScaledVector(a.vel, dt);
    let hit = false;

    if (a.owner === 'player') {
      for (const e of enemies) {
        if (!e.alive) continue;
        const res = arrowHitsCharacter(prev, next, e.pos, 1.2, 0.55, 1.9, 0.38);
        if (res.hit) {
          const dmg = res.head ? 70 : 50;
          e.takeDamage(dmg, next);
          state.hits++;
          hitmarker();
          hit = true;
          break;
        }
      }
    } else if (!player.dead && state.endTimer <= 0) {
      const res = arrowHitsCharacter(prev, next, player.pos, 1.25, 0.6, 1.95, 0.42);
      if (res.hit) {
        player.takeHit();
        hit = true;
      }
    }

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
  overlayEl.dataset.kind = kind;
  overlayEl.classList.remove('hidden');
  hudEl.classList.add('hidden');
  if (chargeWrapEl) chargeWrapEl.classList.remove('show');
  hideTutorialTip();
  overlayEl.innerHTML = overlayMarkup(kind);
  updateSoundLabels();
  setupOverlayNav();
  updateOverlayScale();
}

function hideOverlay() {
  overlayEl.classList.add('hidden');
  hudEl.classList.remove('hidden');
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
      <div class="ui-footer"><span>6 ARQUEIROS · 5 CORAÇÕES</span>${uiFooterHint()}</div>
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
            <p><b>Esc</b> pausa · <b>R</b> reinicia · <b>M</b> som</p>
          </div>
          <div class="ui-help-col">
            <div class="ui-help-head">CONTROLE</div>
            <p><b>Analógico esq.</b> mover</p>
            <p><b>Analógico dir.</b> mirar</p>
            <p><b>R2</b> segura e solta: arma e atira</p>
            <p><b>L2</b> empurra · <b>A</b> pula</p>
            <p><b>R1</b> dash · <b>Start</b> pausa</p>
            <p><b>A / Start</b> confirmam o menu</p>
          </div>
        </div>
        <div class="ui-help-warn">Prender a respiração por 2,5 s faz o arqueiro desmaiar.</div>
      </div>
      <nav class="menu-list ui-help-nav" role="menu">
        ${menuItem('back', 'Voltar', true)}
      </nav>
      <div class="ui-footer"><span>VALE DAS FLECHAS</span><span class="ui-keys"><b>ESC</b> voltar</span></div>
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
  showToast('Siga as trilhas de pedra e explore o vale', 2800);
}

function resetGame() {
  player.reset();
  for (const e of enemies) e.reset();
  for (const a of arrows) removeArrow(a);
  arrows.length = 0;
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
  state.endTimer = 1.0;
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
      if (lm.id !== 'clareira') showToast(`Você chegou às ${lm.name}`);
    }
  }
}

// ---- Entrada -------------------------------------------------------------
function onKeyDown(e) {
  if (e.code === 'Space') e.preventDefault();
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
    camYaw -= e.movementX * 0.0022;
    camPitch += e.movementY * 0.0020;
    camPitch = clamp(camPitch, -1.55, 1.55);
  }
}

function beginCharge() {
  if (state.mode !== 'playing' || state.endTimer > 0 || player.dead || player.fainted) return;
  if (player.charging) return;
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
  if (state.mode !== 'playing' || state.endTimer > 0 || player.dead || player.fainted) return;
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
      gamepad.prev = {};
    }
    return;
  }

  if (!gamepad.connected) {
    gamepad.connected = true;
    showToast('Controle conectado — R2 atira, A pula, L2 empurra, R1 dash', 3600);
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

  if (state.mode === 'playing') {
    if (!cur.a) gamepad.swallowA = false;
    gamepad.jumpHeld = cur.a && !gamepad.swallowA;
    if (edge('lt')) tryShove();
    if (edge('rt')) beginCharge();
    if (!cur.rt && prev.rt) endCharge();
    if (edge('rb')) player.dash();
    if (edge('start')) pauseGame();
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
    updateParticles(dt);
    updateDiscovery();
    updateReticle();
    updateChargeBar();
  } else {
    updateParticles(dt);
    updateSunlight(player ? player.pos : new THREE.Vector3(0, 0, 0));
  }

  const anyAlerted = state.mode === 'playing' && enemies.some((e) => e.alive && e.alerted);
  audio.setCombat(anyAlerted);
  world.updateAmbient(dt, time, camera);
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
  reticleEl.classList.toggle('enemy', targeting);
  reticleEl.classList.toggle('aiming', player.charging);
  reticleEl.classList.toggle('charged', player.charging && player.charge >= MAX_CHARGE);
}

function updateChargeBar() {
  if (player && player.charging && state.mode === 'playing' && !player.dead && state.endTimer <= 0) {
    const ratio = clamp(player.charge / MAX_CHARGE, 0, 1);
    chargeWrapEl.classList.add('show');
    chargeFillEl.style.width = `${(ratio * 100).toFixed(1)}%`;
    chargeFillEl.classList.toggle('full', ratio >= 1);
  } else {
    chargeWrapEl.classList.remove('show');
  }
}

// ---- Inicialização -------------------------------------------------------
function init() {
  initPs1Fx();
  player = new Player();
  ARCHER_SPAWNS.forEach((s, i) => enemies.push(new Archer(s, i)));
  updateHUD();
  updateSoundLabels();
  setHudDate();

  canvas.addEventListener('mousedown', onMouseDown);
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
  const ps1Scale = Math.max(2, Math.round(h / 270));
  const rw = Math.max(1, Math.round(w / ps1Scale));
  const rh = Math.max(1, Math.round(h / ps1Scale));
  psTarget.setSize(rw, rh);
  postMaterial.uniforms.uResolution.value.set(rw, rh);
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
  }),
  teleport: (x, z) => {
    player.pos.set(x, playerGroundHeight(x, z), z);
  },
  debug: {
    setCam: (yaw, pitch, dist) => {
      debugCam = { yaw, pitch, dist };
    },
    clearCam: () => {
      debugCam = null;
    },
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
  };
}

function loadArcherFromEmbedded() {
  const b64 = window.__ARCHER_GLB_B64 || '';
  if (!b64 || b64.startsWith('/*')) {
    startGameApp();
    return;
  }
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const loader = new GLTFLoader();
    loader.parse(
      bytes.buffer,
      '',
      (gltf) => {
        setArcherTemplate(gltf);
        startGameApp();
      },
      (err) => {
        console.warn('GLB do arqueiro não carregou; usando o modelo procedural.', err);
        startGameApp();
      },
    );
  } catch (err) {
    console.warn('GLB do arqueiro não carregou; usando o modelo procedural.', err);
    startGameApp();
  }
}

loadArcherFromEmbedded();
