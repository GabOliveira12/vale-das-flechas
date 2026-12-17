// Câmera em terceira pessoa, replay da killcam, tremor e luz do sol.
import * as THREE from 'three';
import { SUN_DIR, clamp, lerp, damp, BASE_FOV, MAX_ZOOM, CAM_SHOULDER, MAX_CHARGE, FORWARD } from './config.js';
import { state, enemies, shared, cameraState, hooks } from './state.js';
import { spawnBurst } from './particles.js';
import { updateTrail, removeArrow } from './arrows.js';
import { firstSolidHitInfo } from './collision.js';

// ---- Câmera --------------------------------------------------------------
// Pivô da câmera (peito + ombro). Em ambientes fechados o ombro encolhe se
// cair na parede, para não puxar o olhar para dentro da alvenaria.
export function getCameraTarget(out = new THREE.Vector3()) {
  const gl = shared.player.gliding;
  out.set(shared.player.pos.x, shared.player.pos.y + (gl ? 2.05 : 1.55), shared.player.pos.z);
  const right = new THREE.Vector3(-Math.cos(cameraState.camYaw), 0, Math.sin(cameraState.camYaw));
  let shoulder = CAM_SHOULDER;
  if (shared.level.cameraCollision) {
    const base = out.clone();
    const shifted = base.clone().addScaledVector(right, CAM_SHOULDER);
    const hit = firstSolidHitInfo(base, shifted, false);
    if (hit) shoulder = Math.max(0, hit.t * CAM_SHOULDER - 0.3);
  }
  out.addScaledVector(right, shoulder);
  return out;
}

export function updateCamera(dt, realDt) {
  if (cameraState.debugCam) {
    cameraState.camYaw = cameraState.debugCam.yaw;
    cameraState.camPitch = cameraState.debugCam.pitch;
    cameraState.camDist = cameraState.debugCam.dist;
  }
  const gl = shared.player.gliding;
  const target = getCameraTarget(new THREE.Vector3());
  const cosP = Math.cos(cameraState.camPitch);
  const sinP = Math.sin(cameraState.camPitch);
  const dir = new THREE.Vector3(Math.sin(cameraState.camYaw) * cosP, -sinP, Math.cos(cameraState.camYaw) * cosP);
  const desired = target.clone().sub(dir.clone().multiplyScalar(gl ? 6.8 : cameraState.camDist));

  const ground = hooks.supportHeightAt(desired.x, desired.z, desired.y + 3.0) + 0.45;
  if (desired.y < ground) desired.y = ground;
  shared.level.bounds.clampXZ(desired, 8);

  if (cameraState.camShake > 0) {
    cameraState.camShake = Math.max(0, cameraState.camShake - dt * 2.4);
    desired.x += (Math.random() - 0.5) * cameraState.camShake * 0.5;
    desired.y += (Math.random() - 0.5) * cameraState.camShake * 0.5;
    desired.z += (Math.random() - 0.5) * cameraState.camShake * 0.5;
  }

  // Ambientes fechados (campanha): puxa a câmera para antes da parede.
  if (shared.level.cameraCollision) {
    const hit = firstSolidHitInfo(target, desired, false);
    if (hit) {
      const dx = desired.x - target.x, dy = desired.y - target.y, dz = desired.z - target.z;
      // Paredes têm 1,5 m de espessura no grid: em vez de colar a câmera no
      // jogador, deixa-a entrar um pouco na parede (faces de caixa são
      // frente-para-fora; por dentro ela não oclui a visão).
      const t = Math.max(0.4, hit.t - 0.04);
      desired.set(target.x + dx * t, target.y + dy * t, target.z + dz * t);
    }
  }

  shared.camera.position.lerp(desired, 1 - Math.exp(-16 * dt));
  shared.camera.lookAt(target);

  const zoomRatio = shared.player.charging && !shared.player.dead && !shared.player.fainted && !gl ? clamp(shared.player.charge / MAX_CHARGE, 0, 1) : 0;
  const targetFov = gl ? 66 : lerp(BASE_FOV, BASE_FOV * MAX_ZOOM, zoomRatio);
  cameraState.currentFov = damp(cameraState.currentFov, targetFov, 12, realDt);
  shared.camera.fov = cameraState.currentFov;
  shared.camera.updateProjectionMatrix();
}

export function updateKillCamCamera(realDt, snap = false) {
  const a = shared.killCam.arrow;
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
  const ground = shared.level.surfaceAt(desired.x, desired.z) + 0.3;
  if (desired.y < ground) desired.y = ground;
  if (snap) shared.camera.position.copy(desired);
  else shared.camera.position.lerp(desired, 1 - Math.exp(-8 * realDt));
  shared.camera.lookAt(p.x + v.x * 1.5, p.y + 0.12, p.z + v.z * 1.5);
  cameraState.currentFov = snap ? 42 : damp(cameraState.currentFov, 42, 4, realDt);
  shared.camera.fov = cameraState.currentFov;
  shared.camera.updateProjectionMatrix();
}

// A câmera de headshot só é iniciada AQUI, depois que a colisão da flecha
// com a cabeça foi confirmada pelo próprio updateArrows. Antes havia uma
// previsão que disparava a câmera em tiros que acabavam passando de lado.
export function startHeadshotReplay(a, e, dmg, impact) {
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
  shared.killCam = {
    arrow: a, enemy: e, damage: dmg, impact: impact.clone(), pts,
    t: 0, duration, hold: 0.2, holdT: 0, started: false, camStarted: false,
  };
  state.mode = 'killcam';
  for (const en of enemies) en.visionCone.visible = false;
  a.trail.history = [];
  a.trail.line.visible = true;
}

export function updateKillCamReplay(realDt) {
  const kc = shared.killCam;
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

export function finishHeadshotReplay(kc) {
  if (shared.killCam !== kc) return;
  shared.killCam = null;
  state.mode = 'playing';
  const a = kc.arrow, e = kc.enemy;
  state.hits++;
  hooks.hitmarker();
  addShake(0.24);
  spawnBurst(kc.impact, [0xffe07a, 0xfff3c0, 0xff7a4a], 12, { speed: 3.2, gravity: -5 });
  e.takeDamage(kc.damage, kc.impact, true);
  removeArrow(a);
}

export function updateSunlight(targetPos) {
  shared.world.sun.position.copy(targetPos).addScaledVector(SUN_DIR, 70);
  shared.world.sun.target.position.copy(targetPos);
  shared.world.sun.target.updateMatrixWorld();
}

export function addShake(v) {
  cameraState.camShake = Math.max(cameraState.camShake, v);
}
