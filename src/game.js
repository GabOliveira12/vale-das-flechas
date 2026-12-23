import * as THREE from 'three';
import {
  MAX_HEALTH,
  PLAYER_START,
  SUN_DIR,
  LANDMARKS,
  ARCHER_SPAWNS,
  WATER,
  PATHS,
  LOGO,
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
import { createVerticalWorld } from './vertical.js';
import { createArcher, animateArcher, setNockedVisible, flashCharacter, setArcherTemplate, setEnemyTemplate } from './character.js';
import { AudioEngine } from './audio.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { state, enemies, arrows, particles, arrowPickups, keys, gamepad, shared, hooks, cameraState, inputState } from './state.js';
import { spawnBurst, spawnLeafBurst, updateParticles } from './particles.js';
import { spawnArrow, updateArrows, releaseArrow, removeArrow, updateTrail, raySphere, dropArrowPickup, clearArrowPickups, updateArrowPickups, solveBallistic, spatialVolume, arrowHitsCharacter } from './arrows.js';
import { updateCamera, getCameraTarget, startHeadshotReplay, updateKillCamReplay, updateSunlight, addShake } from './camera.js';
import { hudCanvas, hudCtx, hudTexture, hudState, updateHearts, flashPortrait, setHudDate, updateCozyHud, updateHUD, updateSoundLabels, showToast, showTutorialTip, hideTutorialTip, vignetteFlash, hitmarker, drawHud } from './hud.js';
import { toggleMap } from './map.js';
import { initInput, pollGamepad, requestLock, canGrabGlider, ladderAction } from './input.js';
import { Player, tryShove } from './player.js';
import { Archer, enemyVisionRange, enemyVisionStatus, updateVisionDebug } from './enemy.js';
import { renderer, scene, camera, psTarget, postMaterial, renderPS1 } from './render-ps1.js';
import { supportHeightAt, deckRimAt, activeHelixAt, colliderActiveAtY, firstSolidHitInfo, pushOutOfSolids } from './collision.js';
import { initPs1Fx, setPs1FxScale } from './ps1-fx.js';
import { createValeLevelRuntime, getActiveLevel, setActiveLevel } from './levels/level-runtime.js';
import { createLevelManager } from './levels/level-manager.js';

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
hooks.startGame = startCampaign;
hooks.pauseGame = pauseGame;
hooks.moveOverlayFocus = moveOverlayFocus;
hooks.activateOverlayFocus = activateOverlayFocus;
hooks.tryShove = tryShove;
hooks.triggerWin = triggerWin;
hooks.triggerLoss = triggerLoss;
hooks.enemyVisionRange = enemyVisionRange;

const SLOW_MIN = 0.35;

// ---- Elementos da interface --------------------------------------------
const overlayEl = document.querySelector('#overlay');
shared.overlayEl = overlayEl;
let uiItems = [];
let uiIndex = 0;

const world = createWorld(scene);
// O vale vertical (árvores gigantes, casas, decks, hélice e planador) é
// construído sobre o mesmo mundo; ele acrescenta colisores e superfícies.
const verticalWorld = createVerticalWorld(scene, world);
// Agrupa tudo que veio do vale para esconder o cenário aberto durante a
// campanha, sem mexer nas luzes/funções que continuam visíveis à noite.
const valeRoot = new THREE.Group();
valeRoot.name = 'vale-root';
for (const child of [...scene.children]) valeRoot.add(child);
scene.add(valeRoot);
if (scene.fog) { scene.fog.near = 28; scene.fog.far = 140; }
const audio = new AudioEngine();
shared.world = world;
shared.verticalWorld = verticalWorld;
shared.audio = audio;
shared.level = createValeLevelRuntime();
const levelManager = createLevelManager({ valeRoot, valeLevel: shared.level });

// ---- Estado (definido em state.js) ----------------------------------------

// Câmera: estado e funções em state.js/camera.js.
let menuAngle = 0;
let killCam = null;
Object.defineProperty(shared, 'killCam', { get: () => killCam, set: (v) => { killCam = v; }, configurable: true });

// Entidades (enemies/arrows/particles/arrowPickups vêm de state.js).
let player = null;

// ---- Jogador -------------------------------------------------------------
// ---- Tiros ---------------------------------------------------------------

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
      <div class="ui-footer"><span>3 FASES · 5 CORAÇÕES</span>${uiFooterHint()}</div>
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
  levelManager.stop();
  state.mode = 'menu';
  state.endTimer = 0;
  state.endKind = null;
  player.controlLocked = false;
  showOverlay('menu');
}


function startCampaign(index = 0) {
  if (!levelManager.start(index)) return false;
  killCam = null;
  hideOverlay();
  state.mode = 'playing';
  state.endTimer = 0;
  state.endKind = null;
  player.controlLocked = false;
  updateHUD();
  requestLock();
  return true;
}

function startValeGame() {
  levelManager.stop();
  resetValeGame();
  hideOverlay();
  state.mode = 'playing';
  state.endTimer = 0;
  state.endKind = null;
  player.controlLocked = false;
  updateHUD();
  requestLock();
}

function resetValeGame() {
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

  const campaignTransition = state.campaign.active && state.campaign.transitioning;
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
  } else if (state.mode === 'playing' && !campaignTransition) {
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

  levelManager.update();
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
  updateVisionDebug();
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
    if (action === 'start') startCampaign();
    else if (action === 'resume') resumeGame();
    else if (action === 'restart') startCampaign();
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
  startGame: startCampaign,
  startVale: startValeGame,
  resetVale: resetValeGame,
  resetGame: resetValeGame,
  shoot: releaseArrow,
  shove: tryShove,
  getState: () => ({
    mode: state.mode,
    levelId: shared.level?.id,
    campaignPhase: state.campaign.phase,
    campaignActive: state.campaign.active,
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
    player.pos.set(x, shared.level.groundAt(x, z), z);
  },
  hudDraw: { canvas: hudCanvas, texture: hudTexture, state: hudState },
  debug: {
    setCam: (yaw, pitch, dist) => {
      cameraState.debugCam = { yaw, pitch, dist };
    },
    clearCam: () => {
      cameraState.debugCam = null;
    },
    getLevel: () => getActiveLevel(),
    supportHeightAt: (x, z, maxY) => supportHeightAt(x, z, maxY),
    arrowHitsCharacter: (prev, next, pos, scaleY) => arrowHitsCharacter(prev, next, pos, scaleY),
    setLevel: (level) => setActiveLevel(level),
    visionStatus: (index) => enemyVisionStatus(enemies[index]),
    arrowStates: () => arrows.map((a) => ({ owner: a.owner, x: +a.mesh.position.x.toFixed(2), y: +a.mesh.position.y.toFixed(2), z: +a.mesh.position.z.toFixed(2), vx: +a.vel.x.toFixed(1), vy: +a.vel.y.toFixed(1), vz: +a.vel.z.toFixed(1), stuck: a.stuck })),
    solidHitInfo: (ax, ay, az, bx, by, bz, includeSurfaces = true) => {
      const hit = firstSolidHitInfo(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz), includeSurfaces);
      return hit ? { t: hit.t, point: { x: hit.point.x, y: hit.point.y, z: hit.point.z }, blocker: hit.blocker } : null;
    },
    pushOut: (x, y, z, radius) => {
      const p = { x, y, z };
      pushOutOfSolids(p, radius, p.y);
      return { x: p.x, y: p.y, z: p.z };
    },
    cameraInfo: () => {
      const dir = new THREE.Vector3();
      shared.camera.getWorldDirection(dir);
      const target = getCameraTarget(new THREE.Vector3());
      return {
        pos: [shared.camera.position.x, shared.camera.position.y, shared.camera.position.z],
        dir: [dir.x, dir.y, dir.z],
        target: [target.x, target.y, target.z],
        yaw: cameraState.camYaw, pitch: cameraState.camPitch, dist: cameraState.camDist,
      };
    },
    aimAtPoint: (x, y, z) => {
      // A câmera olha para o pivô (jogador + ombro adaptativo); para acertar
      // um ponto basta apontar a linha câmera→pivô na direção dele.
      const target = new THREE.Vector3();
      for (let i = 0; i < 12; i++) {
        getCameraTarget(target);
        const dx = x - target.x;
        const dy = y - target.y;
        const dz = z - target.z;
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
  window.__campaign = {
    start: startCampaign,
    restart: startCampaign,
    advance: () => levelManager.advance(),
    loadLevel: (index) => startCampaign(index),
    getState: () => levelManager.getState(),
    toTitle: returnToTitle,
    manager: levelManager,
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
