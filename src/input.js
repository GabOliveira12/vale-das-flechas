// Teclado, mouse, pointer lock e gamepad (com bloqueio de drift de analógico).
import { clamp } from './config.js';
import { state, keys, gamepad, shared, cameraState, inputState, hooks } from './state.js';
import { toggleMap } from './map.js';
import { releaseArrow } from './arrows.js';
import { hudState, showToast, showTutorialTip, updateSoundLabels } from './hud.js';
import { toggleVisionDebug } from './enemy.js';

export function requestLock() {
  try {
    const p = shared.canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => setPointerLockFailed());
  } catch {
    setPointerLockFailed();
  }
}

export function setPointerLockFailed() {
  inputState.pointerLockFailed = true;
  showToast('Captura de mouse indisponível — use Q/E para olhar e WASD para mover.');
}

// ---- Entrada -------------------------------------------------------------
export function onKeyDown(e) {
  inputState.lastInput = 'keyboard';
  shared.audio.init();
  if (e.code === 'F3') {
    e.preventDefault();
    if (!e.repeat) toggleVisionDebug();
    return;
  }
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'Tab') {
    e.preventDefault();
    if (shared.overlayEl.classList.contains('hidden') && (state.mode === 'playing' || state.mode === 'map')) toggleMap();
    return;
  }
  const wasDown = keys.has(e.code);
  keys.add(e.code);
  if (!shared.overlayEl.classList.contains('hidden') && !e.repeat) {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); hooks.moveOverlayFocus(-1); return; }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); hooks.moveOverlayFocus(1); return; }
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); hooks.activateOverlayFocus(); return; }
    if (e.code === 'Escape') {
      const back = shared.overlayEl.querySelector('[data-action="back"]');
      const resume = shared.overlayEl.querySelector('[data-action="resume"]');
      if (back) { e.preventDefault(); back.click(); return; }
      if (resume) { e.preventDefault(); resume.click(); return; }
    }
  }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && state.mode === 'playing' && !wasDown) {
    shared.player.dash();
  }
  if (e.code === 'KeyE' && state.mode === 'playing' && !e.repeat) {
    if (!tryGrabGlider()) tryUseLadder();
  }
  if (e.code === 'KeyM') {
    shared.audio.init();
    shared.audio.toggle();
    updateSoundLabels();
  }
  if (e.code === 'KeyR' && state.mode !== 'menu') {
    hooks.startGame();
  }
}

export function onKeyUp(e) {
  keys.delete(e.code);
}

export function onMouseMove(e) {
  if (document.pointerLockElement === shared.canvas && state.mode === 'playing') {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) inputState.lastInput = 'keyboard';
    cameraState.camYaw -= e.movementX * 0.0022;
    cameraState.camPitch += e.movementY * 0.0020;
    cameraState.camPitch = clamp(cameraState.camPitch, -1.55, 1.55);
  }
}

export function canGrabGlider() {
  if (!shared.player || !shared.verticalWorld.glider.available || shared.player.gliding || shared.player.dead || shared.player.fainted) return false;
  const g = shared.verticalWorld.glider;
  if (Math.abs(shared.player.pos.y - g.topY) > 0.85) return false;
  const dx = shared.player.pos.x - g.dock.x, dz = shared.player.pos.z - g.dock.z;
  return dx * dx + dz * dz < (g.radius + 1.45) * (g.radius + 1.45);
}

export function tryGrabGlider() {
  if (canGrabGlider()) { shared.player.startGlide(); return true; }
  return false;
}

export function ladderAction() {
  if (!shared.player || shared.player.dead || shared.player.fainted || shared.player.gliding) return null;
  for (const l of shared.verticalWorld.ladders) {
    const dBase = Math.hypot(shared.player.pos.x - l.ax, shared.player.pos.z - l.az);
    if (Math.abs(shared.player.pos.y - l.ay) < 1.0 && dBase < 1.1) return { l, up: true };
    const dTop = Math.hypot(shared.player.pos.x - l.bx, shared.player.pos.z - l.bz);
    if (Math.abs(shared.player.pos.y - l.by) < 1.0 && dTop < 1.1) return { l, up: false };
  }
  return null;
}

export function tryUseLadder() {
  const act = ladderAction();
  if (!act) return false;
  const l = act.l;
  if (act.up) shared.player.pos.set(l.bx, l.by, l.bz);
  else shared.player.pos.set(l.ax, l.ay, l.az);
  shared.player.grounded = true;
  shared.player.velY = 0;
  shared.player.charging = false;
  shared.player.charge = 0;
  shared.player.holdTime = 0;
  shared.player.landTimer = 0;
  shared.audio.jump();
  return true;
}

export function beginCharge() {
  if (state.mode !== 'playing' || state.endTimer > 0 || shared.player.dead || shared.player.fainted || shared.player.gliding) return;
  if (shared.player.charging) return;
  if (shared.player.arrows <= 0) {
    hudState.ammoFlashAt = performance.now();
    shared.audio.empty();
    return;
  }
  shared.player.charging = true;
  shared.player.charge = 0;
  shared.audio.draw();
  if (!state.firstDrawTipShown) {
    state.firstDrawTipShown = true;
    showTutorialTip();
  }
}

export function endCharge() {
  if (shared.player.charging) releaseArrow();
  shared.player.charging = false;
  shared.player.charge = 0;
}

export function onMouseDown(e) {
  inputState.lastInput = 'keyboard';
  if (state.mode !== 'playing' || state.endTimer > 0 || shared.player.dead || shared.player.fainted || shared.player.gliding) return;
  if (e.button === 0) hooks.tryShove();
  if (e.button === 2) beginCharge();
}

export function onMouseUp(e) {
  if (e.button === 2) endCharge();
}

export function onContextMenu(e) {
  e.preventDefault();
}

export function onPointerLockChange() {
  inputState.locked = document.pointerLockElement === shared.canvas;
  if (!inputState.locked && state.mode === 'playing' && state.endTimer <= 0) {
    hooks.pauseGame();
  }
}

// ---- Controle (Gamepad API) ---------------------------------------------
export function pollGamepad() {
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
  if (anyPadEdge) inputState.lastInput = 'gamepad';
  if (inputState.lastInput !== 'gamepad') {
    gamepad.moveX = 0; gamepad.moveY = 0; gamepad.lookX = 0; gamepad.lookY = 0;
    gamepad.jumpHeld = false; gamepad.crouchHeld = false;
    gamepad.prev = cur;
    return;
  }

  if (state.mode === 'playing') {
    if (!cur.a) gamepad.swallowA = false;
    gamepad.jumpHeld = cur.a && !gamepad.swallowA;
    if (edge('lt')) hooks.tryShove();
    if (edge('rt')) beginCharge();
    if (!cur.rt && prev.rt) endCharge();
    if (edge('rb')) shared.player.dash();
    if (edge('start')) hooks.pauseGame();
    gamepad.crouchHeld = dn(10);
    if (edge('back')) toggleMap();
  } else if (state.mode === 'map') {
    gamepad.jumpHeld = false;
    gamepad.crouchHeld = false;
    if (edge('back')) toggleMap();
  } else if (state.mode === 'menu' || state.mode === 'paused' || state.mode === 'won' || state.mode === 'lost') {
    gamepad.jumpHeld = false;
    if (edge('up')) hooks.moveOverlayFocus(-1);
    if (edge('down')) hooks.moveOverlayFocus(1);
    if (edge('a') || edge('start')) {
      gamepad.swallowA = cur.a;
      hooks.activateOverlayFocus();
    }
  } else {
    gamepad.jumpHeld = false;
    gamepad.crouchHeld = false;
  }

  gamepad.prev = cur;
}

// Liga os listeners de entrada uma vez (chamado pelo init do game.js).
export function initInput() {
  shared.canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('pointerdown', () => { inputState.lastInput = 'keyboard'; }, true);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  shared.canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);
}
