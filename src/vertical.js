// ---- Mundo vertical: árvores gigantes, passarelas, casas e o comando ----
// Tudo que é criado aqui entra na cena do vale existente. As superfícies
// (decks, escadas em hélice e pontes) são consultadas pela física do jogador.
import * as THREE from 'three';
import {
  terrainHeight,
  playerGroundHeight,
  PLAY_RADIUS,
  WATER,
  distanceToPaths,
  mulberry32,
  clamp,
} from './config.js';

const TAU = Math.PI * 2;
const STEP_RISE = 0.4;
const STEPS_PER_TURN = 24;
const DECK_THICKNESS = 0.26;
const _yUp = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

// ---- Superfícies caminháveis ---------------------------------------------
// kind: circle | rect | bridge | helix. surfaceYAt devolve a altura do piso
// mais alto naquele (x,z) que não ultrapasse maxY (para não subir no deck de
// cima sem estar na escada).
export function surfaceYAt(s, x, z, maxY) {
  if (s.kind === 'circle') {
    const dx = x - s.x, dz = z - s.z;
    if (dx * dx + dz * dz > s.r * s.r) return null;
    return s.y <= maxY + 1e-4 ? s.y : null;
  }
  if (s.kind === 'rect') {
    const c = Math.cos(s.rot || 0), sn = Math.sin(s.rot || 0);
    const dx = x - s.x, dz = z - s.z;
    const u = dx * c - dz * sn;
    const v = dx * sn + dz * c;
    if (Math.abs(u) > s.hw || Math.abs(v) > s.hd) return null;
    return s.y <= maxY + 1e-4 ? s.y : null;
  }
  if (s.kind === 'bridge') {
    const vx = s.bx - s.ax, vz = s.bz - s.az;
    const len2 = vx * vx + vz * vz || 1;
    const t = ((x - s.ax) * vx + (z - s.az) * vz) / len2;
    if (t < -0.001 || t > 1.001) return null;
    const px = s.ax + vx * t, pz = s.az + vz * t;
    const dx = x - px, dz = z - pz;
    if (dx * dx + dz * dz > s.halfW * s.halfW) return null;
    const y = s.yA + (s.yB - s.yA) * clamp(t, 0, 1);
    return y <= maxY + 1e-4 ? y : null;
  }
  if (s.kind === 'helix') {
    const dx = x - s.x, dz = z - s.z;
    const rad = Math.hypot(dx, dz);
    if (Math.abs(rad - s.r) > s.halfWidth) return null;
    let f = (Math.atan2(dz, dx) - s.a0) * s.dir;
    f = ((f % TAU) + TAU) % TAU / TAU;
    const j = Math.min(s.stepsPerTurn - 1, Math.floor(f * s.stepsPerTurn));
    let best = null;
    for (let k = 0; k < s.turns; k++) {
      const y = s.y0 + (k * s.stepsPerTurn + j + 1) * s.stepRise;
      if (y <= maxY + 1e-4 && (best === null || y > best)) best = y;
    }
    return best;
  }
  return null;
}

export function highestSurfaceAt(surfaces, x, z, maxY) {
  let best = -Infinity;
  for (let i = 0; i < surfaces.length; i++) {
    const y = surfaceYAt(surfaces[i], x, z, maxY);
    if (y !== null && y > best) best = y;
  }
  return best;
}

// ---- Aparência -----------------------------------------------------------
function speckleTexture(hex, seed, rx = 2, ry = 4) {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 32, 32);
  const rng = mulberry32(seed);
  for (let i = 0; i < 190; i++) {
    const a = 0.04 + rng() * 0.12;
    g.fillStyle = rng() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,225,190,${a})`;
    const w = rng() < 0.18 ? 8 + rng() * 14 : 1 + rng() * 5;
    g.fillRect(rng() * 32, rng() * 32, w, 1 + rng() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeMaterials() {
  const wood = new THREE.MeshStandardMaterial({ map: speckleTexture('#705039', 31, 2, 5), color: 0xffffff, roughness: 0.95, flatShading: true });
  const woodDark = new THREE.MeshStandardMaterial({ map: speckleTexture('#4e3626', 32, 2, 5), color: 0xffffff, roughness: 1, flatShading: true });
  const woodLight = new THREE.MeshStandardMaterial({ map: speckleTexture('#8b6545', 33, 2, 5), color: 0xffffff, roughness: 0.92, flatShading: true });
  const bark = new THREE.MeshStandardMaterial({ map: speckleTexture('#4c3929', 34, 3, 6), color: 0xffffff, roughness: 1, flatShading: true });
  const roof = new THREE.MeshStandardMaterial({ map: speckleTexture('#473730', 35, 2, 3), color: 0xffffff, roughness: 1, flatShading: true });
  const leaf = new THREE.MeshStandardMaterial({ map: speckleTexture('#4a643b', 36, 2, 2), color: 0xffffff, roughness: 1, flatShading: true });
  const leafLight = new THREE.MeshStandardMaterial({ map: speckleTexture('#667944', 37, 2, 2), color: 0xffffff, roughness: 1, flatShading: true });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x9c4032, roughness: 1, flatShading: true, side: THREE.DoubleSide });
  const clothDark = new THREE.MeshStandardMaterial({ color: 0x6b2d26, roughness: 1, flatShading: true, side: THREE.DoubleSide });
  const cream = new THREE.MeshStandardMaterial({ color: 0xd8c59c, roughness: 1, flatShading: true });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3e3c42, roughness: 0.8, metalness: 0.35, flatShading: true });
  const flame = new THREE.MeshBasicMaterial({ color: 0xffc46a });
  const windowLight = new THREE.MeshBasicMaterial({ color: 0xe8ac62 });
  return { wood, woodDark, woodLight, bark, roof, leaf, leafLight, cloth, clothDark, cream, iron, flame, windowLight };
}

function put(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  parent.add(m);
  return m;
}

function beam(parent, a, b, r0, r1, mat, radial = 6) {
  const d = b.clone().sub(a);
  const len = d.length();
  if (len < 0.001) return null;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, radial, 1, false), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(_yUp, d.clone().normalize());
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function createVerticalWorld(scene, world) {
  const surfaceList = [];
  const enemySpawns = [];
  const arrowCaches = [];
  const houses = [];
  const trees = [];
  const lookouts = [];
  const ladders = [];
  const flickerLights = [];

  const MAT = makeMaterials();

  // Coletores de instâncias (degraus, postes, decks, dormentes, folhas).
  const stepMats = []; const stepCols = [];
  const postMats = [];
  const deckMats = [];
  const bridgeMats = [];
  const leafMats = []; const leafCols = [];
  const woodTones = [0xffffff, 0xe7d2b8, 0xd9c4aa, 0xf1e0c8];
  const leafTones = [0xffffff, 0xe1e7c2, 0xc7d7a6, 0xf0e2c0];

  // ---- Limpeza de vegetação onde vão ficar as megaestruturas ----------
  function clearInstances(meshes, x, z, r) {
    for (const mesh of meshes) {
      if (!mesh || !mesh.isInstancedMesh) continue;
      const arr = mesh.instanceMatrix.array;
      let changed = false;
      for (let i = 0; i < mesh.count; i++) {
        _m.fromArray(arr, i * 16);
        const px = _m.elements[12], pz = _m.elements[14];
        if ((px - x) * (px - x) + (pz - z) * (pz - z) < r * r) {
          // escama zero: some com o exemplar sem reconstruir o InstancedMesh
          _m.makeScale(0.0001, 0.0001, 0.0001);
          _m.toArray(arr, i * 16);
          changed = true;
        }
      }
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function pruneColliders(x, z, r) {
    for (let i = world.colliders.length - 1; i >= 0; i--) {
      const c = world.colliders[i];
      if ((c.x - x) * (c.x - x) + (c.z - z) * (c.z - z) < r * r) world.colliders.splice(i, 1);
    }
  }

  function clearArea(x, z, r) {
    clearInstances([world.trees.trunks, world.trees.broads, world.trees.pines, world.rocks, world.bushes], x, z, r);
    pruneColliders(x, z, r);
  }

  // ---- Layout das árvores ------------------------------------------------
  // central = Árvore do Comando (o topo tem o deque do planador).
  // As outras quatro são árvores-gigantes escaláveis, com dois decks cada.
  const TREE_SPECS = [
    { id: 'central', x: 0, z: 0, command: true, baseR: 4.35, topR: 1.25, stairR: 6.15, halfWidth: 0.88, turns: 5, deckR: 7.15, clearR: 7.8,
      leaf: 1.0, canopyR: 15.5, trunkExtra: 12 },
    { id: 'east', x: 22, z: -6, baseR: 2.85, topR: 0.8, stairR: 4.55, halfWidth: 0.8, turns: 3, deckR: 5.65, clearR: 6.4,
      leaf: 0.66, canopyR: 10.5, trunkExtra: 8 },
    { id: 'nw', x: -34, z: -24, baseR: 2.85, topR: 0.8, stairR: 4.55, halfWidth: 0.8, turns: 3, deckR: 5.65, clearR: 6.4,
      leaf: 0.64, canopyR: 10.2, trunkExtra: 8 },
    { id: 'se', x: 30, z: 31, baseR: 2.85, topR: 0.8, stairR: 4.55, halfWidth: 0.8, turns: 3, deckR: 5.65, clearR: 6.4,
      leaf: 0.64, canopyR: 10.2, trunkExtra: 8 },
    { id: 'sw', x: -27, z: 26, baseR: 2.85, topR: 0.8, stairR: 4.55, halfWidth: 0.8, turns: 3, deckR: 5.65, clearR: 6.4,
      leaf: 0.62, canopyR: 10.0, trunkExtra: 8 },
  ];

  // Coisas abertas nos corrimãos: a chegada da escada (a0) e as pontes.
  for (const s of TREE_SPECS) {
    s.a0 = s.command ? Math.PI / 2 : Math.atan2(-s.z, -s.x);
    const sx = s.x + Math.cos(s.a0) * s.stairR;
    const sz = s.z + Math.sin(s.a0) * s.stairR;
    s.y0 = terrainHeight(sx, sz) + 0.045;
    s.deckYs = [];
    for (let k = 1; k <= s.turns; k++) s.deckYs.push(s.y0 + k * STEPS_PER_TURN * STEP_RISE);
    s.topY = s.deckYs[s.deckYs.length - 1];
    s.baseY = terrainHeight(s.x, s.z);
    s.trunkTop = s.topY + s.trunkExtra;
    s.gaps = Array.from({ length: s.turns + 1 }, () => []);
    for (let k = 0; k <= s.turns; k++) s.gaps[k].push(s.a0);
    // Vãos do rail invisível: NÃO inclui o vão visual da escada (a escada sobe
    // por dentro da borda, em um degrau mais alto). Só pontes e mirantes.
    s.rimGaps = Array.from({ length: s.turns + 1 }, () => []);
  }

  const byId = Object.fromEntries(TREE_SPECS.map((s) => [s.id, s]));
  const central = byId.central;
  const east = byId.east;

  // Ponte principal entre o 3º deck do Comando (30 m) e o topo da árvore
  // leste. É longa o bastante para atravessar o vão entre as copas.
  const bridgeCD = Math.atan2(east.z - central.z, east.x - central.x);
  central.gaps[3].push(bridgeCD);
  east.gaps[3].push(Math.atan2(central.z - east.z, central.x - east.x));
  central.rimGaps[3].push(bridgeCD);
  east.rimGaps[3].push(Math.atan2(central.z - east.z, central.x - east.x));

  // Pequenos mirantes/deques externos. O do topo central é a rampa do planador.
  lookouts.push({ tree: 'central', level: 2, angle: central.a0 + Math.PI - 0.8, radius: 2.1, label: 'mirante' });
  lookouts.push({ tree: 'central', level: 4, angle: central.a0 + Math.PI * 0.55, radius: 2.0, label: 'mirante' });
  lookouts.push({ tree: 'central', level: 5, angle: central.a0 - 0.95, radius: 2.6, label: 'glider' });
  lookouts.push({ tree: 'east', level: 3, angle: east.a0 + Math.PI * 0.6, radius: 1.9, label: 'mirante' });
  for (const s of [byId.nw, byId.se, byId.sw]) {
    lookouts.push({ tree: s.id, level: 2, angle: s.a0 - Math.PI * 0.55, radius: 1.9, label: 'mirante' });
  }
  // O topo de NW e SE tem um mirante maior: vira o piso das casas suspensas.
  lookouts.push({ tree: 'nw', level: 3, angle: byId.nw.a0 - Math.PI * 0.42, radius: 2.05, label: 'treehouseSite' });
  lookouts.push({ tree: 'se', level: 3, angle: byId.se.a0 - Math.PI * 0.42, radius: 2.05, label: 'treehouseSite' });
  for (const l of lookouts) byId[l.tree].gaps[l.level].push(l.angle);
  for (const l of lookouts) byId[l.tree].rimGaps[l.level].push(l.angle);

  // Escadinha de serviço (visual) — trilhos e degraus até a plataforma.
  function addLadder(parent, a, b, width = 0.46) {
    const d = b.clone().sub(a);
    const len = d.length();
    const side = new THREE.Vector3().crossVectors(d.clone().normalize(), _yUp);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize().multiplyScalar(width / 2);
    for (const sg of [-1, 1]) beam(parent, a.clone().addScaledVector(side, sg), b.clone().addScaledVector(side, sg), 0.034, 0.034, MAT.woodDark, 4);
    const n = Math.max(3, Math.floor(len / 0.33));
    for (let i = 1; i < n; i++) {
      const p = a.clone().addScaledVector(d, i / n);
      beam(parent, p.clone().sub(side), p.clone().add(side), 0.028, 0.028, MAT.woodDark, 4);
    }
  }

  // ---- Árvore gigante ----------------------------------------------------
  function buildGiantTree(s) {
    clearArea(s.x, s.z, s.clearR);

    // Tronco: cilindro alto, levemente cônico, entrando no terreno.
    const trunkH = s.trunkTop - (s.baseY - 1.2);
    const trunk = put(scene, new THREE.CylinderGeometry(s.topR, s.baseR, trunkH, 12, 6, false), MAT.bark,
      s.x, s.baseY - 1.2 + trunkH / 2, s.z, 0, s.id === 'central' ? 0.35 : s.a0, 0);
    trunk.receiveShadow = true;

    // Raízes de sustentação (e um pouco de personalidade).
    for (let i = 0; i < 8; i++) {
      const a = s.a0 + i * TAU / 8 + 0.22;
      const ex = s.x + Math.cos(a) * (s.baseR + 2.6);
      const ez = s.z + Math.sin(a) * (s.baseR + 2.6);
      const ey = terrainHeight(ex, ez) + 0.15;
      beam(scene, new THREE.Vector3(s.x + Math.cos(a) * (s.baseR * 0.35), s.baseY + 1.8, s.z + Math.sin(a) * (s.baseR * 0.35)),
        new THREE.Vector3(ex, ey, ez), 0.75, 0.16, MAT.bark, 6);
    }

    // Galhos grandes e copa em blocos low-poly, no mesmo gosto das árvores
    // pequenas do vale (icosaedros achatados).
    const topBase = s.topY + 3.2;
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 + (s.id === 'central' ? 0.45 : 0.9);
      const start = new THREE.Vector3(s.x + Math.cos(a) * 0.7, topBase - 3.4 - i * 0.35, s.z + Math.sin(a) * 0.7);
      const end = new THREE.Vector3(s.x + Math.cos(a) * (s.canopyR * 0.55), topBase - 0.8 - i * 0.25, s.z + Math.sin(a) * (s.canopyR * 0.55));
      beam(scene, start, end, 0.42 * s.leaf, 0.13, MAT.bark, 6);
    }
    const blobs = [
      [0, 8.0, 0, 7.2, 4.6], [5.4, 6.2, 2.2, 4.8, 3.4], [-5.6, 5.6, -2.4, 4.9, 3.2],
      [3.8, 9.1, -4.5, 4.5, 3.1], [-3.3, 10.0, 4.3, 4.7, 3.2], [7.7, 4.8, -1.3, 4.0, 2.6],
      [-8.0, 4.6, 1.0, 3.8, 2.5], [1.2, 12.2, 1.4, 4.6, 3.3], [-2.3, 6.5, 6.6, 4.0, 2.8],
      [2.5, 5.8, -7.0, 3.8, 2.6],
    ];
    for (const [ox, oy, oz, rr, hh] of blobs) {
      const sc = s.leaf * (0.97 + Math.random() * 0.06);
      _m.compose(new THREE.Vector3(s.x + ox * sc, s.topY + oy * s.leaf, s.z + oz * sc),
        _q.setFromEuler(new THREE.Euler(0, Math.random() * TAU, 0)),
        _s.set(rr * sc, hh * sc, rr * sc));
      leafMats.push(_m.clone());
      leafCols.push(leafTones[leafMats.length % leafTones.length]);
    }
    // Galhos-folha extras, no topo, para a copa dominar o céu.
    for (let i = 0; i < 7; i++) {
      const a = i * 2.399;
      const rr = s.canopyR * (0.15 + (i % 3) * 0.19);
      _m.compose(new THREE.Vector3(s.x + Math.cos(a) * rr, s.topY + (9 + (i % 4) * 1.25) * s.leaf, s.z + Math.sin(a) * rr),
        _q.setFromEuler(new THREE.Euler(0, a, 0)),
        _s.set(s.leaf * (2.8 + (i % 3) * 0.6), s.leaf * (2.1 + (i % 2) * 0.4), s.leaf * (2.8 + (i % 3) * 0.6)));
      leafMats.push(_m.clone());
      leafCols.push(leafTones[(i + 2) % leafTones.length]);
    }

    // Coleteiro do tronco: pequenos anéis escuros dão a leitura de casca.
    for (const h of [0.16, 0.36, 0.58, 0.8]) {
      const y = s.baseY + (s.trunkTop - s.baseY) * h;
      const rr = THREE.MathUtils.lerp(s.baseR, s.topR, h);
      put(scene, new THREE.TorusGeometry(rr + 0.03, 0.06, 4, 12), MAT.woodDark, s.x, y, s.z, Math.PI / 2, 0, 0);
    }

    // Escada em hélice: os degraus são caixas instanciadas. A colisão usa
    // uma rampa em degraus (helix surface), por isso o jogador sobe liso.
    const totalSteps = s.turns * STEPS_PER_TURN;
    for (let i = 0; i < totalSteps; i++) {
      const k = Math.floor(i / STEPS_PER_TURN);
      const j = i % STEPS_PER_TURN;
      const a = s.a0 + k * TAU + (j + 0.5) * TAU / STEPS_PER_TURN;
      const top = s.y0 + (i + 1) * STEP_RISE;
      const px = s.x + Math.cos(a) * s.stairR;
      const pz = s.z + Math.sin(a) * s.stairR;
      _q.setFromEuler(new THREE.Euler(0, -a, 0));
      _m.compose(new THREE.Vector3(px, top - 0.065, pz), _q,
        _s.set(s.halfWidth * 2.0, 0.13, (TAU * s.stairR / STEPS_PER_TURN) * 1.04));
      stepMats.push(_m.clone());
      stepCols.push(woodTones[i % woodTones.length]);
      // poste de corrimão a cada 3 degraus
      if (i % 3 === 0) {
        const pr = s.stairR + s.halfWidth - 0.06;
        _q.setFromEuler(new THREE.Euler(0, -a, 0));
        _m.compose(new THREE.Vector3(s.x + Math.cos(a) * pr, top + 0.5, s.z + Math.sin(a) * pr), _q,
          _s.set(0.09, 1.0, 0.09));
        postMats.push(_m.clone());
      }
    }
    // Corrimão (tubo) acompanhando a borda externa da hélice.
    {
      const pts = [];
      for (let i = 0; i < totalSteps; i += 2) {
        const a = s.a0 + (i + 0.5) * TAU / STEPS_PER_TURN;
        const top = s.y0 + (i + 1) * STEP_RISE;
        pts.push(new THREE.Vector3(s.x + Math.cos(a) * (s.stairR + s.halfWidth - 0.08), top + 1.0,
          s.z + Math.sin(a) * (s.stairR + s.halfWidth - 0.08)));
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      put(scene, new THREE.TubeGeometry(curve, Math.max(40, pts.length * 2), 0.055, 4, false), MAT.woodDark);
    }

    // Decks circulares em cada volta da escada (o último é o topo).
    for (let k = 0; k < s.turns; k++) {
      const y = s.deckYs[k];
      const deck = put(scene, new THREE.CylinderGeometry(s.deckR, s.deckR * 0.96, DECK_THICKNESS, 30, 1, false), MAT.wood, s.x, y - DECK_THICKNESS / 2, s.z);
      deck.receiveShadow = true;
      // vigas radiais embaixo
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8 + s.a0 * 0.31;
        beam(scene, new THREE.Vector3(s.x + Math.cos(a) * 0.8, y - 0.25, s.z + Math.sin(a) * 0.8),
          new THREE.Vector3(s.x + Math.cos(a) * (s.deckR - 0.15), y - 0.25, s.z + Math.sin(a) * (s.deckR - 0.15)), 0.09, 0.06, MAT.woodDark, 5);
      }
      // Corrimão em arco, com vãos na escada, nas pontes e nos mirantes.
      const gaps = s.gaps[k + 1].slice().sort((a, b) => a - b);
      const railR = s.deckR - 0.18;
      for (let gi = 0; gi < gaps.length; gi++) {
        const a1 = gaps[gi] + 0.3;
        const next = gi + 1 < gaps.length ? gaps[gi + 1] : gaps[0] + TAU;
        const a2 = next - 0.3;
        if (a2 - a1 < 0.22) continue;
        addRailingArc(scene, s.x, y + 0.96, s.z, railR, a1, a2, s.a0, k, s.turns);
      }
      // Postes do corrimão do deck (fora dos vãos).
      for (let i = 0; i < 24; i++) {
        const a = i * TAU / 24;
        let blocked = false;
        for (const g of gaps) {
          let d = Math.abs(((a - g + Math.PI) % TAU + TAU) % TAU - Math.PI);
          if (d < 0.34) blocked = true;
        }
        if (blocked) continue;
        _q.setFromEuler(new THREE.Euler(0, -a, 0));
        _m.compose(new THREE.Vector3(s.x + Math.cos(a) * railR, y + 0.46, s.z + Math.sin(a) * railR), _q, _s.set(0.08, 0.95, 0.08));
        postMats.push(_m.clone());
      }
    }

    // Bandeiras vermelhas do Comando nos decks.
    if (s.command) {
      for (const k of [1, 3, 5]) {
        const a = s.a0 + Math.PI * 0.9 + k * 0.35;
        const px = s.x + Math.cos(a) * (s.deckR - 0.7);
        const pz = s.z + Math.sin(a) * (s.deckR - 0.7);
        const py = s.deckYs[k - 1];
        const poleTop = py + 3.4;
        put(scene, new THREE.CylinderGeometry(0.05, 0.07, 3.4, 5), MAT.woodDark, px, py + 1.7, pz);
        const banner = put(scene, new THREE.PlaneGeometry(0.85, 1.05), MAT.cloth, px + 0.43, poleTop - 0.75, pz, 0, 0.4, 0.06);
        banner.userData.banner = true;
      }
    }

    // Escuridão do tronco recebe uma faixa de luz quente extra no comando.
    if (s.command) {
      const l = new THREE.PointLight(0xffa85a, 10, 13, 2);
      l.position.set(s.x, s.deckYs[2] + 2.3, s.z + 4.6);
      scene.add(l);
      flickerLights.push({ light: l, base: 10, phase: 1.7 });
    }

    // Colisor do tronco (aproxima a base; a copa fica por cima).
    world.colliders.push({ x: s.x, z: s.z, r: s.baseR * 1.02, y0: s.baseY - 2, y1: s.trunkTop + 2 });

    // Superfície da escada em hélice.
    surfaceList.push({
      kind: 'helix', x: s.x, z: s.z, r: s.stairR, halfWidth: s.halfWidth + 0.08,
      a0: s.a0, dir: 1, stepsPerTurn: STEPS_PER_TURN, stepRise: STEP_RISE, turns: s.turns, y0: s.y0,
    });
    // Superfícies dos decks. rimGaps: ângulos com vão no guarda-corpo
    // (escada, pontes, mirantes) — nesses vãos o rail invisível abre.
    for (let k = 0; k < s.deckYs.length; k++) {
      surfaceList.push({ kind: 'circle', x: s.x, z: s.z, r: s.deckR, y: s.deckYs[k], rimGaps: s.rimGaps[k + 1].slice(), rimGapHalf: 0.28 });
    }

    const tree = { ...s, topY: s.topY, a0: s.a0, y0: s.y0, deckYs: s.deckYs };
    trees.push(tree);
    return tree;
  }

  // Corrimão de deck: tubo em arco no plano horizontal.
  function addRailingArc(parent, cx, y, cz, r, from, to, a0, k, turns) {
    const pts = [];
    const n = Math.max(2, Math.ceil((to - from) / 0.22));
    for (let i = 0; i <= n; i++) {
      const a = from + (to - from) * (i / n);
      pts.push(new THREE.Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r));
    }
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    put(parent, new THREE.TubeGeometry(curve, Math.max(8, n), 0.05, 4, false), MAT.woodDark);
  }

  for (const s of TREE_SPECS) buildGiantTree(s);

  // ---- Construções do Comando -------------------------------------------
  // Palisadas, torres de vigia e arcos de madeira nos decks do centro.
  function buildCommandDetails(s) {
    // Pares de torres de vigia em dois patamares.
    for (const [k, ang] of [[2, s.a0 + 2.3], [4, s.a0 - 2.0]]) {
      const y = s.deckYs[k];
      const r = s.deckR - 1.15;
      const bx = s.x + Math.cos(ang) * r, bz = s.z + Math.sin(ang) * r;
      // base: plataforma quadrada suspensa
      put(scene, new THREE.BoxGeometry(1.9, 0.18, 1.9), MAT.woodDark, bx, y + 2.25, bz, 0, -ang, 0);
      for (const [ox, oz] of [[-0.77, -0.77], [0.77, -0.77], [-0.77, 0.77], [0.77, 0.77]]) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const wx = bx + ox * ca - oz * sa;
        const wz = bz + ox * sa + oz * ca;
        put(scene, new THREE.BoxGeometry(0.16, 2.25, 0.16), MAT.woodDark, wx, y + 1.12, wz);
      }
      put(scene, new THREE.ConeGeometry(1.55, 1.05, 4), MAT.roof, bx, y + 3.15, bz, 0, Math.PI / 4 - ang, 0);
      // flechas e escudo (defesas)
      put(scene, new THREE.BoxGeometry(0.8, 0.08, 0.08), MAT.iron, bx + 0.6, y + 2.55, bz, 0, 0.5, 0.5);
      put(scene, new THREE.CylinderGeometry(0.25, 0.25, 0.08, 8), MAT.clothDark, bx - 0.5, y + 2.55, bz, Math.PI / 2, 0, 0.2);
      // escadinha de serviço até a guarita (funcional com E)
      const la = new THREE.Vector3(bx - Math.cos(ang) * 1.06, y, bz - Math.sin(ang) * 1.06);
      const lb = new THREE.Vector3(bx - Math.cos(ang) * 0.96, y + 2.28, bz - Math.sin(ang) * 0.96);
      addLadder(scene, la, lb, 0.42);
      surfaceList.push({ kind: 'circle', x: bx, z: bz, r: 1.05, y: y + 2.34 });
      ladders.push({ ax: la.x, az: la.z, ay: y, bx: lb.x, bz: lb.z, by: y + 2.34 });
    }

    // Cerca/palisada em trechos dos decks (sem colisão, só leitura visual).
    for (const k of [2, 4]) {
      const y = s.deckYs[k - 1];
      for (let i = 0; i < 16; i++) {
        const a = i * TAU / 16 + 0.12;
        let blocked = false;
        for (const g of s.gaps[k]) {
          const d = Math.abs(((a - g + Math.PI) % TAU + TAU) % TAU - Math.PI);
          if (d < 0.36) blocked = true;
        }
        if (blocked) continue;
        const rr = s.deckR - 0.48;
        const px = s.x + Math.cos(a) * rr, pz = s.z + Math.sin(a) * rr;
        put(scene, new THREE.CylinderGeometry(0.04, 0.1, 0.95, 4), MAT.woodDark, px, y + 0.45, pz, 0, a, 0.08);
      }
    }

    // Posto de comando no deck do topo: pavilhão aberto com mesa de guerra,
    // mapa, baús, estandarte e telhado de quatro águas. É o coração da base.
    {
      const y = s.topY;
      const pa = s.a0 + 2.25;
      const pr = s.deckR - 1.55;
      const cx = s.x + Math.cos(pa) * pr, cz = s.z + Math.sin(pa) * pr;
      const half = 1.05, ph = 2.35;
      for (const [ox, oz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
        put(scene, new THREE.CylinderGeometry(0.09, 0.13, ph, 5), MAT.woodDark, cx + ox, y + ph / 2, cz + oz);
        world.colliders.push({ x: cx + ox, z: cz + oz, r: 0.12, y0: y - 0.2, y1: y + ph + 1.2 });
      }
      put(scene, new THREE.ConeGeometry(1.85, 1.0, 4), MAT.clothDark, cx, y + ph + 0.5, cz, 0, Math.PI / 4 - pa, 0);
      put(scene, new THREE.BoxGeometry(2.4, 0.8, 0.08), MAT.clothDark, cx - Math.cos(pa) * 0.9, y + 1.85, cz - Math.sin(pa) * 0.9, 0, -pa + Math.PI / 2, 0);
      // mesa de guerra e mapa
      put(scene, new THREE.BoxGeometry(1.25, 0.09, 0.8), MAT.woodLight, cx, y + 0.78, cz);
      for (const [ox, oz] of [[-0.52, -0.3], [0.52, -0.3], [-0.52, 0.3], [0.52, 0.3]]) {
        put(scene, new THREE.BoxGeometry(0.07, 0.74, 0.07), MAT.woodDark, cx + ox, y + 0.37, cz + oz);
      }
      put(scene, new THREE.BoxGeometry(0.7, 0.025, 0.44), MAT.cream, cx, y + 0.84, cz, 0, 0.3, 0);
      // grandes baús de flechas e munição
      put(scene, new THREE.BoxGeometry(0.55, 0.42, 0.42), MAT.woodDark, cx - 0.85, y + 0.22, cz + 0.85);
      put(scene, new THREE.BoxGeometry(0.58, 0.07, 0.44), MAT.iron, cx - 0.85, y + 0.4, cz + 0.85);
      put(scene, new THREE.BoxGeometry(0.43, 0.3, 0.3), MAT.woodDark, cx + 0.9, y + 0.16, cz + 0.76);
    }
  }
  buildCommandDetails(central);

  // ---- Ferramentas das casas ---------------------------------------------
  const houseColliderR = 0.1;

  function toWorld(spec, u, v) {
    const c = Math.cos(spec.rot || 0), sn = Math.sin(spec.rot || 0);
    return [spec.x + u * c + v * sn, spec.z - u * sn + v * c];
  }

  function addWallColliders(spec, u1, v1, u2, v2) {
    const [ax, az] = toWorld(spec, u1, v1);
    const [bx, bz] = toWorld(spec, u2, v2);
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / 0.2));
    const y0 = (spec.floorY ?? 0) - 1.5;
    const y1 = (spec.floorY ?? 0) + (spec.wh ?? 2.45) + 0.8;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      world.colliders.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, r: houseColliderR, y0, y1 });
    }
  }

  // Constrói uma cabana de madeira; o piso fica na altura floorY. Se
  // addFloorSurface for true, cria uma superfície retangular caminhável.
  function buildCabin(spec) {
    const { x, z, rot = 0, floorY, w = 3.5, d = 3.5, wh = 2.45, addFloorSurface = true } = spec;
    const g = new THREE.Group();
    g.position.set(x, floorY, z);
    g.rotation.y = rot;
    scene.add(g);

    const doorW = 1.36, doorH = 2.12;
    const t = 0.16;
    // piso / fundação
    put(g, new THREE.BoxGeometry(w + 0.16, 0.16, d + 0.16), MAT.woodDark, 0, -0.08, 0);
    for (const [ox, oz] of [[-w / 2 + 0.1, -d / 2 + 0.1], [w / 2 - 0.1, -d / 2 + 0.1], [-w / 2 + 0.1, d / 2 - 0.1], [w / 2 - 0.1, d / 2 - 0.1]]) {
      put(g, new THREE.BoxGeometry(0.22, 0.65, 0.22), MAT.woodDark, ox, -0.45, oz);
    }
    if (addFloorSurface) {
      surfaceList.push({ kind: 'rect', x, z, hw: w / 2 + 0.1, hd: d / 2 + 0.1, rot, y: floorY });
    }

    // paredes de madeira (frente = -z, com porta)
    put(g, new THREE.BoxGeometry(w, wh, t), MAT.wood, 0, wh / 2, d / 2);
    put(g, new THREE.BoxGeometry(t, wh, d), MAT.wood, -w / 2, wh / 2, 0);
    put(g, new THREE.BoxGeometry(t, wh, d), MAT.wood, w / 2, wh / 2, 0);
    const segW = (w - doorW) / 2;
    put(g, new THREE.BoxGeometry(segW, wh, t), MAT.wood, -(doorW / 2 + segW / 2), wh / 2, -d / 2);
    put(g, new THREE.BoxGeometry(segW, wh, t), MAT.wood, (doorW / 2 + segW / 2), wh / 2, -d / 2);
    put(g, new THREE.BoxGeometry(doorW, wh - doorH, t), MAT.wood, 0, doorH + (wh - doorH) / 2, -d / 2);
    // batentes
    put(g, new THREE.BoxGeometry(0.09, doorH, 0.25), MAT.woodDark, -doorW / 2 - 0.04, doorH / 2, -d / 2);
    put(g, new THREE.BoxGeometry(0.09, doorH, 0.25), MAT.woodDark, doorW / 2 + 0.04, doorH / 2, -d / 2);
    put(g, new THREE.BoxGeometry(doorW + 0.22, 0.11, 0.27), MAT.woodDark, 0, doorH + 0.055, -d / 2);
    // porta entreaberta para fora
    const door = new THREE.Group();
    door.position.set(-doorW / 2, 0, -d / 2 - 0.09);
    door.rotation.y = -0.95;
    g.add(door);
    put(door, new THREE.BoxGeometry(doorW * 0.93, doorH - 0.14, 0.07), MAT.woodDark, doorW * 0.46, (doorH - 0.14) / 2, 0);
    put(door, new THREE.BoxGeometry(0.08, 0.08, 0.110), MAT.iron, doorW * 0.82, 1.1, 0);

    // telhado em pirâmide de quatro águas
    const roofR = Math.max(w, d) * 0.79;
    put(g, new THREE.ConeGeometry(roofR, 1.5, 4), MAT.roof, 0, wh + 0.72, 0, 0, Math.PI / 4, 0);
    put(g, new THREE.ConeGeometry(0.09, 0.5, 4), MAT.woodDark, 0, wh + 1.68, 0);

    // janelas quentes (fachada de madeira)
    const winMat = MAT.windowLight;
    for (const side of [-1, 1]) {
      put(g, new THREE.BoxGeometry(0.04, 0.5, 0.62), winMat, side * (w / 2 + 0.045), 1.5, -0.05, 0, 0, 0, false);
      put(g, new THREE.BoxGeometry(0.055, 0.64, 0.08), MAT.woodDark, side * (w / 2 + 0.05), 1.5, -0.37);
      put(g, new THREE.BoxGeometry(0.055, 0.64, 0.08), MAT.woodDark, side * (w / 2 + 0.05), 1.5, 0.27);
    }
    put(g, new THREE.BoxGeometry(0.62, 0.5, 0.04), winMat, 0.72, 1.62, d / 2 + 0.045, 0, 0, 0, false);
    put(g, new THREE.BoxGeometry(0.7, 0.66, 0.06), MAT.woodDark, 0.72, 1.62, d / 2 + 0.04);

    // mobília interna: cama, mesa, banco, baú, prateleira e tapete
    // cama
    put(g, new THREE.BoxGeometry(1.0, 0.27, 1.55), MAT.woodDark, -w / 2 + 0.64, 0.19, 0.52);
    put(g, new THREE.BoxGeometry(0.88, 0.14, 1.35), MAT.cream, -w / 2 + 0.64, 0.4, 0.52);
    put(g, new THREE.BoxGeometry(0.78, 0.1, 0.38), MAT.cream, -w / 2 + 0.64, 0.52, 1.08);
    put(g, new THREE.BoxGeometry(1.0, 0.1, 0.38), MAT.cloth, -w / 2 + 0.64, 0.37, 0.08);
    // mesa
    put(g, new THREE.BoxGeometry(0.95, 0.08, 0.58), MAT.woodLight, w / 2 - 0.66, 0.7, 0.64);
    for (const [ox, oz] of [[-0.38, -0.2], [0.38, -0.2], [-0.38, 0.2], [0.38, 0.2]]) {
      put(g, new THREE.BoxGeometry(0.07, 0.68, 0.07), MAT.woodDark, w / 2 - 0.66 + ox, 0.34, 0.64 + oz);
    }
    put(g, new THREE.BoxGeometry(0.075, 0.045, 0.075), MAT.cream, w / 2 - 0.77, 0.775, 0.62);
    put(g, new THREE.BoxGeometry(0.1, 0.1, 0.1), MAT.iron, w / 2 - 0.52, 0.8, 0.66);
    // banco
    put(g, new THREE.BoxGeometry(0.85, 0.08, 0.25), MAT.wood, w / 2 - 0.64, 0.38, 0.06);
    put(g, new THREE.BoxGeometry(0.07, 0.38, 0.07), MAT.woodDark, w / 2 - 0.95, 0.19, 0.06);
    put(g, new THREE.BoxGeometry(0.07, 0.38, 0.07), MAT.woodDark, w / 2 - 0.35, 0.19, 0.06);
    // baú e prateleira
    put(g, new THREE.BoxGeometry(0.55, 0.48, 0.42), MAT.woodDark, -w / 2 + 0.48, 0.24, d / 2 - 0.46);
    put(g, new THREE.BoxGeometry(0.57, 0.07, 0.44), MAT.iron, -w / 2 + 0.48, 0.38, d / 2 - 0.46);
    put(g, new THREE.BoxGeometry(0.92, 0.08, 0.28), MAT.woodLight, 0.7, 1.62, d / 2 - 0.28);
    put(g, new THREE.BoxGeometry(0.1, 0.26, 0.1), MAT.cream, 0.32, 1.74, d / 2 - 0.28);
    put(g, new THREE.BoxGeometry(0.18, 0.25, 0.12), MAT.iron, 0.92, 1.79, d / 2 - 0.28);
    // tapete
    put(g, new THREE.PlaneGeometry(1.25, 1.7), MAT.clothDark, 0.15, 0.012, 0.18, -Math.PI / 2, 0, 0, false);

    // lanterna suspensa
    put(g, new THREE.CylinderGeometry(0.012, 0.012, 0.48, 4), MAT.iron, 0, wh - 0.25, 0.05);
    put(g, new THREE.OctahedronGeometry(0.115, 0), MAT.flame, 0, wh - 0.5, 0.05, 0, 0, 0, false);
    if (spec.light !== false) {
      const l = new THREE.PointLight(0xffb45a, 9, 6.2, 2);
      l.position.set(x, floorY + wh - 0.55, z);
      scene.add(l);
      flickerLights.push({ light: l, base: 9, phase: x * 0.7 + z * 0.4 });
    }

    // colisores das paredes (porta fica livre: ~1,36 m de vão)
    addWallColliders(spec, -w / 2, d / 2, w / 2, d / 2);
    addWallColliders(spec, -w / 2, -d / 2, -w / 2, d / 2);
    addWallColliders(spec, w / 2, -d / 2, w / 2, d / 2);
    addWallColliders(spec, -w / 2, -d / 2, -doorW / 2, -d / 2);
    addWallColliders(spec, doorW / 2, -d / 2, w / 2, -d / 2);

    // Ponto do monte de flechas (no chão, à direita de quem entra).
    const [cx, cz] = toWorld(spec, 0.55, 0.07);
    const cache = spec.cache ? { x: cx, y: floorY + 0.08, z: cz, amount: spec.cache } : null;
    if (cache) arrowCaches.push(cache);

    const house = { spec, group: g, floorY, cache };
    houses.push(house);
    return house;
  }

  // ---- Procura de lugar limpo para as casas ------------------------------
  function findOpenSpot(ax, az, searchR, minClear, rng) {
    let best = null;
    for (let i = 0; i < 420; i++) {
      const rr = Math.sqrt(rng()) * searchR;
      const a = rng() * TAU;
      const x = ax + Math.cos(a) * rr, z = az + Math.sin(a) * rr;
      if (Math.hypot(x, z) > PLAY_RADIUS - 7) continue;
      if (Math.hypot(x - WATER.x, z - WATER.z) < WATER.radius + 4) continue;
      if (distanceToPaths(x, z) < 1.4) continue;
      if (world.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + minClear)) continue;
      let hmin = Infinity, hmax = -Infinity;
      for (const [ox, oz] of [[0, 0], [2, 2], [-2, 2], [2, -2], [-2, -2]]) {
        const h = terrainHeight(x + ox, z + oz);
        hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
      }
      if (hmax - hmin > 0.8) continue;
      best = { x, z, floorY: hmax + 0.07 };
      break;
    }
    return best;
  }

  // ---- Casas no chão ------------------------------------------------------
  const groundAnchors = [
    [7, 31], [-17, 16], [24, -19], [-8, -21],
  ];
  let hseed = 811;
  groundAnchors.forEach(([ax, az], i) => {
    const rng = mulberry32(++hseed * 197);
    const spot = findOpenSpot(ax, az, 9.5, 3.0, rng);
    if (!spot) { console.warn('[vertical] sem lugar limpo para cabana', i); return; }
    // limpa capim/arbustos sob a cabana e deixa a trilha de terra livre
    clearInstances([world.grass, world.bushes], spot.x, spot.z, 3.1);
    // porta virada para a clareira inicial (sul do mapa)
    const rot = Math.atan2(spot.x, spot.z - 38);
    const spec = {
      x: spot.x, z: spot.z, rot, floorY: spot.floorY,
      cache: i < 4 ? 4 : 0,
      // uma cabana habitada (guarda ancorado na porta); as outras estão vazias
      occupied: i === 2,
    };
    const house = buildCabin(spec);
    houses.push; // no-op para manter o objeto house referenciado
    if (spec.occupied) {
      const [ix, iz] = toWorld(spec, 0.15, -0.2);
      enemySpawns.push({
        x: ix, z: iz, y: spot.floorY, anchored: true, level: 1, yaw: rot + Math.PI,
        type: 'house', house: 'ground', name: 'Guarda do Comando',
      });
    }
  });

  // ---- Mirantes e pontes --------------------------------------------------
  function addBridgeSurface(ax, az, ay, bx, bz, by, halfW, opts = {}) {
    surfaceList.push({ kind: 'bridge', ax, az, bx, bz, yA: ay, yB: by, halfW });
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(3, Math.ceil(len / 0.48));
    const yaw = Math.atan2(bx - ax, bz - az);
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.5) / n;
      const px = ax + (bx - ax) * t0, pz = az + (bz - az) * t0;
      const py = ay + (by - ay) * t0;
      _q.setFromEuler(new THREE.Euler(0, yaw, 0));
      _m.compose(new THREE.Vector3(px, py - 0.065, pz), _q, _s.set(halfW * 2, 0.13, len / n * 0.94));
      bridgeMats.push(_m.clone());
    }
    // cordas/postes laterais simples
    const side = halfW - 0.08;
    const nx = Math.cos(yaw), nz = -Math.sin(yaw); // perpendicular
    for (const sign of [-1, 1]) {
      for (let i = 0; i <= Math.floor(len / 2.5); i++) {
        const t = i / Math.max(1, Math.floor(len / 2.5));
        const px = ax + (bx - ax) * t + nx * side * sign;
        const pz = az + (bz - az) * t + nz * side * sign;
        const py = ay + (by - ay) * t;
        put(scene, new THREE.CylinderGeometry(0.04, 0.05, 0.95, 4), MAT.woodDark, px, py + 0.48, pz);
      }
      const pts = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const px = ax + (bx - ax) * t + nx * side * sign;
        const pz = az + (bz - az) * t + nz * side * sign;
        const py = ay + (by - ay) * t + 0.92 - Math.sin(Math.PI * t) * (opts.ropeSag ?? 0.2);
        pts.push(new THREE.Vector3(px, py, pz));
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      put(scene, new THREE.TubeGeometry(curve, 12, 0.035, 4, false), MAT.woodDark, 0, 0, 0, 0, 0, 0, false);
    }
    return len;
  }

  function addLookout(l) {
    const s = byId[l.tree];
    const y = s.deckYs[l.level - 1];
    const a = l.angle;
    const ax = s.x + Math.cos(a) * (s.deckR - 0.04);
    const az = s.z + Math.sin(a) * (s.deckR - 0.04);
    const bx = s.x + Math.cos(a) * (s.deckR + l.radius + 0.25);
    const bz = s.z + Math.sin(a) * (s.deckR + l.radius + 0.25);
    addBridgeSurface(ax, az, y, bx, bz, y, 0.82, { ropeSag: 0.13 });
    surfaceList.push({ kind: 'circle', x: bx, z: bz, r: l.radius, y });
    const deck = put(scene, new THREE.CylinderGeometry(l.radius, l.radius * 0.94, 0.24, 14), MAT.wood, bx, y - 0.12, bz);
    deck.receiveShadow = true;
    // pequeno corrimão em arco + 4 postes
    for (let i = 0; i < 12; i++) {
      const pa = (i / 12) * TAU;
      const px = bx + Math.cos(pa) * (l.radius - 0.15), pz = bz + Math.sin(pa) * (l.radius - 0.15);
      put(scene, new THREE.CylinderGeometry(0.04, 0.05, 0.9, 4), MAT.woodDark, px, y + 0.45, pz);
    }
    const ring = put(scene, new THREE.TorusGeometry(l.radius - 0.15, 0.05, 4, 20), MAT.woodDark, bx, y + 0.9, bz, Math.PI / 2, 0, 0);
    ring.castShadow = false;
    // um banco ou lanterna
    const benchAng = a + Math.PI * 0.72;
    put(scene, new THREE.BoxGeometry(0.85, 0.09, 0.27), MAT.woodLight, bx + Math.cos(benchAng) * 0.55, y + 0.3, bz + Math.sin(benchAng) * 0.55, 0, -benchAng, 0);
    const lx = bx + Math.cos(a) * 0.45, lz = bz + Math.sin(a) * 0.45;
    put(scene, new THREE.CylinderGeometry(0.03, 0.05, 1.35, 5), MAT.woodDark, lx, y + 0.67, lz);
    put(scene, new THREE.OctahedronGeometry(0.13, 0), MAT.flame, lx, y + 1.35, lz, 0, 0, 0, false);
    l.x = bx; l.z = bz; l.y = y;
    return l;
  }
  for (const l of lookouts) addLookout(l);

  // Ponte suspensa entre o 3º deck do Comando e o topo da árvore leste.
  {
    const lvl = 3, y1 = central.deckYs[lvl - 1], y2 = east.deckYs[lvl - 1];
    const ang = bridgeCD;
    const ax = central.x + Math.cos(ang) * central.deckR;
    const az = central.z + Math.sin(ang) * central.deckR;
    const bx = east.x - Math.cos(ang) * east.deckR;
    const bz = east.z - Math.sin(ang) * east.deckR;
    addBridgeSurface(ax, az, y1, bx, bz, y2, 1.0, { ropeSag: 0.38 });
  }

  // ---- Casa da árvore (Casas suspensas) -----------------------------------
  // Duas cabanas em mirantes maiores: uma na árvore noroeste, uma na sudeste.
  function buildTreehouse(treeId, cabinSpec) {
    const t = byId[treeId];
    // usa o mirante grande do topo dessa árvore como alicerce
    const l = lookouts.find((q) => q.tree === treeId && q.label === 'treehouseSite');
    const y = l.y;
    // redefine o raio visual e de colisão para caber uma cabana
    const bx = l.x, bz = l.z;
    // segundo disco maior para o alicerce
    put(scene, new THREE.CylinderGeometry(2.75, 2.6, 0.26, 18), MAT.wood, bx, y - 0.118, bz);
    surfaceList.push({ kind: 'circle', x: bx, z: bz, r: 2.75, y });
    const rot = Math.atan2(t.x - bx, t.z - bz) + Math.PI; // porta voltada para a escada/árvore
    const spec = { x: bx, z: bz, rot, floorY: y, w: 2.85, d: 2.85, wh: 2.35, addFloorSurface: false, ...cabinSpec };
    // mobília fica um pouco mais apertada, mas cabe
    const h = buildCabin(spec);
    // anel de fixação
    put(scene, new THREE.TorusGeometry(2.7, 0.07, 4, 20), MAT.woodDark, bx, y + 0.8, bz, Math.PI / 2, 0, 0);
    return h;
  }
  // As árvores NW e SE recebem cabana no deck do topo; o mirante do topo
  // vira o alicerce (deixamos o mirante original como varanda).
  const nwHouse = buildTreehouse('nw', { cache: 4, occupied: true });
  const seHouse = buildTreehouse('se', { cache: 4, occupied: true });

  // ---- Inclusão dos inimigos nos decks ------------------------------------
  function addEnemy(treeId, level, angleOffset, opts = {}) {
    const t = byId[treeId];
    const y = t.deckYs[level - 1];
    const a = t.a0 + angleOffset;
    const r = t.deckR - 1.45;
    enemySpawns.push({
      x: t.x + Math.cos(a) * r, z: t.z + Math.sin(a) * r, y,
      anchored: true, level, yaw: Math.PI / 2 - a, type: 'tree',
      name: opts.name || 'Arqueiro da copa',
    });
  }
  addEnemy('central', 1, 2.25);
  addEnemy('central', 2, -1.7);
  addEnemy('central', 3, 2.2);
  addEnemy('central', 4, 1.9, { name: 'Guarda do posto' });
  addEnemy('central', 4, -2.25, { name: 'Guarda do posto' });
  addEnemy('central', 5, -1.9, { name: 'Capitão da Árvore' });
  addEnemy('east', 2, 1.8);
  addEnemy('east', 3, -1.65);
  addEnemy('sw', 2, 2.0);
  addEnemy('sw', 3, -2.1);
  // NW e SE têm um guarda no deck de baixo + um ocupante dentro da casa.
  addEnemy('nw', 2, 1.85);
  addEnemy('se', 2, 1.9);
  // posições dos ocupantes das casas da árvore (calculadas do centro da cabana)
  for (const [treeId, house] of [['nw', nwHouse], ['se', seHouse]]) {
    const spec = house.spec;
    const [ix, iz] = toWorld(spec, 0.1, -0.25);
    enemySpawns.push({
      x: ix, z: iz, y: house.floorY, anchored: true, level: 2, yaw: spec.rot + Math.PI,
      type: 'house', house: 'tree', name: 'Morador armado',
    });
  }
  // (central tem 6, satélites 2 cada, 1 cabana do chão ocupada = 21 no total)

  // ---- Rampa do planador -------------------------------------------------
  // O mirante do topo central (l.angle) ganha uma extensão de lançamento.
  let gliderDeck = lookouts.find((l) => l.label === 'glider');
  const launchAngle = gliderDeck.angle;
  const topY = central.topY;
  const launchR = central.deckR + gliderDeck.radius + 1.15;
  const lx = central.x + Math.cos(launchAngle) * launchR;
  const lz = central.z + Math.sin(launchAngle) * launchR;
  surfaceList.push({ kind: 'circle', x: lx, z: lz, r: 1.45, y: topY });
  put(scene, new THREE.CylinderGeometry(1.45, 1.3, 0.24, 14), MAT.woodDark, lx, topY - 0.12, lz);
  put(scene, new THREE.BoxGeometry(3.6, 0.13, 1.4), MAT.wood, central.x + Math.cos(launchAngle) * (central.deckR + 1.2), topY - 0.065, central.z + Math.sin(launchAngle) * (central.deckR + 1.2), 0, -launchAngle, 0);
  surfaceList.push({
    kind: 'bridge',
    ax: central.x + Math.cos(launchAngle) * central.deckR,
    az: central.z + Math.sin(launchAngle) * central.deckR,
    bx: lx, bz: lz, yA: topY, yB: topY, halfW: 0.92,
  });
  for (let i = 0; i < 6; i++) {
    const pa = (i / 6) * TAU;
    put(scene, new THREE.CylinderGeometry(0.045, 0.055, 0.85, 4), MAT.woodDark, lx + Math.cos(pa) * 1.3, topY + 0.42, lz + Math.sin(pa) * 1.3);
  }

  // Modelo do planador: asa delta de pano com armação de madeira.
  function makeGlider() {
    const g = new THREE.Group();
    const wingGeo = new THREE.BufferGeometry();
    const pts = [
      0, 0, 1.35, -2.15, 0.22, -0.75, 0, 0, -1.15,
      0, 0, 1.35, 0, 0, -1.15, 2.15, 0.22, -0.75,
    ];
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    wingGeo.computeVertexNormals();
    put(g, wingGeo, MAT.cloth, 0, 0, 0);
    // nervuras/mastro
    for (const x of [-1, 1]) {
      beam(g, new THREE.Vector3(0, 0, 1.35), new THREE.Vector3(x * 2.15, 0.22, -0.75), 0.035, 0.045, MAT.woodDark, 5);
    }
    beam(g, new THREE.Vector3(0, 0, 1.35), new THREE.Vector3(0, 0, -1.15), 0.055, 0.06, MAT.woodDark, 5);
    // barra de comando e tirantes
    beam(g, new THREE.Vector3(-0.62, -1.04, 0.0), new THREE.Vector3(0.62, -1.04, 0.0), 0.04, 0.04, MAT.woodDark, 5);
    beam(g, new THREE.Vector3(-0.36, 0.0, 0.1), new THREE.Vector3(-0.55, -1.04, 0.0), 0.018, 0.018, MAT.cream, 4);
    beam(g, new THREE.Vector3(0.36, 0.0, 0.1), new THREE.Vector3(0.55, -1.04, 0.0), 0.018, 0.018, MAT.cream, 4);
    // faixa/fita
    put(g, new THREE.PlaneGeometry(0.26, 0.7), MAT.clothDark, 0.55, 0.22, -0.28, 0.3, 0.4, 0.25);
    return g;
  }
  const launchYaw = Math.PI / 2 - launchAngle; // convenção de yaw do jogador/câmera
  const gliderGroup = makeGlider();
  gliderGroup.position.set(lx, topY + 1.9, lz);
  gliderGroup.rotation.y = launchYaw;
  scene.add(gliderGroup);
  const glider = {
    group: gliderGroup, dock: { x: lx, y: topY, z: lz, yaw: launchYaw }, topY,
    launchAngle, launchYaw, radius: 1.45, available: true, reset() {
      this.available = true;
      gliderGroup.visible = true;
      gliderGroup.position.set(lx, topY + 1.9, lz);
      gliderGroup.rotation.set(0, launchYaw, 0);
      gliderGroup.scale.set(1, 1, 1);
    },
  };

  // Placa de madeira no topo: sinaliza o planador (desenho geométrico, sem texto).
  put(scene, new THREE.BoxGeometry(0.9, 0.08, 0.14), MAT.cream, lx - 0.5, topY + 2.5, lz + 0.6, 0, launchAngle, 0.1);

  // ---- Instanciados finais ------------------------------------------------
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  if (stepMats.length) {
    const im = new THREE.InstancedMesh(unitBox, MAT.wood, stepMats.length);
    for (let i = 0; i < stepMats.length; i++) { im.setMatrixAt(i, stepMats[i]); im.setColorAt(i, new THREE.Color(stepCols[i])); }
    im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    scene.add(im);
  }
  if (postMats.length) {
    const im = new THREE.InstancedMesh(unitBox, MAT.woodDark, postMats.length);
    for (let i = 0; i < postMats.length; i++) im.setMatrixAt(i, postMats[i]);
    im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  }
  if (bridgeMats.length) {
    const im = new THREE.InstancedMesh(unitBox, MAT.woodLight, bridgeMats.length);
    for (let i = 0; i < bridgeMats.length; i++) { im.setMatrixAt(i, bridgeMats[i]); im.setColorAt(i, new THREE.Color(i % 2 ? 0xf0dfc4 : 0xe0caa8)); }
    im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    scene.add(im);
  }
  if (leafMats.length) {
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const im = new THREE.InstancedMesh(leafGeo, MAT.leaf, leafMats.length);
    for (let i = 0; i < leafMats.length; i++) { im.setMatrixAt(i, leafMats[i]); im.setColorAt(i, new THREE.Color(leafCols[i])); }
    im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    scene.add(im);
  }

  // ---- Pontos extra de flechas em cima de alguns decks -------------------
  // (os 4 montes principais ficam dentro das casas; aqui é só um reforço
  // visual para que o topo do Comando tenha um prêmio antes do planador)

  // ---- API ---------------------------------------------------------------
  function resetForNewRun() {
    glider.reset();
  }

  function updateWorld(dt, time) {
    for (const f of flickerLights) {
      f.light.intensity = f.base * (0.84 + Math.sin(time * 5.3 + f.phase) * 0.08 + Math.sin(time * 9.1 + f.phase * 2) * 0.09);
    }
  }

  return {
    surfaces: surfaceList,
    enemySpawns,
    arrowCaches,
    houses,
    trees,
    lookouts,
    ladders,
    glider,
    reset: resetForNewRun,
    update(dt, time) { updateWorld(dt, time); },
  };
}
