import * as THREE from 'three';
// Gerenciador da campanha: carrega níveis, limpa entidades, troca de fase e
// devolve o menu sem expor o vale aberto como modo de jogo.
import {
  state, enemies, arrows, particles, arrowPickups, shared, hooks, cameraState,
} from '../state.js';
import { removeArrow, clearArrowPickups } from '../arrows.js';
import { hideTutorialTip, updateHUD } from '../hud.js';
import { BASE_FOV, camDistBase } from '../config.js';
import { setActiveLevel } from './level-runtime.js';
import { PHASE_DEFS } from './placeholders.js';
import { createPoraoLevel } from './porao.js';
import { createCasaLevel } from './casa.js';
import { createFlorestaLevel } from './floresta.js';
import { setPostFx } from '../render-ps1.js';
import { setPs1FxIntensity } from '../ps1-fx.js';

function addFade() {
  const el = document.createElement('div');
  el.id = 'campaign-fade';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;inset:0;z-index:10020;background:#000;opacity:0;transition:opacity .14s linear;pointer-events:none;';
  document.body.appendChild(el);
  return el;
}

export function createLevelManager({ valeRoot, valeLevel }) {
  let active = false;
  let current = null;
  let transitionTimer = null;
  let fadeEl = null;
  const baseFog = shared.scene ? shared.scene.fog : null;

  function applyAtmosphere(level) {
    if (!shared.scene) return;
    const fog = level && level.atmosphere && level.atmosphere.fog;
    if (fog) shared.scene.fog = new THREE.Fog(fog.color, fog.near, fog.far);
    else shared.scene.fog = baseFog;
    const post = level && level.atmosphere && level.atmosphere.post;
    setPostFx(post || null);
    setPs1FxIntensity(post || null);
  }

  function fade(opacity, animate = true) {
    if (!fadeEl) fadeEl = addFade();
    fadeEl.style.transition = animate ? 'opacity .14s linear' : 'none';
    if (!animate) {
      fadeEl.style.opacity = String(opacity);
      void fadeEl.offsetWidth;
    } else {
      fadeEl.style.opacity = String(opacity);
    }
  }

  function clearEnemyScene() {
    for (const e of enemies) {
      shared.scene.remove(e.rig.root);
      shared.scene.remove(e.bar.group);
      shared.scene.remove(e.aimLine);
      shared.scene.remove(e.visionCone);
      shared.scene.remove(e.alertMark);
    }
    enemies.length = 0;
  }

  function clearTransient() {
    shared.killCam = null;
    for (const a of arrows) removeArrow(a);
    arrows.length = 0;
    clearArrowPickups();
    for (const p of particles) {
      shared.scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    particles.length = 0;
    clearEnemyScene();
    state.kills = 0;
    state.shots = 0;
    state.hits = 0;
    state.playTime = 0;
    state.endTimer = 0;
    state.endKind = null;
    state.firstDrawTipShown = false;
    hideTutorialTip();
  }

  function disposeCurrent() {
    if (!current) return;
    if (current.root) current.root.removeFromParent();
    if (current.dispose) current.dispose();
    current = null;
  }

  function loadLevel(index) {
    if (!Number.isInteger(index) || index < 0 || index >= PHASE_DEFS.length) return false;
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }
    disposeCurrent();
    clearTransient();
    state.campaign.phase = index;
    state.campaign.active = true;
    state.campaign.transitioning = false;
    state.campaign.completed = false;
    state.campaign.unlocked = {};
    state.campaign.flags = {};

    const level = index === 0 ? createPoraoLevel() : index === 1 ? createCasaLevel() : createFlorestaLevel();
    shared.scene.add(level.root);
    current = level;
    setActiveLevel(level);
    applyAtmosphere(level);

    if (valeRoot) valeRoot.visible = false;
    const p = shared.player;
    p.controlLocked = false;
    p.reset();
    cameraState.camYaw = level.spawn.yaw !== undefined ? level.spawn.yaw : 0;
    cameraState.camPitch = 0.28;
    cameraState.camDist = camDistBase;
    cameraState.camShake = 0;
    cameraState.currentFov = BASE_FOV;
    cameraState.debugCam = null;
    if (shared.camera) {
      shared.camera.fov = BASE_FOV;
      shared.camera.updateProjectionMatrix();
    }
    if (shared.world && shared.world.discovered) shared.world.discovered.clear();
    if (shared.verticalWorld && shared.verticalWorld.reset) shared.verticalWorld.reset();
    updateHUD();
    return true;
  }

  function start(index = 0) {
    active = true;
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }
    fade(1, false);
    const loaded = loadLevel(index);
    if (loaded) {
      requestAnimationFrame(() => fade(0, true));
    }
    return loaded;
  }

  function finishFinal() {
    state.campaign.transitioning = false;
    state.campaign.completed = true;
    fade(0, true);
    if (hooks.triggerWin) hooks.triggerWin();
  }

  function advance() {
    if (!active || state.campaign.transitioning) return false;
    if (!current) return false;
    state.campaign.transitioning = true;
    if (shared.player) {
      shared.player.charging = false;
      shared.player.charge = 0;
    }
    fade(1, true);
    transitionTimer = setTimeout(() => {
      transitionTimer = null;
      if (!active) return;
      const next = state.campaign.phase + 1;
      if (next < PHASE_DEFS.length) {
        loadLevel(next);
        fade(0, true);
      } else {
        finishFinal();
      }
    }, 180);
    return true;
  }

  function stop() {
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }
    fade(0, false);
    if (!active && !current) return;
    active = false;
    state.campaign.active = false;
    state.campaign.transitioning = false;
    state.campaign.completed = false;
    state.campaign.phase = 0;
    state.campaign.unlocked = {};
    state.campaign.flags = {};
    clearTransient();
    disposeCurrent();
    setActiveLevel(valeLevel);
    applyAtmosphere(valeLevel);
    if (valeRoot) valeRoot.visible = true;
    if (shared.player) shared.player.reset();
  }

  function update() {
    if (!active || state.campaign.transitioning || state.mode !== 'playing' || !current) return;
    const ex = current.exit;
    if (!ex) return;
    const p = shared.player;
    if (!p) return;
    const dx = p.pos.x - ex.x, dz = p.pos.z - ex.z;
    const r = ex.radius || 1.4;
    if (dx * dx + dz * dz <= r * r && Math.abs(p.pos.y - (ex.y || 0)) <= 2.5) advance();
  }

  function getState() {
    return {
      active,
      phase: state.campaign.phase,
      transitioning: state.campaign.transitioning,
      completed: state.campaign.completed,
      id: current ? current.id : null,
      name: current ? current.name : null,
      levelId: shared.level ? shared.level.id : null,
      valeVisible: !!(valeRoot && valeRoot.visible),
      enemies: enemies.length,
      arrows: arrows.length,
      particles: particles.length,
      pickups: arrowPickups.length,
      mode: state.mode,
      phases: PHASE_DEFS.map((p) => p.name),
    };
  }

  return {
    start,
    advance,
    stop,
    update,
    getState,
    loadLevel,
    get current() { return current; },
  };
}
