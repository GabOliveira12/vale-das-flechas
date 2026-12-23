// Arqueiro inimigo: IA, visão/LOS, mira, tiro, vida e morte (lontras).
import * as THREE from 'three';
import {
  DETECT_RANGE, VISION_HALF_ANGLE, VISION_CROUCH_FACTOR,
  VISION_NEAR, LEASH_RANGE, clamp, damp, dampAngle,
} from './config.js';
import { state, enemies, shared, hooks } from './state.js';
import { createArcher, animateArcher, setNockedVisible, flashCharacter } from './character.js';
import { spawnArrow, solveBallistic, spatialVolume, dropArrowPickup } from './arrows.js';
import { spawnBurst, spawnLeafBurst } from './particles.js';
import { updateHUD } from './hud.js';
import { firstSolidHitInfo, pushOutOfSolids, supportHeightAt } from './collision.js';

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

export function enemyVisionRange(e) {
  return DETECT_RANGE * (shared.player && shared.player.crouching ? VISION_CROUCH_FACTOR : 1);
}

export function enemyVisionStatus(e) {
  const p = shared.player;
  if (!p || p.dead) return { ok: false, reason: 'no-player' };
  const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
  const dist = Math.hypot(dx, dz);
  const range = enemyVisionRange(e);
  if (dist > range) return { ok: false, reason: 'range', dist, range };
  let dot = 1, cos = Math.cos(VISION_HALF_ANGLE);
  if (dist > VISION_NEAR) {
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    dot = (dx * fx + dz * fz) / (dist || 1);
    if (dot < cos) return { ok: false, reason: 'cone', dist, range, dot, cos };
  }
  const eyeY = e.pos.y + 1.6;
  const targetY = p.pos.y + (p.crouching ? 0.95 : 1.25);
  const eye = new THREE.Vector3(e.pos.x, eyeY, e.pos.z);
  const target = new THREE.Vector3(p.pos.x, targetY, p.pos.z);
  // A visão usa só colisores de cobertura (troncos, paredes, rochas). Deixar
  // decks, pisos e degraus caminháveis bloquearem a visão causava falsos
  // bloqueios mesmo com o caminho visualmente aberto; eles continuam
  // bloqueando flechas em firstSolidHit (que inclui superfícies).
  const hit = firstSolidHitInfo(eye, target, false);
  if (hit) return { ok: false, reason: 'solid', dist, range, blocker: hit.blocker, hitPoint: hit.point, t: hit.t };
  // O relevo também pode esconder o jogador.
  for (let t = 0.12; t < 0.95; t += 0.1) {
    const tx = e.pos.x + dx * t, tz = e.pos.z + dz * t;
    const th = shared.level.terrainAt(tx, tz);
    if (th + 0.18 > eyeY + (targetY - eyeY) * t) {
      return { ok: false, reason: 'terrain', dist, range, t, x: tx, z: tz, terrainY: th };
    }
  }
  return { ok: true, reason: 'visible', dist, range, dot, cos };
}

function enemyCanSeePlayer(e) {
  return enemyVisionStatus(e).ok;
}

// Linha de visão pura (sem cone/alcance): usada depois do alerta para o
// inimigo NÃO rastrear nem atirar através de paredes. A detecção inicial já
// exigia LOS, mas o estado alertado mirava na posição exata do jogador e
// disparava só por distância — era isso que vazava pela parede.
export function enemyHasLineOfSight(e) {
  const p = shared.player;
  const eyeY = e.pos.y + 1.6;
  const targetY = p.pos.y + (p.crouching ? 0.95 : 1.25);
  const eye = new THREE.Vector3(e.pos.x, eyeY, e.pos.z);
  const target = new THREE.Vector3(p.pos.x, targetY, p.pos.z);
  if (firstSolidHitInfo(eye, target, false)) return false;
  const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
  for (let t = 0.12; t < 0.95; t += 0.1) {
    const th = shared.level.terrainAt(e.pos.x + dx * t, e.pos.z + dz * t);
    if (th + 0.18 > eyeY + (targetY - eyeY) * t) return false;
  }
  return true;
}

// ---- Debug de visão (F3) --------------------------------------------------
let visionDebug = false;
let visionDebugEl = null;

function debugNum(v) {
  return typeof v === 'number' ? v.toFixed(2) : '—';
}

export function toggleVisionDebug() {
  visionDebug = !visionDebug;
  if (!visionDebugEl) {
    visionDebugEl = document.createElement('div');
    visionDebugEl.id = 'vision-debug';
    visionDebugEl.style.cssText = 'position:fixed;left:8px;top:145px;z-index:10001;max-width:calc(100vw - 16px);max-height:calc(100vh - 165px);overflow:auto;padding:7px 9px;background:rgba(4,4,10,.86);border:1px solid #c7d3fa;color:#e8e2ff;font:11px/1.35 monospace;white-space:pre;pointer-events:none;';
    document.body.appendChild(visionDebugEl);
  }
  visionDebugEl.style.display = visionDebug ? 'block' : 'none';
  updateVisionDebug();
}

export function updateVisionDebug() {
  if (!visionDebug || !visionDebugEl) return;
  const lines = ['VISÃO — F3 (dist/alcance)'];
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) { lines.push(`#${i} morto`); continue; }
    const st = enemyVisionStatus(e);
    if (st.reason === 'no-player') { lines.push(`#${i} sem jogador`); continue; }
    const label = {
      visible: 'VISÍVEL', range: 'fora do alcance', cone: 'fora do cone',
      solid: 'bloqueado por sólido', terrain: 'bloqueado pelo relevo',
    }[st.reason] || st.reason;
    let line = `#${i} ${label} dist=${debugNum(st.dist)}/${debugNum(st.range)}`;
    if (st.reason === 'cone') line += ` dot=${debugNum(st.dot)} cos=${debugNum(st.cos)}`;
    if (st.reason === 'terrain') line += ` relevo t=${debugNum(st.t)} x=${debugNum(st.x)} z=${debugNum(st.z)} h=${debugNum(st.terrainY)}`;
    if (st.reason === 'solid') {
      const b = st.blocker;
      if (b.kind === 'collider' && b.shape === 'box') {
        line += ` colisor#${b.index} caixa x=[${debugNum(b.minX)},${debugNum(b.maxX)}] z=[${debugNum(b.minZ)},${debugNum(b.maxZ)}] y0=${debugNum(b.y0)} y1=${debugNum(b.y1)}`;
      } else if (b.kind === 'collider') {
        line += ` colisor#${b.index} x=${debugNum(b.x)} z=${debugNum(b.z)} r=${debugNum(b.r)} y0=${debugNum(b.y0)} y1=${debugNum(b.y1)}`;
      } else {
        line += ` superfície#${b.index}(${b.surfaceKind}) x=${debugNum(b.x)} z=${debugNum(b.z)} y=${debugNum(b.y)}`;
      }
    }
    lines.push(line);
  }
  visionDebugEl.textContent = lines.join('\n');
}

function updateVisionCone(e, active) {
  // No mundo, o cone aparece só no modo furtivo (agachado); o mapa mostra sempre.
  if (!active || e.alerted || shared.killCam || !shared.player.crouching || e.anchored) {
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
    arr[j + 1] = e.anchored ? e.pos.y + 0.18 : shared.level.terrainAt(px, pz) + 0.18;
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

export class Archer {
  constructor(spawn, index) {
    this.index = index;
    const homeY = spawn.y !== undefined ? spawn.y : shared.level.terrainAt(spawn.x, spawn.z);
    this.home = new THREE.Vector3(spawn.x, homeY, spawn.z);
    this.anchored = !!spawn.anchored;
    this.level = spawn.level || 0;
    this.homeYaw = spawn.yaw !== undefined ? spawn.yaw : null;
    this.aggression = 1 + Math.min(2, this.level) * 0.13;
    this.spawnKind = spawn.type || 'ground';
    this.patrolRadius = spawn.patrolRadius !== undefined ? spawn.patrolRadius : 2.6;
    this.rig = createArcher({ enemy: true });
    shared.scene.add(this.rig.root);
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
    this.lastSeen = new THREE.Vector3();
    this.lostTimer = 0;
    this.seesPlayer = false;
    this.knock = new THREE.Vector2();
    this.bar = createHealthBar();
    shared.scene.add(this.bar.group);
    this.aimLine = createAimLine();
    shared.scene.add(this.aimLine);
    this.visionCone = createVisionCone();
    shared.scene.add(this.visionCone);
    this.alertMark = createAlertMark();
    shared.scene.add(this.alertMark);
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
    this.lostTimer = 0;
    this.seesPlayer = false;
    this.lastSeen.copy(this.home);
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
    this.lastSeen.copy(shared.player.pos);
    this.lostTimer = 0;
    this.cooldown = 0.9 + Math.random() * 0.8;
    this.alertMark.visible = true;
    this.alertMarkTimer = 0.9;
    this.bar.group.visible = true;
    this.updateBar();
    shared.audio.alert(spatialVolume(Math.hypot(shared.player.pos.x - this.pos.x, shared.player.pos.z - this.pos.z)));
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
    this.lastSeen.copy(shared.player.pos);
    this.lostTimer = 0;
    this.drawing = false;
    this.draw = 0;
    this.hitTimer = 0.42;
    this.hitHead = headshot;
    this.recoilTimer = 0;
    this.bar.group.visible = true;
    this.updateBar();
    const vol = spatialVolume(Math.hypot(shared.player.pos.x - this.pos.x, shared.player.pos.z - this.pos.z));
    if (headshot) shared.audio.headshot(vol); else shared.audio.hit(vol);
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
    shared.audio.kill();
    spawnLeafBurst(new THREE.Vector3(point.x, this.pos.y + 1.3, point.z));
    // Todo inimigo derrotado solta exatamente uma flecha coletável.
    dropArrowPickup(this.pos.x + Math.cos(this.yaw + 1.2) * 0.45, this.pos.y,
      this.pos.z + Math.sin(this.yaw + 1.2) * 0.45, 1, 'enemy');
    updateHUD();
    if (state.kills >= enemies.length) hooks.triggerWin();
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

    const dx = shared.player.pos.x - this.pos.x;
    const dz = shared.player.pos.z - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const toPlayerYaw = Math.atan2(dx, dz);

    // Detecção por visão: cone frontal + alcance + linha de visão (cobertura).
    if (active && !this.alerted && !shared.player.dead && state.endTimer <= 0 && enemyCanSeePlayer(this)) {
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
        const rr = Math.random() * this.patrolRadius;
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
        this.yaw = (this.homeYaw ?? this.yaw) + Math.sin(time * 0.45 + this.index * 1.3) * 0.55;
      }
    } else {
      // Sem linha de visão (parede no meio): não rastreia a posição exata,
      // não arma o arco e não atira. Vai até a última posição vista e,
      // se não reencontrar, desiste e volta à patrulha.
      this.seesPlayer = active && !shared.player.dead && enemyHasLineOfSight(this);
      if (this.seesPlayer) {
        this.lastSeen.copy(shared.player.pos);
        this.lostTimer = 0;
      } else {
        this.lostTimer += dt;
        if (this.drawing) { this.drawing = false; this.draw = 0; this.cooldown = Math.max(this.cooldown, 0.5); }
        if (this.lostTimer > 6) {
          this.alerted = false;
          this.lostTimer = 0;
          this.idleTimer = 0;
        }
      }
      const tx = this.seesPlayer ? shared.player.pos.x : this.lastSeen.x;
      const tz = this.seesPlayer ? shared.player.pos.z : this.lastSeen.z;
      this.yaw = dampAngle(this.yaw, Math.atan2(tx - this.pos.x, tz - this.pos.z), 12, dt);
      const distHome = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
      if (!this.seesPlayer && this.alerted) {
        const ldx = this.lastSeen.x - this.pos.x;
        const ldz = this.lastSeen.z - this.pos.z;
        const ld = Math.hypot(ldx, ldz);
        if (ld > 1.4 && !this.anchored) {
          moveX = ldx / ld;
          moveZ = ldz / ld;
          speed = 2.4;
        }
        this.cooldown = Math.max(0, this.cooldown - dt);
      } else if (this.stagger > 0) {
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
          if (this.cooldown <= 0 && horiz < 19 && !shared.player.dead && this.seesPlayer) {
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
      shared.level.bounds.clampXZ(this.pos);
      // Altura pelo apoio real (rua, interior, escada, telhado), com teto de
      // subida por passo: antes era terrainAt, que derrubava quem estava em
      // telhado/varanda/piso superior de volta para o chão da rua.
      const prevY = this.pos.y;
      const support = supportHeightAt(this.pos.x, this.pos.z, prevY + 0.55);
      this.pos.y = support > prevY ? Math.min(support, prevY + 0.55) : support;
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
      this.bar.group.quaternion.copy(shared.camera.quaternion);
      const s = clamp(horiz / 16, 0.7, 1.15);
      this.bar.group.scale.setScalar(s);
    }

    // Linha de mira.
    if (this.drawing && this.aimLine) {
      const start = new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z).addScaledVector(
        new THREE.Vector3(dx, 0, dz).normalize(),
        0.7,
      );
      const end = new THREE.Vector3(shared.player.pos.x, shared.player.pos.y + 1.25, shared.player.pos.z);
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
    // Última trava: nunca dispara sem linha de visão livre.
    if (!enemyHasLineOfSight(this)) {
      this.drawing = false;
      this.draw = 0;
      this.cooldown = Math.max(this.cooldown, 0.5);
      return;
    }
    const dx = shared.player.pos.x - this.pos.x;
    const dz = shared.player.pos.z - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const dirHoriz = new THREE.Vector3(dx / (horiz || 1), 0, dz / (horiz || 1));
    const origin = new THREE.Vector3(this.pos.x, this.pos.y + 1.6, this.pos.z).addScaledVector(dirHoriz, 0.6);
    const lead = (horiz / 25) * 0.5;
    const target = new THREE.Vector3(shared.player.pos.x, shared.player.pos.y + 1.25, shared.player.pos.z).addScaledVector(shared.player.vel, lead);
    const dir = solveBallistic(origin, target, 25, 2.2);
    // Dispersão para dar chance de esquiva.
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.05);
    dir.y += (Math.random() - 0.5) * 0.02;
    dir.normalize();
    spawnArrow('enemy', origin, dir, 25, 2.2, 1, this);
    shared.audio.enemyShoot(spatialVolume(horiz));
    this.drawing = false;
    this.draw = 0;
    this.recoilTimer = 0.7;
    this.cooldown = (1.3 + Math.random() * 1.1) / this.aggression;
  }
}

export function resolveEnemy(e, prevX, prevZ) {
  // Reverte se entrou na água.
  if (shared.level.waterAt(e.pos.x, e.pos.z) > 0.1) {
    e.pos.x = prevX;
    e.pos.z = prevZ;
  }
  pushOutOfSolids(e.pos, 0.45, e.pos.y);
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
  const pdx = e.pos.x - shared.player.pos.x;
  const pdz = e.pos.z - shared.player.pos.z;
  const pmin = 0.95;
  const pd2 = pdx * pdx + pdz * pdz;
  if (Math.abs(e.pos.y - shared.player.pos.y) <= 1.9 && pd2 < pmin * pmin) {
    const d = Math.sqrt(pd2) || 0.001;
    const push = (pmin - d) / d;
    e.pos.x += pdx * push;
    e.pos.z += pdz * push;
  }
}
