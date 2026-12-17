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
  FORWARD,
  MAX_CHARGE,
  CHARGE_MIN_SPEED,
  CHARGE_MAX_SPEED,
  ARROW_GRAVITY,
  BASE_FOV,
  CAM_SHOULDER,
  camDistBase,
  FAINT_TIME,
  CROUCH_SPEED_FACTOR,
  PLAYER_RADIUS,
  DASH_SPEED,
  DASH_DURATION,
  DASH_COOLDOWN,
  STEP_UP_HEIGHT,
  STEP_DOWN_HEIGHT,
  FAINT_DOWN_TIME,
} from './config.js';
import { createWorld } from './world.js';
import { createVerticalWorld, highestSurfaceAt, surfaceYAt } from './vertical.js';
import { createArcher, animateArcher, setNockedVisible, flashCharacter, setArcherTemplate, setEnemyTemplate } from './character.js';
import { AudioEngine } from './audio.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { state, enemies, arrows, particles, arrowPickups, keys, gamepad, shared, hooks, cameraState, inputState } from './state.js';
import { spawnBurst, spawnLeafBurst, updateParticles } from './particles.js';
import { spawnArrow, updateArrows, releaseArrow, removeArrow, updateTrail, raySphere, dropArrowPickup, clearArrowPickups, updateArrowPickups, solveBallistic, spatialVolume } from './arrows.js';
import { updateCamera, startHeadshotReplay, updateKillCamReplay, updateSunlight, addShake } from './camera.js';
import { hudCanvas, hudCtx, hudTexture, hudState, updateHearts, flashPortrait, setHudDate, updateCozyHud, updateHUD, updateSoundLabels, showToast, showTutorialTip, hideTutorialTip, vignetteFlash, hitmarker, drawHud } from './hud.js';
import { toggleMap } from './map.js';
import { initInput, pollGamepad, requestLock, canGrabGlider, ladderAction } from './input.js';
import { Player } from './player.js';
import { Archer, enemyVisionRange } from './enemy.js';

// Ligações usadas por arrows.js sem criar import circular.
hooks.hitmarker = hitmarker;
hooks.startHeadshotReplay = startHeadshotReplay;
hooks.supportHeightAt = supportHeightAt;
hooks.deckRimAt = deckRimAt;
hooks.activeHelixAt = activeHelixAt;
hooks.colliderActiveAtY = colliderActiveAtY;
hooks.canGrabGlider = canGrabGlider;
hooks.ladderAction = ladderAction;
hooks.requestLock = requestLock;
hooks.startGame = startGame;
hooks.pauseGame = pauseGame;
hooks.moveOverlayFocus = moveOverlayFocus;
hooks.activateOverlayFocus = activateOverlayFocus;
hooks.tryShove = tryShove;
hooks.triggerWin = triggerWin;
hooks.enemyVisionRange = enemyVisionRange;

const SHOVE_RANGE = 2.6;
const SHOVE_COOLDOWN = 0.6;
const SHOVE_STRENGTH = 5.5;
const SLOW_MIN = 0.35;

// ---- Elementos da interface --------------------------------------------
const canvas = document.querySelector('#game-canvas');
shared.canvas = canvas;
const overlayEl = document.querySelector('#overlay');
shared.overlayEl = overlayEl;
const ps1FxEl = document.querySelector('#ps1-fx');
let ps1FxReady = false;
let uiItems = [];
let uiIndex = 0;

// ---- Renderizador e cena ------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.13;
renderer.outputColorSpace = THREE.SRGBColorSpace;
shared.renderer = renderer;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 700);
camera.position.set(0, 16, 42);
shared.scene = scene;
shared.camera = camera;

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
shared.world = world;
shared.verticalWorld = verticalWorld;
shared.audio = audio;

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

// ---- Estado (definido em state.js) ----------------------------------------

// Câmera: estado e funções em state.js/camera.js.
let menuAngle = 0;
let killCam = null;
Object.defineProperty(shared, 'killCam', { get: () => killCam, set: (v) => { killCam = v; }, configurable: true });

// Entidades (enemies/arrows/particles/arrowPickups vêm de state.js).
let player = null;

// ---- Jogador -------------------------------------------------------------
// ---- Tiros ---------------------------------------------------------------

function tryShove() {
  if (state.mode !== 'playing' || player.dead || player.fainted || player.gliding || state.endTimer > 0) return;
  if (player.shoveCooldown > 0) return;
  player.shoveCooldown = SHOVE_COOLDOWN;
  player.shoveTimer = 0.22;
  player.shoveAnimTimer = 0.55;
  audio.shove();

  const fx = Math.sin(cameraState.camYaw);
  const fz = Math.cos(cameraState.camYaw);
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


// ---- Fluxo de jogo -------------------------------------------------------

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
  cameraState.camYaw = PLAYER_START.yaw;
  cameraState.camPitch = 0.28;
  cameraState.camDist = camDistBase;
  cameraState.camShake = 0;
  cameraState.currentFov = BASE_FOV;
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

function computeTimeScale() {
  if (player && player.charging && !player.dead && !player.fainted && state.mode === 'playing') {
    const ratio = clamp(player.charge / MAX_CHARGE, 0, 1);
    return 1 - (1 - SLOW_MIN) * Math.pow(ratio, 3);
  }
  return 1;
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
    if (inputState.pointerLockFailed && state.endTimer <= 0) {
      if (keys.has('KeyQ')) cameraState.camYaw += 2.2 * dt;
      if (keys.has('KeyE')) cameraState.camYaw -= 2.2 * dt;
      if (keys.has('ArrowLeft')) cameraState.camYaw += 2.2 * dt;
      if (keys.has('ArrowRight')) cameraState.camYaw -= 2.2 * dt;
      if (keys.has('ArrowUp')) cameraState.camPitch -= 1.5 * dt;
      if (keys.has('ArrowDown')) cameraState.camPitch += 1.5 * dt;
      cameraState.camPitch = clamp(cameraState.camPitch, -1.55, 1.55);
    }

    // Câmera pelo analógico direito do controle.
    if (gamepad.lookX !== 0 || gamepad.lookY !== 0) {
      cameraState.camYaw -= gamepad.lookX * 2.4 * realDt;
      cameraState.camPitch += gamepad.lookY * 1.9 * realDt;
      cameraState.camPitch = clamp(cameraState.camPitch, -1.55, 1.55);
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
  shared.player = player;
  ARCHER_SPAWNS.forEach((s, i) => enemies.push(new Archer(s, i)));
  verticalWorld.enemySpawns.forEach((s, i) => enemies.push(new Archer(s, ARCHER_SPAWNS.length + i)));
  updateHUD();
  updateSoundLabels();
  setHudDate();

  initInput();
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
    camYaw: cameraState.camYaw,
    camPitch: cameraState.camPitch,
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
      cameraState.debugCam = { yaw, pitch, dist };
    },
    clearCam: () => {
      cameraState.debugCam = null;
    },
    arrowStates: () => arrows.map((a) => ({ owner: a.owner, x: +a.mesh.position.x.toFixed(2), y: +a.mesh.position.y.toFixed(2), z: +a.mesh.position.z.toFixed(2), vx: +a.vel.x.toFixed(1), vy: +a.vel.y.toFixed(1), vz: +a.vel.z.toFixed(1), stuck: a.stuck })),
    aimAtPoint: (x, y, z) => {
      const target = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const camPos = new THREE.Vector3();
      for (let i = 0; i < 10; i++) {
        const right = new THREE.Vector3(-Math.cos(cameraState.camYaw), 0, Math.sin(cameraState.camYaw));
        target.set(player.pos.x, player.pos.y + 1.55, player.pos.z).addScaledVector(right, CAM_SHOULDER);
        const cp = Math.cos(cameraState.camPitch);
        const sp = Math.sin(cameraState.camPitch);
        dir.set(Math.sin(cameraState.camYaw) * cp, -sp, Math.cos(cameraState.camYaw) * cp);
        camPos.copy(target).sub(dir.clone().multiplyScalar(cameraState.camDist));
        const dx = x - camPos.x;
        const dy = y - camPos.y;
        const dz = z - camPos.z;
        cameraState.camYaw = Math.atan2(dx, dz);
        cameraState.camPitch = Math.asin(clamp(-dy / (Math.hypot(dx, dz) || 1), -1, 1));
      }
      cameraState.debugCam = { yaw: cameraState.camYaw, pitch: cameraState.camPitch, dist: cameraState.camDist };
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
