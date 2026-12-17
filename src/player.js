// Jogador: movimento, arco, dash, desmaio, posto de tiro, planador e dano.
import * as THREE from 'three';
import {
  PLAYER_START, MAX_HEALTH, PLAY_RADIUS, MAX_CHARGE, FAINT_TIME, FAINT_DOWN_TIME,
  CROUCH_SPEED_FACTOR, PLAYER_RADIUS, DASH_SPEED, DASH_DURATION, DASH_COOLDOWN,
  STEP_UP_HEIGHT, STEP_DOWN_HEIGHT, clamp, damp, dampAngle, angleDelta,
  playerGroundHeight, waterDepth, SHOVE_RANGE, SHOVE_COOLDOWN, SHOVE_STRENGTH,
} from './config.js';
import { state, enemies, keys, gamepad, shared, cameraState, hooks, inputState } from './state.js';
import { createArcher, animateArcher, setNockedVisible, flashCharacter } from './character.js';
import { spawnBurst } from './particles.js';
import { addShake } from './camera.js';
import { updateHearts, flashPortrait, vignetteFlash } from './hud.js';

// Halo quente que acompanha o jogador, no espírito de uma luz de Dark Souls.
function makePlayerGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 225, 175, 0.9)');
  grad.addColorStop(0.35, 'rgba(255, 190, 110, 0.34)');
  grad.addColorStop(1, 'rgba(255, 170, 80, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Player {
  constructor() {
    this.rig = createArcher({ enemy: false });
    shared.scene.add(this.rig.root);
    // Luz suave presa ao jogador para revelar um pouco os cantos escuros.
    this.glowLight = new THREE.PointLight(0xffc78a, 8.5, 15, 2);
    this.glowLight.position.set(0, 1.45, 0.25);
    this.rig.root.add(this.glowLight);
    this.glowSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makePlayerGlowTexture(), color: 0xffc78a, transparent: true,
      opacity: 0.17, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.glowSprite.position.set(0, 1.2, 0);
    this.glowSprite.scale.set(3.8, 3.8, 1);
    this.rig.root.add(this.glowSprite);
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
      this.pos.y = hooks.supportHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.05);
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

    const control = state.endTimer <= 0 && state.mode === 'playing' && !shared.killCam;

    if (control) {
    this.crouching = keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight') || gamepad.crouchHeld;
      const cf = new THREE.Vector3(Math.sin(cameraState.camYaw), 0, Math.cos(cameraState.camYaw));
      const cr = new THREE.Vector3(-Math.cos(cameraState.camYaw), 0, Math.sin(cameraState.camYaw));
      let ix = 0;
      let iz = 0;
      const arrowsMove = !inputState.pointerLockFailed;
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
      if (nowWater && !wasWater) shared.audio.splash();

      if ((keys.has('Space') || gamepad.jumpHeld) && this.grounded) {
        this.velY = 7.5;
        this.grounded = false;
        this.landTimer = 0;
        shared.audio.jump();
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
      const ground = hooks.supportHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.05);
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.grounded = true;
        this.velY = 0;
        this.landTimer = 0.7;
        shared.audio.landing('grass', 0.6);
      }
    } else {
      const ground = hooks.supportHeightAt(this.pos.x, this.pos.z, this.pos.y + STEP_UP_HEIGHT);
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
        const hs = hooks.activeHelixAt(this.pos.x, this.pos.z, this.pos.y + STEP_UP_HEIGHT, this.pos.y);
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
        const deck = hooks.deckRimAt(this.pos.x, this.pos.z, this.pos.y);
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
    else this.yaw = dampAngle(this.yaw, cameraState.camYaw, 14, dt);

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
        shared.audio.step('grass', clamp(this.speed / 6, 0.4, 1));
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
    const gd = shared.verticalWorld.glider;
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
    cameraState.camYaw = gd.launchYaw;
    cameraState.camPitch = clamp(cameraState.camPitch, 0.03, 0.28);
    gd.group.visible = true;
    shared.audio.jump();
  }

  endGlide(landed = false) {
    this.gliding = false;
    this.grounded = landed;
    this.velY = 0;
    this.glideT = 0;
    this.rig.visual.rotation.x = 0;
    this.rig.visual.rotation.z = 0;
    shared.verticalWorld.glider.group.visible = false;
    if (landed) {
      this.landTimer = 0.7;
      shared.audio.landing('grass', 0.45);
    }
  }

  updateGlide(dt, realDt, time) {
    this.glideT += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.flash > 0) flashCharacter(this.rig, this.flash);
    if (keys.has('KeyA')) cameraState.camYaw += 1.15 * dt;
    if (keys.has('KeyD')) cameraState.camYaw -= 1.15 * dt;
    this.yaw = dampAngle(this.yaw, cameraState.camYaw, 2.0, dt);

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
    this.rig.visual.rotation.z = clamp(angleDelta(this.yaw, cameraState.camYaw) * -0.55, -0.28, 0.28);

    const ground = hooks.supportHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.25);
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

    const gg = shared.verticalWorld.glider.group;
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
    shared.audio.hurt();
    addShake(amount > 1 ? 0.75 : 0.5);
    vignetteFlash(amount > 1 ? 0.85 : 0.6);
    updateHearts(this.health);
    flashPortrait();
    if (this.health <= 0) {
      if (this.gliding) this.endGlide(false);
      this.dead = true;
      this.deathT = 0;
      this.deathClip = Math.random() < 0.5 ? 'standing death forward 01' : 'standing death backward 01';
      hooks.triggerLoss();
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
      dx = Math.sin(cameraState.camYaw);
      dz = Math.cos(cameraState.camYaw);
    }
    const len = Math.hypot(dx, dz) || 1;
    this.dashVel.set((dx / len) * DASH_SPEED, (dz / len) * DASH_SPEED);
    shared.audio.dash();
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
    shared.audio.faint();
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

export function resolvePlayer(pos) {
  for (const c of shared.world.colliders) {
    if (!hooks.colliderActiveAtY(c, pos.y)) continue;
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

export function tryShove() {
  if (state.mode !== 'playing' || shared.player.dead || shared.player.fainted || shared.player.gliding || state.endTimer > 0) return;
  if (shared.player.shoveCooldown > 0) return;
  shared.player.shoveCooldown = SHOVE_COOLDOWN;
  shared.player.shoveTimer = 0.22;
  shared.player.shoveAnimTimer = 0.55;
  shared.audio.shove();

  const fx = Math.sin(cameraState.camYaw);
  const fz = Math.cos(cameraState.camYaw);
  let hitAny = false;
  for (const e of enemies) {
    if (!e.alive) continue;
    const dx = e.pos.x - shared.player.pos.x;
    const dz = e.pos.z - shared.player.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SHOVE_RANGE || Math.abs(e.pos.y - shared.player.pos.y) > 2.0) continue;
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
