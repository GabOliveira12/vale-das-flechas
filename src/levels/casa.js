// Fase 2 — Casa. A grade ASCII define a planta; a porta K vira um alvo de
// flecha, as grades G bloqueiam pés mas deixam flechas/visão passarem.
import * as THREE from 'three';
import { createLevelRuntime, createRectBounds } from './level-runtime.js';
import { parseGrid } from './grid.js';
import { CAMPAIGN_MAPS } from './maps.js';
import { Archer } from '../enemy.js';
import { state, enemies, shared } from '../state.js';
import { mulberry32 } from '../config.js';

const map = parseGrid(CAMPAIGN_MAPS.casa.rows, CAMPAIGN_MAPS.casa);
const W = map.width * map.cellSize;
const D = map.height * map.cellSize;

function makeStoneTexture(base, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  g.fillStyle = base;
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 240; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(220,225,240,0.09)';
    g.fillRect(Math.floor(rng() * 64), Math.floor(rng() * 64), 1 + Math.floor(rng() * 5), 1 + Math.floor(rng() * 3));
  }
  // Juntas de tábuas/pedra, em escada para lembrar piso antigo.
  for (let y = 0; y < 64; y += 16) {
    g.fillStyle = 'rgba(9,11,20,0.28)';
    g.fillRect(0, y, 64, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,238,1)');
  grad.addColorStop(0.25, 'rgba(255,231,157,0.92)');
  grad.addColorStop(0.65, 'rgba(255,183,93,0.3)');
  grad.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBowl(color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
  const outside = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.28, 0.17, 14, 1, true), mat);
  outside.position.y = 0.085;
  g.add(outside);
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.26, 0.035, 14), mat);
  bottom.position.y = 0.018;
  g.add(bottom);
  return g;
}

function makeBed(color) {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x3b3035, roughness: 1 });
  const cushionMat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.58, 0.1, 16), baseMat);
  base.position.y = 0.05;
  g.add(base);
  const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.12, 16), cushionMat);
  cushion.position.y = 0.14;
  g.add(cushion);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.045, 6, 20), cushionMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.13;
  g.add(rim);
  return g;
}

function makeBone() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xd8d0b8, roughness: 0.9, flatShading: true });
  const bone = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.42, 3, 6), mat);
  bone.rotation.z = Math.PI / 2;
  bone.position.y = 0.07;
  g.add(bone);
  for (const x of [-0.26, 0.26]) {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), mat);
    knob.position.set(x, 0.07, 0);
    g.add(knob);
  }
  return g;
}

function makeCrate() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x594233, roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.55, 0.8), mat);
  body.position.y = 0.275;
  g.add(body);
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x31251f, roughness: 1 });
  for (const y of [0.1, 0.45]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.83, 0.035, 0.83), bandMat);
    band.position.y = y;
    g.add(band);
  }
  return g;
}

function makeTable() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5d4538, roughness: 1 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.8), wood);
  top.position.y = 0.72;
  g.add(top);
  for (const x of [-0.63, 0.63]) for (const z of [-0.29, 0.29]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.67, 0.1), wood);
    leg.position.set(x, 0.335, z);
    g.add(leg);
  }
  return g;
}

export function createCasaLevel() {
  const group = new THREE.Group();
  group.name = 'fase-casa';
  const floorY = map.floorY;
  const ceilingY = map.ceilingY;
  const height = ceilingY - floorY;
  const rng = mulberry32(0xca5a110);

  const floorTex = makeStoneTexture('#5f6579', 0xca5a01);
  floorTex.repeat.set(10, 10);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0x9299ad, map: floorTex, roughness: 1, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(W / 2, floorY, D / 2);
  group.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0x151926, roughness: 1, side: THREE.DoubleSide }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(W / 2, ceilingY, D / 2);
  group.add(ceiling);

  const wallTex = makeStoneTexture('#5e6278', 0xca5a02);
  wallTex.repeat.set(2, 2);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x8589a1, map: wallTex, roughness: 1, metalness: 0 });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  for (const b of map.wallColliders) {
    const mesh = new THREE.Mesh(unitBox, wallMat);
    mesh.scale.set(b.maxX - b.minX, height, b.maxZ - b.minZ);
    mesh.position.set((b.minX + b.maxX) / 2, floorY + height / 2, (b.minZ + b.maxZ) / 2);
    group.add(mesh);
  }

  // Luz fria de ambiente + luz central e dois lampiões quentes na entrada.
  group.add(new THREE.HemisphereLight(0x526683, 0x090b12, 0.58));
  const hallLight = new THREE.PointLight(0x9fb9de, 12, 26, 2);
  hallLight.position.set(18, floorY + 3.7, 17.5);
  group.add(hallLight);
  const innerLight = new THREE.PointLight(0x7c93bd, 6, 15, 2);
  innerLight.position.set(10.0, floorY + 3.1, 12.0);
  group.add(innerLight);

  const lampGlowTex = makeGlowTexture();
  const lampA = new THREE.PointLight(0xffb35e, 14, 10, 2);
  lampA.position.set(15.5, floorY + 2.7, 33.3);
  group.add(lampA);
  const lampB = new THREE.PointLight(0xffb35e, 14, 10, 2);
  lampB.position.set(18.9, floorY + 2.7, 33.3);
  group.add(lampB);
  for (const x of [15.5, 18.9]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd08a }));
    lamp.position.set(x, floorY + 2.7, 33.42);
    group.add(lamp);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: lampGlowTex, color: 0xffb35e, transparent: true, opacity: 0.7,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.position.set(x, floorY + 2.7, 33.42);
    glow.scale.set(1.4, 1.4, 1);
    group.add(glow);
  }

  // Grades G: colisores só de pés; flechas e visão passam pelos vãos.
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x343341, roughness: 0.45, metalness: 0.55 });
  const gateColliders = [];
  const barGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.55, 5);
  for (const gate of map.gates) {
    gateColliders.push({ ...gate.box, blocksProjectiles: false, gateId: gate.id });
    for (let i = 0; i < 6; i++) {
      const bar = new THREE.Mesh(barGeo, ironMat);
      bar.position.set(gate.x - 0.62 + i * 0.248, floorY + 1.35, gate.z);
      group.add(bar);
    }
    for (const y of [floorY + 0.28, floorY + 2.35]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.06, 0.06), ironMat);
      rail.position.set(gate.x, y, gate.z);
      group.add(rail);
    }
  }

  // Porta/cadeado K. A placa do cadeado é o alvo; ele abre com flecha do jogador.
  const lockDef = { ...map.locks[0] };
  const doorW = lockDef.box.maxX - lockDef.box.minX - 0.14;
  const hingeX = lockDef.box.minX + 0.07;
  const hingeZ = lockDef.box.maxZ - 0.15;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(hingeX, floorY, hingeZ);
  group.add(doorPivot);
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a3930, roughness: 0.95 });
  const door = new THREE.Mesh(new THREE.BoxGeometry(doorW, 2.85, 0.14), doorMat);
  door.position.set(doorW / 2, 1.425, 0);
  doorPivot.add(door);
  for (const x of [0.24, 0.68, 1.12]) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.055, 2.7, 0.02), new THREE.MeshStandardMaterial({ color: 0x2c211d, roughness: 1 }));
    plank.position.set(x, 1.425, 0.075);
    doorPivot.add(plank);
  }
  const plateMat = new THREE.MeshBasicMaterial({ color: 0xe9e4d8, side: THREE.DoubleSide });
  const lockPlate = new THREE.Mesh(new THREE.CircleGeometry(0.19, 16), plateMat);
  lockPlate.position.set(doorW / 2, 1.45, 0.078);
  doorPivot.add(lockPlate);
  const lockRing = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.028, 6, 20), plateMat);
  lockRing.position.set(doorW / 2, 1.45, 0.082);
  doorPivot.add(lockRing);
  const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.035), new THREE.MeshBasicMaterial({ color: 0xf2c14d }));
  lockBody.position.set(doorW / 2, 1.17, 0.082);
  doorPivot.add(lockBody);

  const targetCenter = new THREE.Vector3(hingeX + doorW / 2, floorY + 1.45, hingeZ + 0.082);
  const lockTarget = {
    // A esfera é mais folgada que a placa visual: com o jogador encostado na
    // porta o arco fica dentro da caixa do cadeado; ainda assim precisa abrir.
    id: 'porta-casa', kind: 'lock', center: targetCenter, radius: 0.9,
    active: true, hits: 0,
  };
  const lockBox = { ...lockDef.box, kind: 'box', lockId: 'porta-casa' };
  let level = null;
  let doorOpen = false;
  let doorAngle = 0;
  const onArrowHit = (target, arrow) => {
    if (!target || target.id !== 'porta-casa' || target.active === false) return false;
    target.active = false;
    target.hits++;
    lockDef.locked = false;
    state.campaign.unlocked['porta-casa'] = true;
    doorOpen = true;
    if (level) {
      const at = level.colliders.indexOf(lockBox);
      if (at >= 0) level.colliders.splice(at, 1);
    }
    if (shared.audio && typeof shared.audio.hit === 'function') shared.audio.hit(0.9);
    return true;
  };

  // Props de piso: tigelas coloridas, camas, ossos, caixotes e mesas.
  const used = new Set();
  for (const a of map.archers) used.add(`${a.row},${a.col}`);
  for (const e of map.exits) used.add(`${e.row},${e.col}`);
  for (const g of map.gates) used.add(`${g.row},${g.col}`);
  for (const k of map.locks) used.add(`${k.row},${k.col}`);
  if (map.spawn) used.add(`${map.spawn.row},${map.spawn.col}`);
  const candidates = [];
  for (let r = 3; r < 21; r++) {
    for (let c = 2; c < 22; c++) {
      if (map.cells[r][c] !== ' ' || used.has(`${r},${c}`)) continue;
      const wallNear = [map.cells[r + 1]?.[c], map.cells[r - 1]?.[c], map.cells[r]?.[c + 1], map.cells[r]?.[c - 1]].some((ch) => ch === '#');
      if (wallNear && c !== 11) candidates.push([r, c]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const place = (obj, cell, xJit = 0.3, zJit = 0.3) => {
    const [r, c] = cell;
    obj.position.set(c * map.cellSize + map.cellSize / 2 + (rng() - 0.5) * xJit, floorY, r * map.cellSize + map.cellSize / 2 + (rng() - 0.5) * zJit);
    obj.rotation.y = rng() * Math.PI * 2;
    group.add(obj);
  };
  const bowlColors = [0x3f77b8, 0xd4a63c, 0xbf7038, 0x4d9a86];
  let ci = 0;
  for (let i = 0; i < 9 && ci < candidates.length; i++, ci++) place(makeBowl(bowlColors[i % bowlColors.length]), candidates[ci], 0.45, 0.45);
  const bedColors = [0x8a3030, 0x9b702f, 0x7e3c45];
  for (let i = 0; i < 6 && ci < candidates.length; i++, ci++) place(makeBed(bedColors[i % bedColors.length]), candidates[ci], 0.2, 0.2);
  for (let i = 0; i < 4 && ci < candidates.length; i++, ci++) place(makeCrate(), candidates[ci], 0.2, 0.2);
  for (let i = 0; i < 2 && ci < candidates.length; i++, ci++) place(makeTable(), candidates[ci], 0.1, 0.1);
  for (let i = 0; i < 8 && ci < candidates.length; i++, ci++) {
    const [r, c] = candidates[ci];
    const bone = makeBone();
    bone.position.set(c * map.cellSize + 0.45 + rng() * 0.6, floorY + 0.02, r * map.cellSize + 0.45 + rng() * 0.6);
    bone.rotation.y = rng() * Math.PI * 2;
    group.add(bone);
  }

  // Poeira leve da casa.
  const dustPositions = [];
  const dustBase = [];
  let tries = 0;
  while (dustBase.length < 70 && tries++ < 400) {
    const r = 2 + Math.floor(rng() * 20), c = 2 + Math.floor(rng() * 20);
    if (map.cells[r][c] === '#') continue;
    const x = c * map.cellSize + rng() * map.cellSize;
    const z = r * map.cellSize + rng() * map.cellSize;
    const y = floorY + 0.3 + rng() * 4.2;
    dustBase.push({ x, y, z, phase: rng() * Math.PI * 2, speed: 0.16 + rng() * 0.3 });
    dustPositions.push(x, y, z);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xbfc9d9, size: 0.04, sizeAttenuation: true, transparent: true, opacity: 0.26, depthWrite: false,
  }));
  dust.frustumCulled = false;
  group.add(dust);

  const center = { x: 18, z: 18 };
  map.archers.forEach((a, i) => {
    enemies.push(new Archer({
      x: a.x, y: floorY, z: a.z,
      yaw: Math.atan2(center.x - a.x, center.z - a.z),
      level: 1,
    }, i));
  });

  const colliders = [...map.wallColliders, ...gateColliders, lockBox];
  level = createLevelRuntime({
    id: 'casa', index: 1, name: 'Casa',
    floorY, ceilingY,
    spawn: { ...map.spawn, y: floorY, yaw: Math.PI },
    exit: { x: map.exit.x, y: floorY, z: map.exit.z, radius: 1.2, kind: 'exit' },
    root: group,
    atmosphere: { fog: { color: 0x101822, near: 12, far: 36 } },
    cameraCollision: true,
    colliders,
    surfaces: [],
    targets: [lockTarget],
    gates: map.gates,
    locks: [lockDef],
    bounds: createRectBounds(W, D),
    groundAt: () => floorY,
    surfaceAt: () => floorY,
    terrainAt: () => floorY,
    waterAt: () => 0,
    onArrowHit,
    interact: null,
    update(dt, time) {
      if (doorOpen && doorAngle < 1.45) {
        doorAngle = Math.min(1.45, doorAngle + dt * 2.8);
        doorPivot.rotation.y = doorAngle;
      }
      lampA.intensity = 14 * (0.9 + Math.sin(time * 4.1) * 0.07);
      lampB.intensity = 14 * (0.9 + Math.sin(time * 3.7 + 1.2) * 0.07);
      hallLight.intensity = 12 * (0.94 + Math.sin(time * 1.7) * 0.04);
      const pos = dustGeo.attributes.position;
      for (let i = 0; i < dustBase.length; i++) {
        const d = dustBase[i];
        pos.setY(i, d.y + Math.sin(time * d.speed + d.phase) * 0.18);
        pos.setX(i, d.x + Math.sin(time * d.speed * 0.4 + d.phase) * 0.05);
      }
      pos.needsUpdate = true;
    },
    reset() {},
    dispose() {
      group.removeFromParent();
      const mats = new Set();
      const geos = new Set();
      group.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
          else mats.add(o.material);
        }
      });
      for (const g of geos) g.dispose();
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    },
  });
  return level;
}
