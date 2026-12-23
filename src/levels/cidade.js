// Cidade principal — mapa jogável único por enquanto (os outros mapas ficam
// guardados nos arquivos, sem uso). Cidade grande ~96x96 m inspirada na
// referência: noite azul-arroxeada, paralelepípedo úmido, casas enxaimel
// tortas com janelas/lampiões laranja, névoa azul-violeta, interiores
// entríveis, telhados/varandas/pontes/torre sineira e ~30 arqueiros.
import * as THREE from 'three';
import { createLevelRuntime } from './level-runtime.js';
import { Archer } from '../enemy.js';
import { enemies } from '../state.js';
import { mulberry32, clamp } from '../config.js';
import {
  makeCobbleTexture, makeWetRoughnessTexture, makeWallTexture, makeWoodTexture,
  makeTimberTexture, makeRoofTexture, makeSkyTexture,
} from './textures.js';

const SIZE = 96;
const HALF = SIZE / 2;
const FLOOR_H = 3.1;

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,240,210,1)');
  grad.addColorStop(0.3, 'rgba(255,190,100,0.85)');
  grad.addColorStop(0.65, 'rgba(255,150,60,0.25)');
  grad.addColorStop(1, 'rgba(255,140,50,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCidadeLevel() {
  const rng = mulberry32(0xc1dade);
  const group = new THREE.Group();
  group.name = 'cidade-principal';
  const colliders = [];
  const surfaces = [];
  const pointLights = [];
  const lampGlows = [];
  const windowLitMats = [];

  // ---- Materiais/geometrias compartilhados (performance) -----------------
  const cobbleTex = makeCobbleTexture(0xc001); cobbleTex.repeat.set(30, 30);
  const wetTex = makeWetRoughnessTexture(0xc002); wetTex.repeat.set(9, 9);
  const stoneTex = makeWallTexture(0xc003); stoneTex.repeat.set(2, 1);
  const woodTex = makeWoodTexture(0xc004);
  const roofTex = makeRoofTexture(0xc005); roofTex.repeat.set(3, 2);
  const timberTexA = makeTimberTexture(0xc006, '#6d72ac', '#2c2440');
  const timberTexB = makeTimberTexture(0xc007, '#5d639e', '#33264a');
  const timberTexC = makeTimberTexture(0xc008, '#7a76b4', '#2a2142');

  const M = {
    ground: new THREE.MeshStandardMaterial({
      color: 0xaeb4dc, map: cobbleTex, roughnessMap: wetTex, roughness: 1,
      metalness: 0.08, bumpMap: cobbleTex, bumpScale: 0.5,
    }),
    plaza: new THREE.MeshStandardMaterial({ color: 0x8f96c4, map: cobbleTex, roughness: 0.55, metalness: 0.1 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xb4b0d8, map: stoneTex, roughness: 0.92, bumpMap: stoneTex, bumpScale: 0.35 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x7d7fb2, map: stoneTex, roughness: 0.95 }),
    timberA: new THREE.MeshStandardMaterial({ color: 0xc2c6ea, map: timberTexA, roughness: 0.9 }),
    timberB: new THREE.MeshStandardMaterial({ color: 0xb0b6e2, map: timberTexB, roughness: 0.9 }),
    timberC: new THREE.MeshStandardMaterial({ color: 0xcdc2e8, map: timberTexC, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xa8a4d4, map: roofTex, roughness: 0.8, metalness: 0.05 }),
    wood: new THREE.MeshStandardMaterial({ color: 0xbfaeC4, map: woodTex, roughness: 0.88 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x6b5a78, map: woodTex, roughness: 0.95 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x343650, roughness: 0.55, metalness: 0.55 }),
    silhouette: new THREE.MeshBasicMaterial({ color: 0x232452, fog: true }),
    silhouette2: new THREE.MeshBasicMaterial({ color: 0x2d2c5e, fog: true }),
    windowLit: new THREE.MeshBasicMaterial({ color: 0xff9a45 }),
    windowDark: new THREE.MeshStandardMaterial({ color: 0x1d2044, roughness: 0.35, metalness: 0.25 }),
    fire: new THREE.MeshBasicMaterial({ color: 0xff8a3d }),
    clothA: new THREE.MeshStandardMaterial({ color: 0x5a4a8e, roughness: 1, side: THREE.DoubleSide }),
    clothB: new THREE.MeshStandardMaterial({ color: 0x74506e, roughness: 1, side: THREE.DoubleSide }),
    puddle: new THREE.MeshBasicMaterial({ color: 0xff9a45, transparent: true, opacity: 0.16, depthWrite: false }),
    water: new THREE.MeshStandardMaterial({ color: 0x3d4a96, roughness: 0.15, metalness: 0.35 }),
  };
  windowLitMats.push(M.windowLit);
  const timberMats = [M.timberA, M.timberB, M.timberC];
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);

  const windowsLit = [];
  const windowsDark = [];
  const barrels = [];
  const crates = [];
  const lampPositions = [];

  function box(mat, x, y, z, sx, sy, sz, opts = {}) {
    const m = new THREE.Mesh(unitBox, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = true;
    (opts.parent || group).add(m);
    return m;
  }
  function cyl(mat, x, y, z, r, h, opts = {}) {
    const m = new THREE.Mesh(unitCyl, mat);
    m.position.set(x, y, z);
    m.scale.set(r * 2, h, r * 2);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = true;
    (opts.parent || group).add(m);
    return m;
  }
  function collider(x, z, w, d, y0, y1, extra = {}) {
    colliders.push({
      kind: 'box', minX: x - w / 2, maxX: x + w / 2,
      minZ: z - d / 2, maxZ: z + d / 2, y0, y1, ...extra,
    });
  }
  function rectSurface(x, z, hw, hd, y) {
    surfaces.push({ kind: 'rect', x, z, hw, hd, y, rot: 0 });
  }
  function bridgeSurface(ax, az, yA, bx, bz, yB, halfW = 0.85) {
    surfaces.push({ kind: 'bridge', ax, az, yA, bx, bz, yB, halfW });
  }
  // Vão inclinado visual (escada/rampa): caixa rotacionada entre dois pontos.
  function rampMesh(mat, ax, ay, az, bx, by, bz, width, thick = 0.18) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    const m = new THREE.Mesh(unitBox, mat);
    m.position.set((ax + bx) / 2, (ay + by) / 2 - thick / 2, (az + bz) / 2);
    m.scale.set(width, thick, len);
    m.rotation.y = Math.atan2(dx, dz);
    m.rotation.x = -Math.atan2(dy, Math.hypot(dx, dz));
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    return m;
  }
  function addWindow(x, y, z, ry) {
    (rng() < 0.68 ? windowsLit : windowsDark).push({ x, y, z, ry });
  }
  function addLamp(x, z, withLight = false) {
    lampPositions.push({ x, z });
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(), color: 0xffa050, transparent: true, opacity: 0.75,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.position.set(x, 3.35, z);
    glow.scale.set(2.6, 2.6, 1);
    group.add(glow);
    lampGlows.push(glow);
    collider(x, z, 0.24, 0.24, 0, 3.4);
    // reflexo úmido no paralelepípedo
    const refl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 3.2), M.puddle);
    refl.rotation.x = -Math.PI / 2;
    refl.rotation.z = rng() * Math.PI;
    refl.position.set(x + (rng() - 0.5), 0.025, z + (rng() - 0.5));
    group.add(refl);
    if (withLight) {
      const l = new THREE.PointLight(0xff8f3d, 26, 17, 2);
      l.position.set(x, 3.4, z);
      group.add(l);
      pointLights.push(l);
    }
  }

  // ---- Céu, lua, silhuetas ----------------------------------------------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(230, 24, 14),
    new THREE.MeshBasicMaterial({ map: makeSkyTexture(0xc009), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  group.add(sky);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), color: 0xdfe6ff, transparent: true, opacity: 0.95,
    depthWrite: false, fog: false,
  }));
  moon.position.set(-70, 78, -150);
  moon.scale.set(26, 26, 1);
  group.add(moon);
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rng() * 0.12;
    const r = 74 + rng() * 26;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = 12 + rng() * 22;
    box(i % 2 ? M.silhouette : M.silhouette2, x, h / 2 - 1, z, 9 + rng() * 9, h, 9 + rng() * 9, { cast: false });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7 + rng() * 4, 6 + rng() * 7, 4), M.silhouette);
    roof.position.set(x, h + 2.4, z);
    roof.rotation.y = Math.PI / 4;
    group.add(roof);
  }

  // ---- Luzes -------------------------------------------------------------
  group.add(new THREE.HemisphereLight(0x6d7cd4, 0x23244d, 1.05));
  const moonLight = new THREE.DirectionalLight(0x93a7ff, 1.15);
  moonLight.position.set(-42, 62, -34);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.left = -58; moonLight.shadow.camera.right = 58;
  moonLight.shadow.camera.top = 58; moonLight.shadow.camera.bottom = -58;
  moonLight.shadow.camera.near = 5; moonLight.shadow.camera.far = 170;
  moonLight.shadow.bias = -0.0005;
  moonLight.shadow.normalBias = 0.03;
  group.add(moonLight);
  group.add(moonLight.target);

  // ---- Chão, praça, ruas --------------------------------------------------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), M.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(13.5, 28), M.plaza);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  group.add(plaza);
  // Muralha baixa no perímetro (limite visual + colisor).
  for (const [x, z, w, d] of [[0, -HALF + 0.6, SIZE, 1.2], [0, HALF - 0.6, SIZE, 1.2],
    [-HALF + 0.6, 0, 1.2, SIZE], [HALF - 0.6, 0, 1.2, SIZE]]) {
    box(M.stoneDark, x, 2.1, z, w, 4.2, d);
    collider(x, z, w, d, 0, 4.2);
  }

  // Fonte da praça.
  cyl(M.stone, 0, 0.45, 0, 2.5, 0.9);
  const fountainWater = new THREE.Mesh(new THREE.CircleGeometry(2.15, 20), M.water);
  fountainWater.rotation.x = -Math.PI / 2;
  fountainWater.position.y = 0.92;
  group.add(fountainWater);
  cyl(M.stoneDark, 0, 1.5, 0, 0.32, 2.2);
  cyl(M.stone, 0, 2.45, 0, 0.95, 0.28);
  colliders.push({ x: 0, z: 0, r: 2.6, y0: 0, y1: 1.1 });

  // ---- Construções --------------------------------------------------------
  const specs = [];
  let specIndex = 0;
  function addSpec(x, z, w, d, doorSide, opts = {}) {
    const floors = opts.floors || (2 + ((specIndex * 7 + 3) % 2));
    specs.push({
      key: opts.key || `b${specIndex}`, x, z, w, d, doorSide, floors,
      h: floors * FLOOR_H, enterable: !!opts.enterable,
      roofAccess: !!opts.roofAccess, style: specIndex % 3,
      lean: (rng() - 0.5) * 0.022,
    });
    specIndex++;
  }
  // Fachadas da rua principal N-S e da rua E-W.
  for (const sx of [-1, 1]) for (const z of [-38, -24, 24, 38]) {
    addSpec(sx * 9.5, z, 7, 10, sx < 0 ? 'E' : 'W', {
      enterable: (sx < 0 && z === -24) || (sx > 0 && z === 24) || (sx < 0 && z === 38) || (sx > 0 && z === -38),
      roofAccess: (sx < 0 && z === -38) || (sx > 0 && z === 38),
      floors: Math.abs(z) === 24 ? 3 : undefined,
    });
  }
  for (const sz of [-1, 1]) for (const x of [-38, -24, 24, 38]) {
    addSpec(x, sz * 9.5, 10, 7, sz < 0 ? 'S' : 'N', {
      enterable: (sz < 0 && x === -24) || (sz > 0 && x === 24),
      roofAccess: (sz > 0 && x === -38) || (sz < 0 && x === 38),
      floors: Math.abs(x) === 24 ? 3 : undefined,
    });
  }
  // Quarteirões dos quadrantes.
  for (const x of [-39, -19, 19, 39]) for (const z of [-39, -19, 19, 39]) {
    addSpec(x, z, 11, 11, x < 0 ? 'E' : 'W', {
      enterable: (x === -19 && z === -19) || (x === 19 && z === 19),
      roofAccess: (x === -39 && z === -19) || (x === 19 && z === -39),
      floors: Math.abs(x) === 19 && Math.abs(z) === 19 ? 3 : undefined,
    });
  }
  const byPos = new Map(specs.map((s) => [`${s.x},${s.z}`, s]));

  function facadeWindows(s) {
    for (let f = 0; f < s.floors; f++) {
      const y = f * FLOOR_H + 1.85;
      const nx = Math.max(2, Math.floor(s.w / 2.6));
      const nz = Math.max(2, Math.floor(s.d / 2.6));
      for (let i = 0; i < nx; i++) {
        const wx = s.x - s.w / 2 + (i + 0.5) * (s.w / nx);
        if (!(f === 0 && (s.doorSide === 'N' || s.doorSide === 'S') && Math.abs(wx - s.x) < 1.1)) {
          addWindow(wx, y, s.z - s.d / 2 - 0.04, Math.PI);
          addWindow(wx, y, s.z + s.d / 2 + 0.04, 0);
        }
      }
      for (let i = 0; i < nz; i++) {
        const wz = s.z - s.d / 2 + (i + 0.5) * (s.d / nz);
        if (!(f === 0 && (s.doorSide === 'E' || s.doorSide === 'W') && Math.abs(wz - s.z) < 1.1)) {
          addWindow(s.x - s.w / 2 - 0.04, y, wz, -Math.PI / 2);
          addWindow(s.x + s.w / 2 + 0.04, y, wz, Math.PI / 2);
        }
      }
    }
  }

  // Parede com vão (porta) opcional no centro: dois segmentos + verga.
  function wallWithGap(mat, cx, cz, len, y0, y1, horizontal, gapW = 0, gapH = 2.35) {
    const t = 0.38;
    const h = y1 - y0;
    const seg = (center, segLen, sy0, sy1) => {
      if (segLen <= 0.02 || sy1 - sy0 <= 0.02) return;
      if (horizontal) {
        box(mat, center, (sy0 + sy1) / 2, cz, segLen, sy1 - sy0, t);
        collider(center, cz, segLen, t, sy0, sy1);
      } else {
        box(mat, cx, (sy0 + sy1) / 2, center, t, sy1 - sy0, segLen);
        collider(cx, center, t, segLen, sy0, sy1);
      }
    };
    const c = horizontal ? cx : cz;
    if (gapW > 0) {
      const side = (len - gapW) / 2;
      seg(c - gapW / 2 - side / 2, side, y0, y1);
      seg(c + gapW / 2 + side / 2, side, y0, y1);
      seg(c, gapW, y0 + gapH, y1); // verga sobre a porta
    } else {
      seg(c, len, y0, y1);
    }
    void h;
  }

  function interior(s) {
    const { x, z, w, d } = s;
    // Piso de madeira + tapete.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.5, d - 0.5), M.wood);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(x, 0.04, z);
    floor.receiveShadow = true;
    group.add(floor);
    box(s.style % 2 ? M.clothA : M.clothB, x, 0.07, z, w * 0.45, 0.04, d * 0.4, { cast: false });
    // Mesa + bancos.
    box(M.woodDark, x - w * 0.18, 0.78, z, 2.2, 0.12, 1.1);
    for (const [lx, lz] of [[-1, -0.45], [1, -0.45], [-1, 0.45], [1, 0.45]]) {
      box(M.woodDark, x - w * 0.18 + lx, 0.38, z + lz, 0.14, 0.76, 0.14);
    }
    box(M.wood, x - w * 0.18, 0.45, z - 0.95, 2.0, 0.1, 0.35);
    box(M.wood, x - w * 0.18, 0.45, z + 0.95, 2.0, 0.1, 0.35);
    collider(x - w * 0.18, z, 2.3, 1.2, 0, 0.95);
    // Lareira com fogo emissivo numa parede.
    const fx = x + w / 2 - 0.75;
    box(M.stoneDark, fx, 1.1, z - d * 0.22, 0.9, 2.2, 1.7);
    box(M.fire, fx - 0.48, 0.55, z - d * 0.22, 0.08, 0.8, 0.95, { cast: false });
    collider(fx, z - d * 0.22, 0.95, 1.75, 0, 2.2);
    // Prateleiras, barris e caixas.
    box(M.woodDark, x - w / 2 + 0.55, 1.5, z + d * 0.25, 0.5, 2.4, 2.6);
    collider(x - w / 2 + 0.55, z + d * 0.25, 0.55, 2.65, 0, 2.4);
    for (let i = 0; i < 4; i++) barrels.push({ x: x + w / 2 - 1 - (i % 2) * 0.85, z: z + d / 2 - 1 - Math.floor(i / 2) * 0.85, y: 0.45 });
    for (let i = 0; i < 3; i++) crates.push({ x: x - w / 2 + 1 + i * 0.85, z: z - d / 2 + 0.95, y: 0.4, ry: rng() * 0.7 });
    colliders.push({ x: x + w / 2 - 1.4, z: z + d / 2 - 1.4, r: 0.95, y0: 0, y1: 1.0 });

    if (s.floors > 1) {
      // Escada interna encostada na parede oeste + piso superior com vão.
      const sx = x - w / 2 + 1.05;
      const z0 = z + d / 2 - 1.4, z1 = z - d / 2 + 1.4;
      rampMesh(M.wood, sx, 0.12, z0, sx, FLOOR_H, z1, 1.35, 0.16);
      bridgeSurface(sx, z0, 0.12, sx, z1, FLOOR_H, 0.72);
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        box(M.woodDark, sx, 0.2 + t * (FLOOR_H - 0.25), z0 + (z1 - z0) * t, 1.35, 0.09, 0.5);
      }
      // Piso superior: cobre tudo menos a faixa da escada (vão oeste).
      const slabX = x + 0.85;
      box(M.wood, slabX, FLOOR_H - 0.09, z, w - 2.1, 0.18, d - 0.4);
      rectSurface(slabX, z, (w - 2.1) / 2, (d - 0.4) / 2, FLOOR_H);
      box(M.wood, sx, FLOOR_H - 0.09, z1 - 0.4, 1.7, 0.18, 1.6); // patamar
      rectSurface(sx, z1 - 0.4, 0.85, 0.8, FLOOR_H);
      // Cama + baú no piso superior.
      box(M.woodDark, x + w * 0.22, FLOOR_H + 0.28, z - d * 0.24, 2.1, 0.4, 1.15);
      box(M.clothB, x + w * 0.22, FLOOR_H + 0.52, z - d * 0.24, 1.95, 0.14, 1.0, { cast: false });
      crates.push({ x: x + w * 0.3, z: z + d * 0.3, y: FLOOR_H + 0.4, ry: 0.4 });
      // Varanda no lado da porta, com vão na parede do piso superior.
      const dir = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[s.doorSide];
      const bx = x + dir[0] * (w / 2 + 0.85);
      const bz = z + dir[1] * (d / 2 + 0.85);
      const bw = dir[0] ? 1.7 : 3.6, bd = dir[1] ? 1.7 : 3.6;
      box(M.wood, bx, FLOOR_H - 0.09, bz, bw, 0.18, bd);
      rectSurface(bx, bz, bw / 2, bd / 2, FLOOR_H);
      // guarda-corpo + postes
      box(M.woodDark, bx + dir[0] * (bw / 2 - 0.06), FLOOR_H + 0.5, bz + dir[1] * (bd / 2 - 0.06),
        dir[0] ? 0.12 : bw, 0.1, dir[1] ? 0.12 : bd);
      for (const sgn of [-1, 1]) {
        cyl(M.woodDark, bx + (dir[1] ? sgn * (bw / 2 - 0.15) : dir[0] * (bw / 2 - 0.15)),
          FLOOR_H / 2, bz + (dir[0] ? sgn * (bd / 2 - 0.15) : dir[1] * (bd / 2 - 0.15)), 0.09, FLOOR_H);
      }
      s.balcony = { x: bx, y: FLOOR_H, z: bz };
    }
  }

  function building(s) {
    const timber = timberMats[s.style];
    const lean = s.lean;
    if (!s.enterable) {
      box(M.stone, s.x, FLOOR_H / 2, s.z, s.w, FLOOR_H, s.d, { rz: lean });
      if (s.floors > 1) {
        box(timber, s.x + lean * 6, FLOOR_H + (s.h - FLOOR_H) / 2, s.z,
          s.w + 0.35, s.h - FLOOR_H, s.d + 0.35, { rz: lean * 1.4 });
      }
      collider(s.x, s.z, s.w, s.d, 0, s.h - 0.02);
    } else {
      // Paredes por piso; térreo com vão de porta, piso superior com vão
      // para a varanda (mesmo lado).
      for (let f = 0; f < s.floors; f++) {
        const y0 = f * FLOOR_H, y1 = y0 + FLOOR_H;
        const mat = f === 0 ? M.stone : timber;
        const gap = (side) => (s.doorSide === side && f <= 1 ? 1.5 : 0);
        wallWithGap(mat, s.x, s.z - s.d / 2, s.w, y0, y1, true, gap('N'));
        wallWithGap(mat, s.x, s.z + s.d / 2, s.w, y0, y1, true, gap('S'));
        wallWithGap(mat, s.x - s.w / 2, s.z, s.d, y0, y1, false, gap('W'));
        wallWithGap(mat, s.x + s.w / 2, s.z, s.d, y0, y1, false, gap('E'));
      }
      // Porta aberta + moldura + placa.
      const dir = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[s.doorSide];
      const dx = s.x + dir[0] * (s.w / 2 + 0.1);
      const dz = s.z + dir[1] * (s.d / 2 + 0.1);
      box(M.woodDark, dx + (dir[1] ? 0.85 : 0), 1.18, dz + (dir[0] ? 0.85 : 0),
        dir[0] ? 0.1 : 1.35, 2.35, dir[1] ? 0.1 : 1.35, { ry: dir[0] ? 0.7 : -0.7 });
      box(M.wood, dx + (dir[1] ? 1.7 : dir[0] * 0.55), 2.85, dz + (dir[0] ? 1.7 : dir[1] * 0.55),
        dir[0] ? 0.08 : 1.15, 0.8, dir[1] ? 0.08 : 1.15);
      interior(s);
    }
    // Terraço/telhado caminhável com beiral inclinado e chaminé.
    rectSurface(s.x, s.z, s.w / 2 - 0.25, s.d / 2 - 0.25, s.h + 0.02);
    box(M.roof, s.x, s.h + 0.03, s.z, s.w + 0.5, 0.16, s.d + 0.5);
    const skirt = 1.5;
    box(M.roof, s.x, s.h + 0.55, s.z - s.d / 2 + 0.35, s.w + 0.9, 0.16, skirt, { rx: 0.62 });
    box(M.roof, s.x, s.h + 0.55, s.z + s.d / 2 - 0.35, s.w + 0.9, 0.16, skirt, { rx: -0.62 });
    box(M.roof, s.x - s.w / 2 + 0.35, s.h + 0.55, s.z, skirt, 0.16, s.d + 0.9, { rz: -0.62 });
    box(M.roof, s.x + s.w / 2 - 0.35, s.h + 0.55, s.z, skirt, 0.16, s.d + 0.9, { rz: 0.62 });
    // Cumeeira parcial (não bloqueia o terraço inteiro).
    box(M.roof, s.x, s.h + 1.05, s.z, s.w * 0.42, 0.18, 1.7, { rx: 0.5 });
    box(M.roof, s.x, s.h + 1.05, s.z, s.w * 0.42, 0.18, 1.7, { rx: -0.5 });
    box(M.stoneDark, s.x + s.w * 0.3, s.h + 0.85, s.z - s.d * 0.28, 0.75, 1.7, 0.75);
    facadeWindows(s);
    if (s.roofAccess) externalStair(s);
  }

  function externalStair(s) {
    // Escada externa encostada na fachada da porta, subindo até o terraço.
    const dir = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[s.doorSide];
    const alongX = dir[1] !== 0; // fachada horizontal: escada corre em x
    const run = Math.min(11, (alongX ? s.w : s.d) + 3.5);
    const off = (alongX ? s.d : s.w) / 2 + 0.95;
    const cx = s.x + dir[0] * off;
    const cz = s.z + dir[1] * off;
    const ax = alongX ? cx - run / 2 : cx;
    const az = alongX ? cz : cz - run / 2;
    const bx = alongX ? cx + run / 2 : cx;
    const bz = alongX ? cz : cz + run / 2;
    rampMesh(M.wood, ax, 0.15, az, bx, s.h + 0.02, bz, 1.5, 0.2);
    bridgeSurface(ax, az, 0.15, bx, bz, s.h + 0.02, 0.8);
    const steps = Math.floor(run / 0.85);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      box(M.woodDark, ax + (bx - ax) * t, 0.18 + t * s.h, az + (bz - az) * t,
        alongX ? 0.8 : 1.5, 0.1, alongX ? 1.5 : 0.8);
    }
    for (const t of [0.25, 0.6, 0.95]) {
      cyl(M.woodDark, ax + (bx - ax) * t, (t * s.h) / 2, az + (bz - az) * t, 0.1, Math.max(0.4, t * s.h));
    }
    s.stairTop = { x: bx, y: s.h + 0.02, z: bz };
  }

  for (const s of specs) building(s);

  // Pontes/passarelas entre telhados vizinhos (mesma altura).
  const bridgePairs = [
    [[-9.5, -24], [-19, -19]], [[9.5, 24], [19, 19]],
    [[-24, -9.5], [-19, -19]], [[24, 9.5], [19, 19]],
    [[9.5, -24], [19, -19]], [[-9.5, 24], [-19, 19]],
    [[-38, 9.5], [-39, 19]], [[38, -9.5], [39, -19]],
  ];
  const bridgePoints = [];
  for (const [[ax, az], [bx, bz]] of bridgePairs) {
    const A = byPos.get(`${ax},${az}`), B = byPos.get(`${bx},${bz}`);
    if (!A || !B) continue;
    const y = Math.min(A.h, B.h) + 0.02;
    // Pontos nas bordas dos terraços voltadas uma para a outra.
    const dx = B.x - A.x, dz = B.z - A.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const p1 = { x: A.x + ux * (A.w / 2 - 0.4), z: A.z + uz * (A.d / 2 - 0.4) };
    const p2 = { x: B.x - ux * (B.w / 2 - 0.4), z: B.z - uz * (B.d / 2 - 0.4) };
    rampMesh(M.wood, p1.x, y, p1.z, p2.x, y, p2.z, 1.7, 0.16);
    bridgeSurface(p1.x, p1.z, y, p2.x, p2.z, y, 0.88);
    for (const sgn of [-1, 1]) {
      const ox = -uz * 0.8 * sgn, oz = ux * 0.8 * sgn;
      rampMesh(M.woodDark, p1.x + ox, y + 0.85, p1.z + oz, p2.x + ox, y + 0.85, p2.z + oz, 0.09, 0.09);
    }
    bridgePoints.push({ x: (p1.x + p2.x) / 2, y, z: (p1.z + p2.z) / 2 });
  }

  // ---- Torre sineira -------------------------------------------------------
  const tower = { x: 11, z: -11, h: 15 };
  box(M.stone, tower.x, tower.h / 2, tower.z, 5.6, tower.h, 5.6);
  collider(tower.x, tower.z, 5.6, 5.6, 0, tower.h - 0.02);
  for (let f = 0; f < 4; f++) {
    addWindow(tower.x, 3 + f * 3.4, tower.z - 2.85, Math.PI);
    addWindow(tower.x - 2.85, 3 + f * 3.4, tower.z, -Math.PI / 2);
    addWindow(tower.x + 2.85, 4.6 + f * 3.4, tower.z, Math.PI / 2);
  }
  // Escada em hélice externa ao redor da torre.
  surfaces.push({
    kind: 'helix', x: tower.x, z: tower.z, r: 4.35, halfWidth: 1.05,
    y0: 0, stepRise: 0.42, stepsPerTurn: 24, turns: 2, a0: Math.PI * 0.5, dir: 1,
  });
  for (let i = 0; i < 72; i++) {
    const a = Math.PI * 0.5 + (i / 24) * Math.PI * 2;
    const y = (i + 1) * 0.42;
    if (y > tower.h + 0.4) break;
    box(M.woodDark, tower.x + Math.cos(a) * 4.35, y - 0.08, tower.z + Math.sin(a) * 4.35,
      1.9, 0.16, 1.15, { ry: -a });
    if (i % 6 === 0) cyl(M.woodDark, tower.x + Math.cos(a) * 5.1, y / 2, tower.z + Math.sin(a) * 5.1, 0.1, y);
  }
  // Plataforma do sino + sino + chapéu.
  box(M.wood, tower.x, tower.h + 0.02, tower.z, 7.4, 0.24, 7.4);
  rectSurface(tower.x, tower.z, 3.7, 3.7, tower.h + 0.14);
  for (const [px, pz] of [[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]]) {
    cyl(M.woodDark, tower.x + px, tower.h + 2.0, tower.z + pz, 0.16, 4.0);
  }
  const bell = new THREE.Group();
  bell.position.set(tower.x, tower.h + 3.5, tower.z);
  const bellMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.05, 1.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x8a7a4a, roughness: 0.45, metalness: 0.65, flatShading: true }));
  bellMesh.position.y = -0.85;
  bellMesh.castShadow = true;
  bell.add(bellMesh);
  group.add(bell);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(5.4, 5.6, 4), M.roof);
  spire.position.set(tower.x, tower.h + 6.6, tower.z);
  spire.rotation.y = Math.PI / 4;
  spire.castShadow = true;
  group.add(spire);

  // ---- Mercado, portão, cercas, props --------------------------------------
  function stall(x, z, ry, mat) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = ry;
    group.add(g);
    box(M.woodDark, 0, 0.95, 0, 3.2, 0.14, 1.7, { parent: g });
    for (const [px, pz] of [[-1.45, -0.7], [1.45, -0.7], [-1.45, 0.7], [1.45, 0.7]]) {
      cyl(M.woodDark, px, 1.35, pz, 0.08, 2.7, { parent: g });
    }
    box(mat, 0, 2.85, -0.45, 3.7, 0.1, 1.5, { parent: g, rx: 0.42 });
    box(mat, 0, 2.85, 0.45, 3.7, 0.1, 1.5, { parent: g, rx: -0.42 });
    for (let i = 0; i < 5; i++) {
      box(i % 2 ? M.clothA : M.fire, -1.2 + i * 0.6, 1.18, (rng() - 0.5) * 0.8, 0.42, 0.3, 0.42, { parent: g, cast: false });
    }
    collider(x, z, 3.3, 1.8, 0, 1.1);
  }
  stall(-8.5, 7.5, 0.3, M.clothA);
  stall(-4.5, 11, -0.15, M.clothB);
  stall(6.5, 10.5, 0.2, M.clothA);
  stall(-11, -5.5, Math.PI / 2, M.clothB);
  stall(12.5, 5.5, -Math.PI / 2, M.clothA);

  // Portão sul (spawn) com arco e grades.
  for (const sx of [-1, 1]) {
    box(M.stone, sx * 4.6, 3.4, 45.5, 2.4, 6.8, 2.4);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.4, 4), M.roof);
    cap.position.set(sx * 4.6, 8.0, 45.5);
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    group.add(cap);
    collider(sx * 4.6, 45.5, 2.4, 2.4, 0, 6.8);
  }
  box(M.stoneDark, 0, 6.4, 45.5, 11.6, 1.5, 2.2);
  for (let i = 0; i < 7; i++) {
    cyl(M.iron, -3 + i, 5.1, 45.5, 0.045, 1.6, { cast: false });
  }

  // Lampiões: ruas, praça, becos. Poucas luzes reais, resto glow emissivo.
  const lampSpots = [];
  for (const z of [-40, -28, -14, 14, 28, 40]) { lampSpots.push([-5.2, z], [5.2, z + 3]); }
  for (const x of [-40, -28, -14, 14, 28, 40]) { lampSpots.push([x, -5.2], [x + 3, 5.2]); }
  lampSpots.push([-9, -9], [9, 9], [-9, 12], [13, -6], [0, 44], [-28, 28], [28, -28], [-28, -28], [28, 28]);
  lampSpots.forEach(([x, z], i) => addLamp(x, z, i % 9 === 0));
  // Correntes com lanternas atravessando a rua principal.
  for (const z of [-20, 0, 20]) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push(new THREE.Vector3(-6 + t * 12, 5.4 - Math.sin(t * Math.PI) * 0.9, z));
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x24212c }),
    );
    group.add(line);
    for (let i = 1; i < 6; i++) {
      const p = pts[i * 2];
      box(M.fire, p.x, p.y - 0.32, p.z, 0.3, 0.42, 0.3, { cast: false });
    }
  }
  // Grades de ferro e barris/caixas espalhados (instanciados depois).
  for (const [x, z, len, ry] of [[-14, 14, 8, 0], [14, -14, 8, 0], [-14, -32, 7, Math.PI / 2], [32, 14, 7, Math.PI / 2]]) {
    box(M.iron, x, 0.85, z, ry ? 0.08 : len, 0.09, ry ? len : 0.08, { cast: false });
    box(M.iron, x, 0.35, z, ry ? 0.08 : len, 0.09, ry ? len : 0.08, { cast: false });
    collider(x, z, ry ? 0.3 : len, ry ? len : 0.3, 0, 1.0, { blocksProjectiles: false });
  }
  for (let i = 0; i < 46; i++) {
    const a = rng() * Math.PI * 2, r = 15 + rng() * 29;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 6.5 || Math.abs(z) < 6.5) continue;
    if (rng() < 0.55) barrels.push({ x, z, y: 0.45 });
    else crates.push({ x, z, y: 0.4, ry: rng() * 1.2 });
  }
  // Árvores mortas da praça/ruas.
  for (const [x, z] of [[-12, 12], [12, 12], [-12, -12], [-6, -34], [6, 34], [-34, 6], [34, -6]]) {
    cyl(M.woodDark, x, 1.7, z, 0.24, 3.4, { rz: (rng() - 0.5) * 0.16 });
    for (let b = 0; b < 4; b++) {
      cyl(M.woodDark, x + (rng() - 0.5) * 1.6, 3.6 + rng() * 0.9, z + (rng() - 0.5) * 1.6,
        0.07, 1.9, { rz: 0.7 + rng() * 0.7, rx: (rng() - 0.5) * 0.9 });
    }
    colliders.push({ x, z, r: 0.42, y0: 0, y1: 3.4 });
  }

  // Instanciados: janelas, barris, caixas, postes de lampião.
  function instanced(geo, mat, list, place) {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3(1, 1, 1);
    list.forEach((it, i) => {
      place(it, v, e, sc);
      q.setFromEuler(e);
      m4.compose(v, q, sc);
      im.setMatrixAt(i, m4);
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = true;
    group.add(im);
  }
  const winGeo = new THREE.PlaneGeometry(0.74, 1.08);
  instanced(winGeo, M.windowLit, windowsLit, (it, v, e, sc) => { v.set(it.x, it.y, it.z); e.set(0, it.ry, 0); sc.set(1, 1, 1); });
  instanced(winGeo, M.windowDark, windowsDark, (it, v, e, sc) => { v.set(it.x, it.y, it.z); e.set(0, it.ry, 0); sc.set(1, 1, 1); });
  instanced(new THREE.CylinderGeometry(0.36, 0.4, 0.9, 8), M.wood, barrels,
    (it, v, e, sc) => { v.set(it.x, it.y, it.z); e.set(0, it.x * 1.7, 0); sc.set(1, 1, 1); });
  instanced(new THREE.BoxGeometry(0.8, 0.8, 0.8), M.wood, crates,
    (it, v, e, sc) => { v.set(it.x, it.y, it.z); e.set(0, it.ry || 0, 0); sc.set(1, 1, 1); });
  instanced(new THREE.CylinderGeometry(0.07, 0.1, 3.4, 6), M.iron, lampPositions,
    (it, v, e, sc) => { v.set(it.x, 1.7, it.z); e.set(0, 0, 0); sc.set(1, 1, 1); });
  instanced(new THREE.BoxGeometry(0.42, 0.55, 0.42), M.fire, lampPositions,
    (it, v, e, sc) => { v.set(it.x, 3.35, it.z); e.set(0, 0.4, 0); sc.set(1, 1, 1); });

  // Poeira/neblina baixa em suspensão.
  const dustCount = 260;
  const dustPos = new Float32Array(dustCount * 3);
  const dustBase = [];
  for (let i = 0; i < dustCount; i++) {
    const x = (rng() - 0.5) * 90, y = 0.4 + rng() * 7, z = (rng() - 0.5) * 90;
    dustBase.push({ x, y, z, ph: rng() * 6.28 });
    dustPos.set([x, y, z], i * 3);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xaeb6e8, size: 0.07, transparent: true, opacity: 0.4, depthWrite: false,
  }));
  dust.frustumCulled = false;
  group.add(dust);

  // ---- Inimigos (~30) -------------------------------------------------------
  const yawToCenter = (x, z) => Math.atan2(-x, -z);
  const spawns = [];
  // Ruas patrulhando.
  for (const [x, z] of [[0, 34], [0, 18], [0, -18], [0, -34], [18, 0], [-18, 0],
    [28, 28], [-28, -28], [28, -14], [-28, 14], [0, 7]]) {
    spawns.push({ x, y: 0, z, yaw: yawToCenter(x, z), patrolRadius: 5.5, type: 'rua' });
  }
  // Telhados ancorados.
  for (const [x, z] of [[-9.5, -24], [9.5, 24], [-19, -19], [19, 19], [9.5, -24],
    [-9.5, 24], [-39, 19], [39, -19], [-24, 9.5], [24, -9.5]]) {
    const s = byPos.get(`${x},${z}`);
    if (s) spawns.push({ x: x + 1.2, y: s.h + 0.02, z: z - 1.2, yaw: yawToCenter(x, z), anchored: true, type: 'telhado', level: 1 });
  }
  // Varandas + interiores dos entríveis.
  const enterables = specs.filter((s) => s.enterable);
  enterables.slice(0, 4).forEach((s) => {
    if (s.balcony) spawns.push({ x: s.balcony.x, y: s.balcony.y, z: s.balcony.z, yaw: yawToCenter(s.balcony.x, s.balcony.z), anchored: true, type: 'varanda', level: 1 });
  });
  enterables.slice(0, 4).forEach((s, i) => {
    spawns.push({
      x: s.x + (i % 2 ? 1.4 : -0.6), y: i < 2 ? 0 : FLOOR_H, z: s.z + (i % 2 ? -1.2 : 1.3),
      yaw: yawToCenter(s.x, s.z), anchored: i >= 2, patrolRadius: 2.2, type: 'interior',
    });
  });
  // Torre + mercado.
  spawns.push({ x: tower.x + 2.2, y: tower.h + 0.14, z: tower.z - 2.2, yaw: yawToCenter(tower.x, tower.z), anchored: true, type: 'torre', level: 2 });
  spawns.push({ x: -7, y: 0, z: 9.5, yaw: 0.6, patrolRadius: 3, type: 'mercado' });
  spawns.push({ x: 7.5, y: 0, z: -7.5, yaw: -2.2, patrolRadius: 3, type: 'mercado' });

  spawns.forEach((sp, i) => enemies.push(new Archer(sp, i)));

  const enterable0 = enterables[0];
  const roofSpec = byPos.get('-9.5,-24');
  const debugPoints = {
    rua: { x: 0, y: 0, z: 40 },
    praca: { x: 0, y: 0, z: 7 },
    interior: { x: enterable0.x, y: 0, z: enterable0.z },
    pisoSuperior: { x: enterable0.x + 1.2, y: FLOOR_H, z: enterable0.z },
    varanda: enterable0.balcony ? { ...enterable0.balcony } : null,
    telhado: { x: roofSpec.x, y: roofSpec.h + 0.02, z: roofSpec.z },
    ponte: bridgePoints[0] || null,
    torre: { x: tower.x + 2.2, y: tower.h + 0.14, z: tower.z + 2.2 },
  };

  const bounds = {
    contains(x, z, margin = 0) {
      return Math.abs(x) <= HALF + margin && Math.abs(z) <= HALF + margin;
    },
    clampXZ(pos, margin = 0) {
      const lim = HALF - 1.2 + margin;
      pos.x = clamp(pos.x, -lim, lim);
      pos.z = clamp(pos.z, -lim, lim);
      return pos;
    },
    isOutside(x, z, margin = 0) {
      return Math.abs(x) > HALF + margin || Math.abs(z) > HALF + margin;
    },
  };

  return createLevelRuntime({
    id: 'cidade',
    index: 0,
    name: 'Cidade',
    floorY: 0,
    ceilingY: Infinity,
    spawn: { x: 0, y: 0, z: 42, yaw: Math.PI },
    exit: null, // sem próxima fase: vitória ao limpar os inimigos
    root: group,
    atmosphere: {
      fog: { color: 0x353a6e, near: 20, far: 96 },
      post: { colorLevels: 40, grain: 0.032, vignette: 0.3, overlayGrain: 0.035, overlayDither: 0.03 },
    },
    cameraCollision: true,
    colliders,
    surfaces,
    targets: [],
    bounds,
    groundAt: () => 0,
    surfaceAt: () => 0,
    terrainAt: () => 0,
    waterAt: () => 0,
    onArrowHit: null,
    interact: null,
    debugPoints,
    counts: {
      buildings: specs.length + 1, // + torre
      enterable: enterables.length,
      enemies: spawns.length,
      colliders: colliders.length,
      surfaces: surfaces.length,
      bridges: bridgePoints.length,
      pointLights: pointLights.length,
      windows: windowsLit.length + windowsDark.length,
    },
    update(dt, time) {
      pointLights.forEach((l, i) => {
        l.intensity = 26 * (0.86 + Math.sin(time * 6.1 + i * 2.4) * 0.09 + Math.sin(time * 11.3 + i) * 0.05);
      });
      lampGlows.forEach((g, i) => {
        g.material.opacity = 0.68 + Math.sin(time * 5.3 + i * 1.7) * 0.1;
      });
      bell.rotation.z = Math.sin(time * 0.7) * 0.07;
      const pos = dustGeo.attributes.position;
      for (let i = 0; i < dustBase.length; i++) {
        const d = dustBase[i];
        pos.setY(i, d.y + Math.sin(time * 0.35 + d.ph) * 0.35);
        pos.setX(i, d.x + Math.sin(time * 0.12 + d.ph) * 0.8);
      }
      pos.needsUpdate = true;
      void dt;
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
