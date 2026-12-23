// Fase 1 — Porão. Constrói o nível a partir da grade ASCII (Etapa 3),
// usando os colliders AABB e o runtime de nível da Etapa 1.
import * as THREE from 'three';
import { createLevelRuntime, createRectBounds } from './level-runtime.js';
import { parseGrid } from './grid.js';
import { CAMPAIGN_MAPS } from './maps.js';
import { Archer } from '../enemy.js';
import { enemies } from '../state.js';
import { mulberry32 } from '../config.js';

const map = parseGrid(CAMPAIGN_MAPS.porao.rows, CAMPAIGN_MAPS.porao);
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
  for (let i = 0; i < 250; i++) {
    const s = rng();
    g.fillStyle = s < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(210,200,230,0.10)';
    g.fillRect(Math.floor(rng() * 64), Math.floor(rng() * 64), 1 + Math.floor(rng() * 4), 1 + Math.floor(rng() * 3));
  }
  for (let y = 0; y < 64; y += 16) {
    g.fillStyle = 'rgba(9,8,14,0.35)';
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
  grad.addColorStop(0, 'rgba(255,255,230,1)');
  grad.addColorStop(0.25, 'rgba(255,226,120,0.9)');
  grad.addColorStop(0.65, 'rgba(255,180,70,0.28)');
  grad.addColorStop(1, 'rgba(255,150,40,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPoraoLevel() {
  const group = new THREE.Group();
  group.name = 'fase-porao';
  const floorY = map.floorY;
  const ceilingY = map.ceilingY;
  const height = ceilingY - floorY;

  const stoneTex = makeStoneTexture('#454a78', 0x0a1a04);
  stoneTex.repeat.set(10, 10);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xa8add6, map: stoneTex, roughness: 1, metalness: 0 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(W / 2, floorY, D / 2);
  floor.receiveShadow = true;
  group.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0x23264a, roughness: 1, side: THREE.DoubleSide }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(W / 2, ceilingY, D / 2);
  group.add(ceiling);

  const wallTex = makeStoneTexture('#565a86', 0x0b1a04);
  wallTex.repeat.set(2, 2);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xb0a8d8, map: wallTex, roughness: 1, metalness: 0 });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  for (const b of map.wallColliders) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const mesh = new THREE.Mesh(unitBox, wallMat);
    mesh.scale.set(w, height, d);
    mesh.position.set((b.minX + b.maxX) / 2, floorY + height / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Degraus visuais da escada central (o gatilho de saída fica na base).
  const stairMat = new THREE.MeshStandardMaterial({ color: 0x7d7ca8, roughness: 1 });
  for (let i = 0; i < 7; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.16, 0.28), stairMat);
    step.position.set(18.0, 0.08 + i * 0.18, 4.5 - i * 0.24);
    group.add(step);
  }

  // Luzes: pouca claridade fria, tocha quente a noroeste, orbe central e
  // claridade fria na escada (para o E ficar legível no escuro).
  group.add(new THREE.HemisphereLight(0x7684dc, 0x24264d, 1.35));
  const torch = new THREE.PointLight(0xff8f3d, 30, 14, 2);
  torch.position.set(6.2, 2.8, 6.0);
  group.add(torch);
  const torchGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), color: 0xff9a45, transparent: true, opacity: 0.75,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  torchGlow.position.copy(torch.position);
  torchGlow.scale.set(1.8, 1.8, 1);
  group.add(torchGlow);

  const center = { x: 17.25, z: 18.75 };
  const centerLight = new THREE.PointLight(0xff9a45, 3.5, 7, 2);
  centerLight.position.set(center.x, 1.1, center.z);
  group.add(centerLight);
  const centerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), color: 0xff9a45, transparent: true, opacity: 0.65,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  centerGlow.position.set(center.x, 0.35, center.z);
  centerGlow.scale.set(1.6, 1.6, 1);
  group.add(centerGlow);

  const stairLight = new THREE.PointLight(0x8fa7ff, 9, 11, 2);
  stairLight.position.set(18.0, 3.2, 4.0);
  group.add(stairLight);

  // Cruz de luz guia: coluna central (S→centro→E) e braços horizontais.
  const guideCells = new Set();
  for (let r = 2; r <= 21; r++) {
    if (map.cells[r][11] !== '#') guideCells.add(`${r},11`);
  }
  for (let c = 2; c <= 20; c++) {
    if (map.cells[12][c] !== '#') guideCells.add(`12,${c}`);
  }
  const guidePositions = [];
  for (const key of guideCells) {
    const [r, c] = key.split(',').map(Number);
    guidePositions.push(c * map.cellSize + map.cellSize / 2, 0.22, r * map.cellSize + map.cellSize / 2);
  }
  const guideGeo = new THREE.BufferGeometry();
  guideGeo.setAttribute('position', new THREE.Float32BufferAttribute(guidePositions, 3));
  const guideMat = new THREE.PointsMaterial({
    map: makeGlowTexture(), color: 0xff9a45, size: 0.26, sizeAttenuation: true,
    transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending,
    alphaTest: 0.02,
  });
  const guide = new THREE.Points(guideGeo, guideMat);
  guide.frustumCulled = false;
  group.add(guide);

  // Poeira em suspensão (partículas) — 80 pontos, com deriva suave.
  const rng = mulberry32(0x51a7);
  const dustPositions = [];
  const dustBase = [];
  let attempts = 0;
  while (dustBase.length < 80 && attempts++ < 400) {
    const r = 2 + Math.floor(rng() * 20), c = 2 + Math.floor(rng() * 20);
    if (map.cells[r][c] === '#') continue;
    const x = c * map.cellSize + rng() * map.cellSize;
    const z = r * map.cellSize + rng() * map.cellSize;
    const y = 0.25 + rng() * 3.5;
    dustBase.push({ x, y, z, phase: rng() * Math.PI * 2, speed: 0.18 + rng() * 0.35 });
    dustPositions.push(x, y, z);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xaeb6e8, size: 0.045, sizeAttenuation: true, transparent: true,
    opacity: 0.33, depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  // Pequenos escombros/pedras e ossos. Sem colisão: são decoração de piso.
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x666a96, roughness: 1, flatShading: true });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const used = new Set();
  for (const a of map.archers) used.add(`${a.row},${a.col}`);
  for (const e of map.exits) used.add(`${e.row},${e.col}`);
  if (map.spawn) used.add(`${map.spawn.row},${map.spawn.col}`);
  for (const key of guideCells) used.add(key);
  const candidates = [];
  for (let r = 3; r < 21; r++) {
    for (let c = 2; c < 22; c++) {
      if (map.cells[r][c] === ' ' && !used.has(`${r},${c}`)) candidates.push([r, c]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  for (let i = 0; i < 18 && i < candidates.length; i++) {
    const [r, c] = candidates[i];
    const x = c * map.cellSize + 0.25 + rng() * 0.95;
    const z = r * map.cellSize + 0.25 + rng() * 0.95;
    const s = 0.09 + rng() * 0.22;
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.position.set(x, 0.04 + s * 0.35, z);
    rock.scale.set(s * (0.8 + rng() * 0.5), s * 0.55, s * (0.8 + rng() * 0.5));
    rock.rotation.set(rng() * 0.4, rng() * 3, rng() * 0.4);
    group.add(rock);
  }
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xd7d0b8, roughness: 0.9, flatShading: true });
  for (let i = 0; i < 5 && i + 18 < candidates.length; i++) {
    const [r, c] = candidates[18 + i];
    const x = c * map.cellSize + 0.45 + rng() * 0.6;
    const z = r * map.cellSize + 0.45 + rng() * 0.6;
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 5), boneMat);
    bone.rotation.z = Math.PI / 2;
    bone.rotation.y = rng() * Math.PI;
    bone.position.set(x, 0.07, z);
    group.add(bone);
  }

  // Grade quebrada e algumas correntes, como na referência do porão.
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x343650, roughness: 0.6, metalness: 0.5 });
  for (let i = 0; i < 5; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 5), ironMat);
    bar.position.set(13.0 + i * 0.2, 0.72 + (i % 2) * 0.06, 10.0);
    bar.rotation.z = (i === 2 ? 0.18 : 0.02);
    group.add(bar);
  }
  const chainMat = new THREE.LineBasicMaterial({ color: 0x30324e });
  for (const [x, z, len] of [[10.6, 12.2, 2.1], [22.4, 14.6, 2.7], [8.0, 22.8, 1.8]]) {
    if (x < 0 || x > W || z < 0 || z > D) continue;
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x, ceilingY, z),
      new THREE.Vector3(x + 0.08, ceilingY - len * 0.5, z + 0.04),
      new THREE.Vector3(x, ceilingY - len, z),
    ]);
    group.add(new THREE.Line(geo, chainMat));
  }

  const exits = map.exits;
  const exitX = exits.reduce((n, e) => n + e.x, 0) / exits.length;
  const exitZ = exits.reduce((n, e) => n + e.z, 0) / exits.length;

  // Oito arqueiros nos A da grade, olhando para o centro.
  map.archers.forEach((a, i) => {
    enemies.push(new Archer({
      x: a.x, y: floorY, z: a.z,
      yaw: Math.atan2(center.x - a.x, center.z - a.z),
      level: 0,
    }, i));
  });

  return createLevelRuntime({
    id: 'porao', index: 0, name: 'Porão',
    floorY, ceilingY,
    spawn: { ...map.spawn, y: floorY, yaw: Math.PI },
    exit: { x: exitX, y: floorY, z: exitZ, radius: 1.2, kind: 'exit' },
    root: group,
    atmosphere: {
      fog: { color: 0x30345f, near: 4, far: 22 },
      // Etapa 2 (pós): menos grão e mais níveis de cor que o padrão (24).
      post: { colorLevels: 40, grain: 0.032, vignette: 0.3, overlayGrain: 0.035, overlayDither: 0.03 },
    },
    cameraCollision: true,
    colliders: map.colliders,
    surfaces: [],
    targets: [],
    bounds: createRectBounds(W, D),
    groundAt: () => floorY,
    surfaceAt: () => floorY,
    terrainAt: () => floorY,
    waterAt: () => 0,
    onArrowHit: null,
    interact: null,
    update(dt, time) {
      guideMat.opacity = 0.38 + Math.sin(time * 2.3) * 0.14;
      centerGlow.material.opacity = 0.5 + Math.sin(time * 2.7) * 0.12;
      torch.intensity = 30 * (0.84 + Math.sin(time * 5.7) * 0.09 + Math.sin(time * 9.1) * 0.06);
      torchGlow.material.opacity = 0.66 + Math.sin(time * 5.7) * 0.10;
      const pos = dustGeo.attributes.position;
      for (let i = 0; i < dustBase.length; i++) {
        const d = dustBase[i];
        pos.setY(i, d.y + Math.sin(time * d.speed + d.phase) * 0.16);
        pos.setX(i, d.x + Math.sin(time * d.speed * 0.4 + d.phase) * 0.06);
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
}
