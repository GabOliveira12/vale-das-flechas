// Flechas voando, trail, coleta de flechas e o disparo do jogador.
import * as THREE from 'three';
import {
  clamp, lerp,
  FORWARD, MAX_CHARGE, CHARGE_MIN_SPEED, CHARGE_MAX_SPEED, ARROW_GRAVITY,
} from './config.js';
import { state, enemies, arrows, arrowPickups, shared, hooks } from './state.js';
import { spawnBurst } from './particles.js';
import { firstSolidHit, firstSolidHitInfo } from './collision.js';
import { hudState } from './hud.js';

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

export function createArrowMesh(owner) {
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

export function dropArrowPickup(x, floorY, z, amount = 1, source = 'enemy') {
  const y = hooks.supportHeightAt(x, z, floorY + 0.45);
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
  shared.scene.add(g);
  arrowPickups.push({
    group: g, x, z, baseY: y + 0.05, amount, source,
    phase: Math.random() * Math.PI * 2, age: 0,
  });
}

function removeArrowPickup(i) {
  const p = arrowPickups[i];
  shared.scene.remove(p.group);
  arrowPickups.splice(i, 1);
}

export function clearArrowPickups() {
  for (let i = arrowPickups.length - 1; i >= 0; i--) removeArrowPickup(i);
}

export function updateArrowPickups(dt, time) {
  for (let i = arrowPickups.length - 1; i >= 0; i--) {
    const p = arrowPickups[i];
    p.age += dt;
    p.group.rotation.y += dt * 0.7;
    p.group.position.y = p.baseY + Math.sin(time * 2.1 + p.phase) * 0.055;
    const halo = p.group.userData.halo;
    if (halo) halo.scale.setScalar(0.92 + Math.sin(time * 3 + p.phase) * 0.1);
    const glint = p.group.userData.glint;
    if (glint) { glint.position.y = 0.22 + Math.sin(time * 2.6 + p.phase) * 0.035; glint.rotation.y += dt * 2; }
    if (!shared.player || shared.player.dead) continue;
    const dx = p.x - shared.player.pos.x, dz = p.z - shared.player.pos.z;
    const dy = p.baseY - shared.player.pos.y;
    if (dx * dx + dz * dz < 1.22 * 1.22 && Math.abs(dy) < 1.85) {
      shared.player.arrows += p.amount;
      removeArrowPickup(i);
      shared.audio.pickupArrow();
      spawnBurst(new THREE.Vector3(p.x, p.baseY + 0.2, p.z), [0xffe09a, 0xfff3c0, 0xd7a94e], 7, { speed: 1.8, gravity: -3.5, life: 0.45 });
      hudState.ammoFlashAt = performance.now();
    }
  }
}

export function spawnArrow(owner, origin, dir, speed, gravity, damage, source) {
  const mesh = createArrowMesh(owner);
  mesh.position.copy(origin);
  mesh.quaternion.setFromUnitVectors(FORWARD, dir);
  shared.scene.add(mesh);
  const trail = makeTrail(owner === 'player' ? 0xfff3c0 : 0xff8a3c);
  trail.history = [origin.clone()];
  shared.scene.add(trail.line);
  arrows.push({ owner, mesh, trail, vel: dir.clone().multiplyScalar(speed), gravity, damage, source, life: 5, stuck: false, stuckT: 0, path: [origin.clone()], age: 0, flybyPlayed: false });
}

export function updateTrail(a) {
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

export function removeArrow(a) {
  if (shared.killCam && shared.killCam.arrow === a) shared.killCam = null;
  shared.scene.remove(a.mesh);
  shared.scene.remove(a.trail.line);
  a.trail.line.geometry.dispose();
  a.trail.line.material.dispose();
}

export function solveBallistic(origin, target, speed, gravity) {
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

export function segmentHitsSphere(a, b, center, radius) {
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

// Hitbox do personagem: cápsulas verticais alinhadas ao modelo (já na escala
// corrigida do rig GLB, ~1,85 m). Antes eram duas esferas enormes
// (torso r=0,55 em y=1,2 e cabeça r=0,38 em y=1,9) flutuando acima do modelo
// de ~1,25 m: acertava no ar ao lado e a "cabeça" ficava acima da cabeça.
export const CHARACTER_CAPSULES = [
  { part: 'legs', y0: 0.12, y1: 0.82, r: 0.30 },
  { part: 'torso', y0: 0.78, y1: 1.34, r: 0.34 },
  { part: 'head', y0: 1.56, y1: 1.90, r: 0.22 },
];

// Distância mínima entre dois segmentos 3D (Ericson, Real-Time Collision
// Detection). Devolve também os parâmetros dos pontos mais próximos.
export function segmentSegmentDistance(p1, q1, p2, q2) {
  const d1 = { x: q1.x - p1.x, y: q1.y - p1.y, z: q1.z - p1.z };
  const d2 = { x: q2.x - p2.x, y: q2.y - p2.y, z: q2.z - p2.z };
  const r = { x: p1.x - p2.x, y: p1.y - p2.y, z: p1.z - p2.z };
  const a = d1.x * d1.x + d1.y * d1.y + d1.z * d1.z;
  const e = d2.x * d2.x + d2.y * d2.y + d2.z * d2.z;
  const f = d2.x * r.x + d2.y * r.y + d2.z * r.z;
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) { s = 0; t = 0; }
  else if (a <= 1e-12) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1.x * r.x + d1.y * r.y + d1.z * r.z;
    if (e <= 1e-12) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1.x * d2.x + d1.y * d2.y + d1.z * d2.z;
      const denom = a * e - b * b;
      s = denom > 1e-12 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const c1 = { x: p1.x + d1.x * s, y: p1.y + d1.y * s, z: p1.z + d1.z * s };
  const c2 = { x: p2.x + d2.x * t, y: p2.y + d2.y * t, z: p2.z + d2.z * t };
  const dx = c1.x - c2.x, dy = c1.y - c2.y, dz = c1.z - c2.z;
  return { dist: Math.hypot(dx, dy, dz), s, t, point: c1 };
}

// scaleY < 1 quando agachado (o visual achata junto).
export function arrowHitsCharacter(prev, next, pos, scaleY = 1) {
  let best = null;
  for (const cap of CHARACTER_CAPSULES) {
    const a = { x: pos.x, y: pos.y + cap.y0 * scaleY, z: pos.z };
    const b = { x: pos.x, y: pos.y + cap.y1 * scaleY, z: pos.z };
    const res = segmentSegmentDistance(prev, next, a, b);
    if (res.dist <= cap.r && (!best || res.s < best.s)) {
      best = { hit: true, head: cap.part === 'head', part: cap.part, s: res.s, point: res.point };
    }
  }
  return best || { hit: false, head: false, part: null };
}

// Distância do raio de mira até a cápsula (para a convergência da flecha
// usar exatamente a mesma hitbox do acerto).
export function rayCharacterCapsules(origin, dir, pos, maxDist = 70) {
  const end = {
    x: origin.x + dir.x * maxDist,
    y: origin.y + dir.y * maxDist,
    z: origin.z + dir.z * maxDist,
  };
  let best = -1;
  for (const cap of CHARACTER_CAPSULES) {
    const a = { x: pos.x, y: pos.y + cap.y0, z: pos.z };
    const b = { x: pos.x, y: pos.y + cap.y1, z: pos.z };
    const res = segmentSegmentDistance(origin, end, a, b);
    if (res.dist <= cap.r) {
      const along = res.s * maxDist - Math.sqrt(Math.max(0, cap.r * cap.r - res.dist * res.dist));
      if (along > 0 && (best < 0 || along < best)) best = along;
    }
  }
  return best;
}

export function computeAimDistance(origin, dir) {
  let best = 70;
  // Parede/objeto sólido no centro da mira: a convergência tem que ser
  // NELE. Sem isto, mirando numa parede a 5 m a flecha convergia a 70 m
  // e cravava fora do centro da mira (bug reportado na cidade).
  const solid = firstSolidHitInfo(origin, origin.clone().addScaledVector(dir, 70), true);
  if (solid && solid.t * 70 > 1.2) best = solid.t * 70;
  for (let t = 2; t <= 70; t += 0.5) {
    const p = new THREE.Vector3().copy(origin).addScaledVector(dir, t);
    if (p.y <= shared.level.surfaceAt(p.x, p.z) + 0.05) {
      best = t;
      break;
    }
  }
  for (const e of enemies) {
    if (!e.alive) continue;
    const t = rayCharacterCapsules(origin, dir, e.pos, best);
    if (t > 0 && t < best) best = t;
  }
  // Alvos interativos (o cadeado da Casa) também atraem a mira: sem isso a
  // flecha miraria além do alvo e passaria por baixo/ao lado em curta distância.
  for (const t of shared.level.targets || []) {
    if (t.active === false || !t.center) continue;
    const d = raySphere(origin, dir, t.center, t.radius || 0.36);
    if (d > 0 && d < best) best = d;
  }
  return best;
}

export function raySphere(origin, dir, center, radius) {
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

export function spatialVolume(dist) {
  return clamp(1 - dist / 55, 0, 1);
}

export function updateArrows(dt) {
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
        shared.audio.arrowFlyby(0.75);
        a.flybyPlayed = true;
      } else if (a.owner !== 'player') {
        const pd = Math.hypot(shared.player.pos.x - a.mesh.position.x, shared.player.pos.z - a.mesh.position.z);
        if (pd < 11) {
          shared.audio.arrowFlyby(spatialVolume(pd) * 0.85);
          a.flybyPlayed = true;
        }
      }
    }
    const prev = a.mesh.position.clone();
    a.vel.y -= a.gravity * dt;
    const next = prev.clone().addScaledVector(a.vel, dt);
    const solidHit = firstSolidHit(prev, next);
    const hitEnd = solidHit || next;
    let hit = false;
    let replayStarted = false;

    // Alvos interativos (ex.: o cadeado da Casa) só aceitam flecha do jogador.
    // O teste vem antes do bloqueio de parede para que o alvo saliente na
    // porta registre o acerto no mesmo segmento em que a flecha chegaria à
    // caixa do cadeado.
    if (a.owner === 'player' && shared.level.targets && shared.level.onArrowHit) {
      let targetHit = null;
      for (const t of shared.level.targets) {
        if (t.active === false || !t.center) continue;
        if (segmentHitsSphere(prev, hitEnd, t.center, t.radius || 0.32)) { targetHit = t; break; }
      }
      if (targetHit) {
        const accepted = shared.level.onArrowHit(targetHit, a);
        if (accepted !== false) {
          spawnBurst(targetHit.center.clone(), [0xfff1b8, 0xffc14a, 0xffffff], 8, { gravity: -5, speed: 2.6 });
          removeArrow(a);
          arrows.splice(i, 1);
          continue;
        }
      }
    }

    if (a.owner === 'player') {
      for (const e of enemies) {
        if (!e.alive) continue;
        const res = arrowHitsCharacter(prev, hitEnd, e.pos);
        if (res.hit) {
          const dmg = res.head ? 100 : 50; // dano dobrado na cabeça
          if (res.head && e.hp <= dmg) {
            // Colisão real na cabeça (e letal) confirmada: só agora a câmera lenta começa.
            hooks.startHeadshotReplay(a, e, dmg, hitEnd);
            arrows.splice(i, 1);
            replayStarted = true;
            break;
          }
          e.takeDamage(dmg, hitEnd, res.head);
          state.hits++;
          hooks.hitmarker();
          hit = true;
          break;
        }
      }
    } else if (!shared.player.dead && state.endTimer <= 0) {
      const res = arrowHitsCharacter(prev, hitEnd, shared.player.pos, shared.player.crouching ? 0.82 : 1);
      if (res.hit) {
        shared.player.takeHit(res.head ? 2 : 1);
        hit = true;
      }
    }

    if (replayStarted) continue;
    if (hit) {
      spawnBurst(hitEnd, a.owner === 'player' ? [0xffe07a, 0xfff3c0] : [0xff8a3c, 0xff4a2a], 6);
      removeArrow(a);
      arrows.splice(i, 1);
      continue;
    }

    if (solidHit) {
      spawnBurst(solidHit, [0xa89a72, 0x7b7462], 4, { gravity: -6, speed: 1.8 });
      if (shared.killCam && shared.killCam.arrow === a) shared.killCam = null;
      a.stuck = true;
      a.stuckT = 2.2;
      a.mesh.position.copy(solidHit);
      a.trail.line.visible = false;
      continue;
    }

    const sy = shared.level.surfaceAt(next.x, next.z);
    if (next.y <= sy + 0.05) {
      if (shared.level.waterAt(next.x, next.z) > 0.1) {
        spawnBurst(new THREE.Vector3(next.x, sy + 0.1, next.z), [0x9ad8d0, 0xd8f0ee], 5, { gravity: -6, speed: 2.4 });
      } else {
        spawnBurst(new THREE.Vector3(next.x, sy + 0.05, next.z), [0xa89a72, 0x7b7462], 4, { gravity: -6, speed: 1.8 });
      }
      if (shared.killCam && shared.killCam.arrow === a) shared.killCam = null;
      a.stuck = true;
      a.stuckT = 2.2;
      a.mesh.position.copy(next);
      a.mesh.position.y = sy + 0.04;
      a.trail.line.visible = false;
      continue;
    }

    if (shared.level.bounds.isOutside(next.x, next.z, 4)) {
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

export function releaseArrow() {
  if (state.mode !== 'playing' || shared.player.dead || shared.player.fainted || shared.player.gliding || state.endTimer > 0) return;
  if (!shared.player.charging) return;
  if (shared.player.arrows <= 0) { shared.player.charging = false; shared.player.charge = 0; return; }
  shared.player.arrows -= 1;
  const ratio = clamp(shared.player.charge / MAX_CHARGE, 0, 1);
  const speed = lerp(CHARGE_MIN_SPEED, CHARGE_MAX_SPEED, ratio);
  shared.player.charging = false;
  shared.player.charge = 0;
  shared.player.cooldown = 0.35;
  shared.player.recoilTimer = 0.7;
  state.shots++;
  shared.audio.shoot(0.7 + ratio * 0.4);

  const origin = shared.player.bowWorldPosition(new THREE.Vector3());
  const aimDir = new THREE.Vector3();
  shared.camera.getWorldDirection(aimDir);
  const dist = computeAimDistance(shared.camera.position, aimDir);
  const aimPoint = shared.camera.position.clone().addScaledVector(aimDir, dist);
  // Compensa a queda da flecha: mira acima do ponto pelo quanto ela cai
  // no caminho, para o impacto ser no centro da mira em qualquer carga
  // (carga mínima a 20 m caía ~2,8 m abaixo do centro).
  const flightTime = Math.min(origin.distanceTo(aimPoint), 45) / speed;
  aimPoint.y += 0.5 * ARROW_GRAVITY * flightTime * flightTime;
  const dir = aimPoint.sub(origin).normalize();
  spawnArrow('player', origin, dir, speed, ARROW_GRAVITY, 50, null);
}
