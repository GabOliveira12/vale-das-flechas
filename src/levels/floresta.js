// Fase 3 — Floresta circular. Etapa 6: chão da clareira a partir da máscara,
// anel vermelho, pinheiros/pedras/troncos simplificados (Etapa 7 adiciona
// postos, árvore central, portão e asa-delta).
import * as THREE from 'three';
import { createLevelRuntime, createCircularBounds } from './level-runtime.js';
import {
  MASK, MASK_SIZE, CLASS_ORDER,
  OBSTACLE_BOXES, POSTS, ENTRY, FLOOR_Y,
  RING_INNER, RING_OUTER,
} from './phase3-mask.js';
import { mulberry32 } from '../config.js';

const COLORS = {
  MATA: '#182227', FOLHAGEM: '#39614c', GRAMA: '#659f48', TRILHA: '#e9cd63',
  VERMELHO: '#873a36', PEDRA: '#997e63', TRONCO: '#5a3f30', NEVOA: '#85ac9a',
  OSSO: '#d8cfb2', LARANJA: '#e79d5f',
};
const GROUND_BOUNDS = RING_INNER - 0.45;
const COLLIDER_Y = { folhagem: 3.3, pedra: 1.9, tronco: 2.6 };

function makeGroundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = MASK_SIZE;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  const rng = mulberry32(0x3e3e);
  for (let r = 0; r < MASK_SIZE; r++) for (let col = 0; col < MASK_SIZE; col++) {
    const key = CLASS_ORDER[MASK[r * MASK_SIZE + col]];
    g.fillStyle = COLORS[key] || '#3f4a42';
    g.fillRect(col, r, 1, 1);
    // Ruído sutil de grama/terra, célula a célula (textura 10 px/m).
    if ((key === 'GRAMA' || key === 'TRILHA' || key === 'MATA') && rng() < 0.35) {
      g.fillStyle = key === 'TRILHA' ? 'rgba(126,96,35,0.16)' : key === 'MATA' ? 'rgba(110,145,130,0.12)' : 'rgba(20,45,25,0.16)';
      g.fillRect(col, r, 1, 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makeMistTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 3, 32, 32, 32);
  grad.addColorStop(0, 'rgba(232,244,235,0.9)');
  grad.addColorStop(0.5, 'rgba(220,238,226,0.38)');
  grad.addColorStop(1, 'rgba(220,238,226,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFlorestaLevel() {
  const group = new THREE.Group();
  group.name = 'fase-floresta';
  const rng = mulberry32(0x3f0e57);

  // Céu nem sempre é visível por causa da névoa, mas fecha o horizonte.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 20, 10),
    new THREE.MeshBasicMaterial({ color: 0x9fbeb0, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -10;
  group.add(sky);

  // Chão externo escuro (fora do anel) e clareira com a textura da máscara.
  const outerGround = new THREE.Mesh(
    new THREE.CircleGeometry(75, 64),
    new THREE.MeshStandardMaterial({ color: 0x1e3129, roughness: 1 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = FLOOR_Y - 0.07;
  group.add(outerGround);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(RING_OUTER + 0.02, 128),
    new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = FLOOR_Y;
  group.add(ground);

  // Anel vermelho: faixa de topo + parede baixa para ler como limite.
  const ringRed = 0xc5574b;
  const ringTop = new THREE.Mesh(
    new THREE.RingGeometry(RING_INNER, RING_OUTER, 128, 1),
    new THREE.MeshStandardMaterial({ color: ringRed, roughness: 0.95, side: THREE.DoubleSide }),
  );
  ringTop.rotation.x = -Math.PI / 2;
  ringTop.position.y = FLOOR_Y + 0.05;
  group.add(ringTop);
  const ringWallMat = new THREE.MeshStandardMaterial({ color: 0x8b3b36, roughness: 0.95, side: THREE.DoubleSide });
  const ringInnerWall = new THREE.Mesh(new THREE.CylinderGeometry(RING_INNER, RING_INNER, 0.9, 128, 1, true), ringWallMat);
  ringInnerWall.position.y = FLOOR_Y + 0.45;
  group.add(ringInnerWall);
  const ringOuterWall = new THREE.Mesh(new THREE.CylinderGeometry(RING_OUTER, RING_OUTER, 0.9, 128, 1, true), ringWallMat);
  ringOuterWall.position.y = FLOOR_Y + 0.45;
  group.add(ringOuterWall);
  const ringCap = new THREE.Mesh(new THREE.RingGeometry(RING_INNER, RING_OUTER, 128, 1), ringTop.material);
  ringCap.rotation.x = -Math.PI / 2;
  ringCap.position.y = FLOOR_Y + 0.9;
  group.add(ringCap);

  // Pinheiros: cones compartilhados; árvores grandes no fundo, pequenas nos
  // obstáculos FOLHAGEM.
  const coneGeo = new THREE.ConeGeometry(1, 1, 7, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.085, 0.13, 0.9, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3f2e27, roughness: 1 });
  const foliageMats = [
    new THREE.MeshStandardMaterial({ color: 0x2c5143, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x355e4b, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x3e6a53, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x29483d, roughness: 1, flatShading: true }),
  ];
  const addPine = (x, z, s, dark = false) => {
    const tree = new THREE.Group();
    tree.position.set(x, FLOOR_Y, z);
    tree.rotation.y = rng() * Math.PI * 2;
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.scale.set(s, s, s);
    trunk.position.y = 0.45 * s;
    tree.add(trunk);
    const tiers = [[0.58, 1.12, 0.52], [0.45, 1.0, 0.96], [0.31, 0.82, 1.39]];
    tiers.forEach(([radius, h, base], i) => {
      const mesh = new THREE.Mesh(coneGeo, foliageMats[Math.min(foliageMats.length - 1, (dark ? 0 : i) + (i === 0 ? 0 : 1))]);
      mesh.scale.set(radius * s, h * s, radius * s);
      mesh.position.y = (base + h * 0.5) * s;
      mesh.rotation.y = rng() * 0.5;
      tree.add(mesh);
    });
    group.add(tree);
  };

  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMats = [
    new THREE.MeshStandardMaterial({ color: 0x7e7a6e, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x6d7b70, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x8c8170, roughness: 1, flatShading: true }),
  ];
  const addRock = (x, z, s) => {
    const rock = new THREE.Mesh(rockGeo, rockMats[Math.floor(rng() * rockMats.length)]);
    rock.position.set(x, FLOOR_Y + s * 0.48, z);
    rock.scale.set(s * (0.85 + rng() * 0.3), s * (0.55 + rng() * 0.25), s * (0.85 + rng() * 0.3));
    rock.rotation.set(rng() * 0.5, rng() * 6, rng() * 0.3);
    group.add(rock);
  };

  const stumpGeo = new THREE.CylinderGeometry(0.14, 0.2, 1, 7);
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0x49362d, roughness: 1 });
  const stumpTopMat = new THREE.MeshStandardMaterial({ color: 0x7a6046, roughness: 1 });
  const addStump = (x, z, s) => {
    const stump = new THREE.Mesh(stumpGeo, stumpMat);
    const h = 0.9 + rng() * 0.9;
    stump.position.set(x, FLOOR_Y + h * 0.5, z);
    stump.scale.set(s, h, s);
    stump.rotation.y = rng() * 6;
    group.add(stump);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(0.15 * s, 7), stumpTopMat);
    cap.rotation.x = -Math.PI / 2;
    cap.position.set(x, FLOOR_Y + h + 0.002, z);
    group.add(cap);
  };

  const scatter = (box, count) => {
    const w = box.maxX - box.minX, d = box.maxZ - box.minZ;
    const cols = Math.max(1, Math.ceil(Math.sqrt(count * w / Math.max(0.1, d))));
    const rows = Math.max(1, Math.ceil(count / cols));
    const pts = [];
    for (let i = 0; i < count; i++) {
      const cc = i % cols, rr = Math.floor(i / cols);
      pts.push({
        x: box.minX + (cc + 0.5) * w / cols + (rng() - 0.5) * 0.12,
        z: box.minZ + (rr + 0.5) * d / rows + (rng() - 0.5) * 0.12,
      });
    }
    return pts;
  };

  for (const box of OBSTACLE_BOXES) {
    const area = ((box.maxX - box.minX) / 0.75) * ((box.maxZ - box.minZ) / 0.75);
    if (box.kind === 'folhagem') {
      const count = Math.max(1, Math.round(area / 2.3));
      for (const p of scatter(box, count)) addPine(p.x, p.z, 0.58 + rng() * 0.34, true);
    } else if (box.kind === 'pedra') {
      const count = Math.max(1, Math.round(area / 2.6));
      for (const p of scatter(box, count)) addRock(p.x, p.z, 0.38 + rng() * 0.34);
    } else {
      const count = Math.max(1, Math.round(area / 2.6));
      for (const p of scatter(box, count)) addStump(p.x, p.z, 0.8 + rng() * 0.5);
    }
  }

  // Cerca viva de pinheiros escuros fora do anel.
  for (let i = 0; i < 34; i++) {
    const ang = (i / 34) * Math.PI * 2 + (rng() - 0.5) * 0.18;
    const rad = 19.5 + rng() * 7;
    addPine(Math.cos(ang) * rad, Math.sin(ang) * rad, 1.25 + rng() * 0.8, true);
  }

  // Esporos e névoa baixa: só atmosfera, sem colisão.
  const sporePositions = [];
  const sporeBase = [];
  for (let i = 0; i < 80; i++) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * 14.2;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr, y = FLOOR_Y + 0.35 + rng() * 3.8;
    sporeBase.push({ x, y, z, phase: rng() * Math.PI * 2, speed: 0.16 + rng() * 0.3 });
    sporePositions.push(x, y, z);
  }
  const sporeGeo = new THREE.BufferGeometry();
  sporeGeo.setAttribute('position', new THREE.Float32BufferAttribute(sporePositions, 3));
  const spores = new THREE.Points(sporeGeo, new THREE.PointsMaterial({
    color: 0xd5e7c3, size: 0.055, sizeAttenuation: true, transparent: true, opacity: 0.42, depthWrite: false,
  }));
  spores.frustumCulled = false;
  group.add(spores);

  const mistTex = makeMistTexture();
  const mists = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const rr = 5.0 + (i % 3) * 2.3;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: mistTex, color: 0xdcece2, transparent: true, opacity: 0.10 + (i % 2) * 0.035,
      depthWrite: false, fog: false,
    }));
    sprite.position.set(Math.cos(a) * rr, FLOOR_Y + 1.15, Math.sin(a) * rr);
    sprite.scale.set(8.5, 3.4, 1);
    sprite.userData.phase = i * 1.3;
    group.add(sprite);
    mists.push(sprite);
  }

  // Luz de manhã esverdeada e difusa.
  group.add(new THREE.HemisphereLight(0xdff1e6, 0x2e483c, 1.55));
  const sun = new THREE.DirectionalLight(0xf0f8de, 3.6);
  sun.position.set(-12, FLOOR_Y + 23, -8);
  sun.target.position.set(0, FLOOR_Y, 0);
  group.add(sun, sun.target);
  const fill = new THREE.PointLight(0xc6decb, 28, 42, 2);
  fill.position.set(0, FLOOR_Y + 7, 0);
  group.add(fill);

  const colliders = OBSTACLE_BOXES.map((b) => ({
    kind: 'box', obstacleKind: b.kind,
    minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ,
    y0: FLOOR_Y, y1: FLOOR_Y + (COLLIDER_Y[b.kind] || 3.0),
  }));

  const level = createLevelRuntime({
    id: 'floresta', index: 2, name: 'Floresta',
    floorY: FLOOR_Y,
    ceilingY: Infinity,
    spawn: { x: ENTRY.x, y: FLOOR_Y, z: ENTRY.z, yaw: Math.PI },
    exit: null,
    root: group,
    atmosphere: { fog: { color: 0x91b2a3, near: 14, far: 42 } },
    colliders,
    surfaces: [],
    targets: [],
    gates: [],
    locks: [],
    posts: POSTS,
    bounds: createCircularBounds(GROUND_BOUNDS),
    groundAt: () => FLOOR_Y,
    surfaceAt: () => FLOOR_Y,
    terrainAt: () => FLOOR_Y,
    waterAt: () => 0,
    onArrowHit: null,
    interact: null,
    update(dt, time) {
      const pos = sporeGeo.attributes.position;
      for (let i = 0; i < sporeBase.length; i++) {
        const s = sporeBase[i];
        pos.setY(i, s.y + Math.sin(time * s.speed + s.phase) * 0.22);
        pos.setX(i, s.x + Math.sin(time * s.speed * 0.35 + s.phase) * 0.12);
      }
      pos.needsUpdate = true;
      for (const m of mists) {
        m.position.x += Math.sin(time * 0.12 + m.userData.phase) * dt * 0.12;
        m.material.opacity = 0.09 + Math.sin(time * 0.35 + m.userData.phase) * 0.025;
      }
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
