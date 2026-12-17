// Gera a máscara classificada da Fase 3 (Floresta circular) a partir de
// assets/reference/levels/room 3.jpeg. Uso manual:
//   node tools/build-phase3-mask.mjs
// Saídas: src/levels/phase3-mask.js e screenshots/phase3-mask-preview.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import pngjs from 'pngjs';

const { PNG } = pngjs;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMAGE = path.join(ROOT, 'assets/reference/levels/room 3.jpeg');
const OUT = path.join(ROOT, 'src/levels/phase3-mask.js');
const PREVIEW = path.join(ROOT, 'assets/reference/levels/phase3-mask-preview.png');
const NAV_PREVIEW = path.join(ROOT, 'assets/reference/levels/phase3-nav-preview.png');

const CLASS_ORDER = ['MATA', 'FOLHAGEM', 'GRAMA', 'TRILHA', 'VERMELHO', 'PEDRA', 'TRONCO', 'NEVOA', 'OSSO', 'LARANJA'];
const CLASS = Object.fromEntries(CLASS_ORDER.map((name, i) => [name, i]));
const LEGEND = [
  { key: 'MATA', label: 'Mata externa', colors: ['#182227', '#192f2e', '#203d36'], meaning: 'fundo/fora da clareira; não é piso', floor: false, obstacle: false },
  { key: 'FOLHAGEM', label: 'Folhagem', colors: ['#2c4c41', '#39614c', '#4d765d'], meaning: 'pinheiros pequenos/vegetação; obstáculo', floor: false, obstacle: true },
  { key: 'GRAMA', label: 'Grama', colors: ['#659f48'], meaning: 'gramado; piso', floor: true, obstacle: false },
  { key: 'TRILHA', label: 'Trilha', colors: ['#e9cd63'], meaning: 'trilha amarela; piso', floor: true, obstacle: false },
  { key: 'VERMELHO', label: 'Anel vermelho', colors: ['#e36859', '#873a36'], meaning: 'limite intransponível da clareira', floor: false, obstacle: false },
  { key: 'PEDRA', label: 'Pedra', colors: ['#997e63', '#738e7d'], meaning: 'rochas; obstáculo', floor: false, obstacle: true },
  { key: 'TRONCO', label: 'Tronco', colors: ['#392326', '#5a3f30'], meaning: 'troncos/postes; obstáculo', floor: false, obstacle: true },
  { key: 'NEVOA', label: 'Névoa', colors: ['#85ac9a', '#a1c7b5'], meaning: 'névoa/céu; fundo, não é piso', floor: false, obstacle: false },
  { key: 'OSSO', label: 'Osso', colors: ['#d8cfb2'], meaning: 'ossos/restos; detalhe no piso, sem colisão', floor: true, obstacle: false },
  { key: 'LARANJA', label: 'Laranja', colors: ['#e79d5f'], meaning: 'tigelas/ração; prop pequeno sem colisão', floor: true, obstacle: false },
];
for (const entry of LEGEND) entry.classId = CLASS[entry.key];

// Dimensões e mapeamento elíptico imagem → clareira (PLANO §5.1/5.2).
const MASK_SIZE = 160;
const MASK_CELL = 0.2;
const WORLD_RADIUS = 16;
const IMG_CENTER = { x: 386, y: 444 };
const IMG_RADIUS = { x: 282, y: 202 };
const RING_INNER = 14.8;
const RING_OUTER = 16.0;
const NAV_SIZE = 48;
const NAV_CELL = 0.75;
const NAV_HALF = 18;
const FLOOR_CLASSES = [CLASS.GRAMA, CLASS.TRILHA, CLASS.OSSO, CLASS.LARANJA];
const OBSTACLE_CLASSES = [CLASS.FOLHAGEM, CLASS.PEDRA, CLASS.TRONCO];
const OUTSIDE_CLASSES = [CLASS.MATA, CLASS.NEVOA];
const FLOOR_SET = new Set(FLOOR_CLASSES);
const OBSTACLE_SET = new Set(OBSTACLE_CLASSES);
const OBSTACLE_LIMIT = 180;

// Pontos de gameplay definidos sobre células da grade de navegação (0,75 m).
// Os postos ficam entre 9 e 13 m do centro; a entrada é o sul da trilha.
const POSTS = [
  { id: 'post-0', name: 'Posto Noroeste', x: -7.125, z: -7.125 },
  { id: 'post-1', name: 'Posto Nordeste', x: 8.625, z: -8.625 },
  { id: 'post-2', name: 'Posto Sudoeste', x: -6.375, z: 6.375 },
  { id: 'post-3', name: 'Posto Sudeste', x: 6.375, z: 6.375 },
];
const CENTER = { x: 0, z: 0 };
const ENTRY = { x: 0.375, z: 13.125 };
const PAD_RADIUS = { post: 1.3, center: 1.9, entry: 1.3 };

function hexToRgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function s2l(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function rgbToLab([r, g, b]) {
  const R = s2l(r), G = s2l(g), B = s2l(b);
  const X = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  const Y = R * 0.2126729 + G * 0.7151522 + B * 0.0721750;
  const Z = (R * 0.0193339 + G * 0.1191920 + B * 0.9503041) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const REF_LABS = Object.fromEntries(LEGEND.map((e) => [e.key, e.colors.map((h) => rgbToLab(hexToRgb(h)))]));

const jpegData = fs.readFileSync(IMAGE);
const img = jpeg.decode(jpegData, { useTArray: true, formatAsRGBA: true });
if (img.width !== 768 || img.height !== 768) throw new Error(`room 3 deveria ser 768×768; veio ${img.width}×${img.height}`);

function pixel(x, y) {
  x = Math.max(0, Math.min(img.width - 1, Math.round(x)));
  y = Math.max(0, Math.min(img.height - 1, Math.round(y)));
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
function median3x3(x, y) {
  const vals = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) vals.push(pixel(x + dx, y + dy));
  return [0, 1, 2].map((i) => vals.map((p) => p[i]).sort((a, b) => a - b)[4]);
}
function classify(rgb) {
  const lab = rgbToLab(rgb);
  let best = Infinity, name = 'MATA';
  for (const key of CLASS_ORDER) {
    for (const ref of REF_LABS[key]) {
      const d = (lab[0] - ref[0]) ** 2 + (lab[1] - ref[1]) ** 2 + (lab[2] - ref[2]) ** 2;
      if (d < best) { best = d; name = key; }
    }
  }
  return CLASS[name];
}

function countClasses(data) {
  const counts = Object.fromEntries(CLASS_ORDER.map((k) => [k, 0]));
  for (const v of data) counts[CLASS_ORDER[v]]++;
  return counts;
}

function majority3x3(mask) {
  const out = mask.slice();
  for (let r = 0; r < MASK_SIZE; r++) for (let c = 0; c < MASK_SIZE; c++) {
    const cnt = new Array(CLASS_ORDER.length).fill(0);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < MASK_SIZE && cc >= 0 && cc < MASK_SIZE) cnt[mask[rr * MASK_SIZE + cc]]++;
    }
    let best = mask[r * MASK_SIZE + c], bc = cnt[best];
    for (let k = 0; k < cnt.length; k++) if (cnt[k] > bc) { bc = cnt[k]; best = k; }
    out[r * MASK_SIZE + c] = best;
  }
  return out;
}

// Remove componentes de 1–2 células (ruído): cada uma recebe a classe mais
// votada entre os vizinhos fora do componente.
function removeTinyComponents(mask) {
  const out = mask.slice();
  const seen = new Uint8Array(MASK_SIZE * MASK_SIZE);
  for (let i = 0; i < mask.length; i++) {
    if (seen[i]) continue;
    const cls = mask[i];
    const comp = [];
    const stack = [i]; seen[i] = 1;
    while (stack.length) {
      const p = stack.pop(); comp.push(p);
      const r = Math.floor(p / MASK_SIZE), c = p % MASK_SIZE;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= MASK_SIZE || cc < 0 || cc >= MASK_SIZE) continue;
        const j = rr * MASK_SIZE + cc;
        if (!seen[j] && mask[j] === cls) { seen[j] = 1; stack.push(j); }
      }
    }
    if (comp.length > 2) continue;
    const inComp = new Set(comp);
    const votes = new Array(CLASS_ORDER.length).fill(0);
    for (const p of comp) {
      const r = Math.floor(p / MASK_SIZE), c = p % MASK_SIZE;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= MASK_SIZE || cc < 0 || cc >= MASK_SIZE) continue;
        const j = rr * MASK_SIZE + cc;
        if (!inComp.has(j)) votes[mask[j]]++;
      }
    }
    let best = cls, bc = -1;
    for (let k = 0; k < votes.length; k++) if (votes[k] > bc) { bc = votes[k]; best = k; }
    for (const p of comp) out[p] = best;
  }
  return out;
}

function worldAtMask(r, c) { return { x: -WORLD_RADIUS + (c + 0.5) * MASK_CELL, z: -WORLD_RADIUS + (r + 0.5) * MASK_CELL }; }

// 1) Classificação por cor (mediana 3×3, CIELAB ΔE76, fora do elipse → MATA).
let mask = new Uint8Array(MASK_SIZE * MASK_SIZE);
for (let r = 0; r < MASK_SIZE; r++) for (let c = 0; c < MASK_SIZE; c++) {
  const { x: X, z: Z } = worldAtMask(r, c);
  const rr = Math.hypot(X, Z);
  if (rr > RING_OUTER) { mask[r * MASK_SIZE + c] = CLASS.MATA; continue; }
  const px = IMG_CENTER.x + (X / WORLD_RADIUS) * IMG_RADIUS.x;
  const py = IMG_CENTER.y + (Z / WORLD_RADIUS) * IMG_RADIUS.y;
  mask[r * MASK_SIZE + c] = classify(median3x3(px, py));
}
const rawCounts = countClasses(mask);

// 2) Maioria 3×3 → remoção de ruído.
mask = majority3x3(mask);
mask = removeTinyComponents(mask);

// 3) Faixa radial externa fechada em VERMELHO; fora → MATA; buracos vazios
// (MATA/NEVOA) dentro do anel são preenchidos de grama para não deixar
// grandes lacunas no chão da clareira.
for (let r = 0; r < MASK_SIZE; r++) for (let c = 0; c < MASK_SIZE; c++) {
  const { x: X, z: Z } = worldAtMask(r, c);
  const rr = Math.hypot(X, Z);
  const i = r * MASK_SIZE + c;
  if (rr >= RING_INNER && rr <= RING_OUTER) mask[i] = CLASS.VERMELHO;
  else if (rr > RING_OUTER) mask[i] = CLASS.MATA;
  else if (OUTSIDE_CLASSES.includes(mask[i])) mask[i] = CLASS.GRAMA;
}

// 4) Clareiras de piso nos postos, na base da árvore e na entrada sul.
const PADS = [
  ...POSTS.map((p) => ({ ...p, radius: PAD_RADIUS.post })),
  { ...CENTER, radius: PAD_RADIUS.center },
  { ...ENTRY, radius: PAD_RADIUS.entry },
];
for (let r = 0; r < MASK_SIZE; r++) for (let c = 0; c < MASK_SIZE; c++) {
  const { x: X, z: Z } = worldAtMask(r, c);
  if (PADS.some((p) => Math.hypot(X - p.x, Z - p.z) <= p.radius)) mask[r * MASK_SIZE + c] = CLASS.GRAMA;
}
const maskCounts = countClasses(mask);

// 5) Reamostragem para a grade de navegação (48×48, 0,75 m, mundo [-18,18]).
const nav = new Uint8Array(NAV_SIZE * NAV_SIZE);
function navCenter(r, c) { return { x: -NAV_HALF + (c + 0.5) * NAV_CELL, z: -NAV_HALF + (r + 0.5) * NAV_CELL }; }
function maskClassAtWorld(x, z) {
  const c = Math.floor((x + WORLD_RADIUS) / MASK_CELL), r = Math.floor((z + WORLD_RADIUS) / MASK_CELL);
  if (c < 0 || c >= MASK_SIZE || r < 0 || r >= MASK_SIZE) return CLASS.MATA;
  return mask[r * MASK_SIZE + c];
}
for (let r = 0; r < NAV_SIZE; r++) for (let c = 0; c < NAV_SIZE; c++) {
  const { x, z } = navCenter(r, c);
  const rad = Math.hypot(x, z);
  let cls;
  if (rad >= RING_INNER) {
    cls = rad <= RING_OUTER ? CLASS.VERMELHO : CLASS.MATA;
  } else {
    const votes = new Array(CLASS_ORDER.length).fill(0);
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx - 1.5) * NAV_CELL / 4;
      const pz = z + (sy - 1.5) * NAV_CELL / 4;
      const pr = Math.hypot(px, pz);
      if (pr >= RING_OUTER) votes[CLASS.MATA]++;
      else if (pr >= RING_INNER) votes[CLASS.VERMELHO]++;
      else votes[maskClassAtWorld(px, pz)]++;
    }
    let bi = 0;
    for (let k = 1; k < votes.length; k++) if (votes[k] > votes[bi]) bi = k;
    cls = bi;
  }
  nav[r * NAV_SIZE + c] = cls;
}
// Sem buracos vazios dentro da clareira: MATA/NEVOA só podem existir fora do anel.
for (let r = 0; r < NAV_SIZE; r++) for (let c = 0; c < NAV_SIZE; c++) {
  const { x, z } = navCenter(r, c);
  const i = r * NAV_SIZE + c;
  if (Math.hypot(x, z) < RING_INNER && OUTSIDE_CLASSES.includes(nav[i])) nav[i] = CLASS.GRAMA;
}
const navCounts = countClasses(nav);

function navIndexAt(x, z) {
  const c = Math.floor((x + NAV_HALF) / NAV_CELL), r = Math.floor((z + NAV_HALF) / NAV_CELL);
  if (r < 0 || r >= NAV_SIZE || c < 0 || c >= NAV_SIZE) return -1;
  return r * NAV_SIZE + c;
}
function navCellIndex(index) { return { row: Math.floor(index / NAV_SIZE), col: index % NAV_SIZE }; }
function isFloorClass(v) { return FLOOR_SET.has(v); }
function componentFrom(startIndex, predicate) {
  const seen = new Set([startIndex]);
  const stack = [startIndex];
  while (stack.length) {
    const p = stack.pop();
    const r = Math.floor(p / NAV_SIZE), c = p % NAV_SIZE;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= NAV_SIZE || cc < 0 || cc >= NAV_SIZE) continue;
      const j = rr * NAV_SIZE + cc;
      if (!seen.has(j) && predicate(j)) { seen.add(j); stack.push(j); }
    }
  }
  return seen;
}

const centerIndex = navIndexAt(CENTER.x, CENTER.z);
const entryIndex = navIndexAt(ENTRY.x, ENTRY.z);
const mainFloor = componentFrom(centerIndex, (i) => isFloorClass(nav[i]));
if (!isFloorClass(nav[centerIndex])) throw new Error('O centro não ficou em piso');
if (!mainFloor.has(entryIndex)) throw new Error('A entrada sul não ficou na componente principal de piso');
for (const post of POSTS) {
  const pi = navIndexAt(post.x, post.z);
  if (pi < 0 || !isFloorClass(nav[pi]) || !mainFloor.has(pi)) throw new Error(`${post.name} não ficou na componente principal de piso`);
}
let floorTotal = 0;
for (const v of nav) if (isFloorClass(v)) floorTotal++;

// Anel fechado: mesmo ignorando obstáculos, o centro não pode alcançar o
// limite externo atravessando células que não sejam VERMELHO.
{
  const seen = new Set([centerIndex]);
  const stack = [centerIndex];
  let leaked = false;
  while (stack.length) {
    const p = stack.pop();
    const r = Math.floor(p / NAV_SIZE), c = p % NAV_SIZE;
    if (r === 0 || r === NAV_SIZE - 1 || c === 0 || c === NAV_SIZE - 1) leaked = true;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= NAV_SIZE || cc < 0 || cc >= NAV_SIZE) continue;
      const j = rr * NAV_SIZE + cc;
      if (!seen.has(j) && nav[j] !== CLASS.VERMELHO) { seen.add(j); stack.push(j); }
    }
  }
  if (leaked) throw new Error('O anel vermelho ficou aberto na grade de navegação');
}

// 6) Colisores simplificados: agrupa células de obstáculo em retângulos
// gulosos (mesma ideia das paredes da grade), limitando a contagem.
function boxesFor(isBlocked) {
  const used = new Uint8Array(NAV_SIZE * NAV_SIZE);
  const out = [];
  for (let r = 0; r < NAV_SIZE; r++) for (let c = 0; c < NAV_SIZE; c++) {
    if (!isBlocked(r * NAV_SIZE + c) || used[r * NAV_SIZE + c]) continue;
    let c1 = c;
    while (c1 < NAV_SIZE && isBlocked(r * NAV_SIZE + c1) && !used[r * NAV_SIZE + c1]) c1++;
    let r1 = r;
    while (r1 < NAV_SIZE) {
      let ok = true;
      for (let cc = c; cc < c1; cc++) if (!isBlocked(r1 * NAV_SIZE + cc) || used[r1 * NAV_SIZE + cc]) { ok = false; break; }
      if (!ok) break;
      r1++;
    }
    for (let rr = r; rr < r1; rr++) for (let cc = c; cc < c1; cc++) used[rr * NAV_SIZE + cc] = 1;
    out.push({ r, c, r1, c1 });
  }
  return out;
}
const boxCells = boxesFor((i) => OBSTACLE_SET.has(nav[i]));
const OBSTACLE_BOXES = boxCells.map((b) => {
  const votes = new Array(CLASS_ORDER.length).fill(0);
  for (let r = b.r; r < b.r1; r++) for (let c = b.c; c < b.c1; c++) votes[nav[r * NAV_SIZE + c]]++;
  let bi = 0;
  for (let k = 0; k < votes.length; k++) if (votes[k] > votes[bi]) bi = k;
  return {
    kind: CLASS_ORDER[bi].toLowerCase(),
    minX: +(-NAV_HALF + b.c * NAV_CELL).toFixed(3),
    maxX: +(-NAV_HALF + b.c1 * NAV_CELL).toFixed(3),
    minZ: +(-NAV_HALF + b.r * NAV_CELL).toFixed(3),
    maxZ: +(-NAV_HALF + b.r1 * NAV_CELL).toFixed(3),
  };
});
if (OBSTACLE_BOXES.length > OBSTACLE_LIMIT) throw new Error(`Colisores demais: ${OBSTACLE_BOXES.length} > ${OBSTACLE_LIMIT}`);
// Confere que as caixas cobrem exatamente as células de obstáculo, sem invadir piso.
{
  const cover = new Int16Array(NAV_SIZE * NAV_SIZE);
  for (const b of OBSTACLE_BOXES) {
    const c0 = Math.round((b.minX + NAV_HALF) / NAV_CELL), c1 = Math.round((b.maxX + NAV_HALF) / NAV_CELL);
    const r0 = Math.round((b.minZ + NAV_HALF) / NAV_CELL), r1 = Math.round((b.maxZ + NAV_HALF) / NAV_CELL);
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) cover[r * NAV_SIZE + c]++;
  }
  for (let i = 0; i < nav.length; i++) {
    if (OBSTACLE_SET.has(nav[i]) !== (cover[i] > 0)) throw new Error(`Caixa de obstáculo não cobre exatamente a célula ${i}`);
    if (cover[i] > 1) throw new Error('Caixas de obstáculo sobrepostas');
  }
}

const STATS = {
  floorCells: floorTotal,
  mainFloorCells: mainFloor.size,
  floorComponentsMainRatio: +(mainFloor.size / floorTotal).toFixed(3),
  obstacleBoxes: OBSTACLE_BOXES.length,
  obstacleLimit: OBSTACLE_LIMIT,
  maskCells: MASK_SIZE * MASK_SIZE,
  navCells: NAV_SIZE * NAV_SIZE,
};

function b64(data) { return Buffer.from(data).toString('base64'); }
const arr = (values) => '[' + values.map((v) => JSON.stringify(v)).join(', ') + ']';
const generated = `// ARQUIVO GERADO por tools/build-phase3-mask.mjs — não editar à mão.
// Classificação da room 3 (768×768) por cor de referência em CIELAB (ΔE76),
// a partir de assets/reference/levels/room 3.jpeg.
// Linha 0 = norte (Z=-16); coluna 0 = oeste (X=-16).

export const MASK_SIZE = ${MASK_SIZE};
export const MASK_CELL = ${MASK_CELL};
export const WORLD_RADIUS = ${WORLD_RADIUS};
export const RING_INNER = ${RING_INNER};
export const RING_OUTER = ${RING_OUTER};
export const NAV_SIZE = ${NAV_SIZE};
export const NAV_CELL = ${NAV_CELL};
export const NAV_HALF = ${NAV_HALF};
export const FLOOR_Y = 10.2;
export const OBSTACLE_LIMIT = ${OBSTACLE_LIMIT};

export const CLASS_ORDER = ${arr(CLASS_ORDER)};
export const CLASS = ${JSON.stringify(CLASS, null, 2)};
export const FLOOR_CLASSES = ${arr(FLOOR_CLASSES)};
export const OBSTACLE_CLASSES = ${arr(OBSTACLE_CLASSES)};
export const OUTSIDE_CLASSES = ${arr(OUTSIDE_CLASSES)};
export const LEGEND = ${JSON.stringify(LEGEND, null, 2)};

export const POSTS = ${JSON.stringify(POSTS, null, 2)};
export const CENTER = ${JSON.stringify(CENTER)};
export const ENTRY = ${JSON.stringify(ENTRY)};

function fromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// 160×160, células de 0,2 m (classe numérica de CLASS_ORDER).
export const MASK = fromBase64('${b64(mask)}');
// 48×48, células de 0,75 m, mundo [-18, 18].
export const NAV = fromBase64('${b64(nav)}');
// Retângulos simplificados (máximo ${OBSTACLE_LIMIT}): cada um bloqueia pés/flechas/visão.
export const OBSTACLE_BOXES = ${JSON.stringify(OBSTACLE_BOXES, null, 2)};

export const PHASE3_STATS = ${JSON.stringify(STATS, null, 2)};

export function isFloorClass(value) {
  return FLOOR_CLASSES.includes(value);
}

export function navIndexAt(x, z) {
  const c = Math.floor((x + NAV_HALF) / NAV_CELL);
  const r = Math.floor((z + NAV_HALF) / NAV_CELL);
  if (r < 0 || r >= NAV_SIZE || c < 0 || c >= NAV_SIZE) return -1;
  return r * NAV_SIZE + c;
}

export function navCellCenter(index) {
  const r = Math.floor(index / NAV_SIZE), c = index % NAV_SIZE;
  return { x: -NAV_HALF + (c + 0.5) * NAV_CELL, z: -NAV_HALF + (r + 0.5) * NAV_CELL, row: r, col: c };
}

export function navClassAt(x, z) {
  const i = navIndexAt(x, z);
  return i < 0 ? null : NAV[i];
}

export function isWalkableNav(x, z) {
  const v = navClassAt(x, z);
  return v !== null && isFloorClass(v);
}

// Componente conexa de piso que contém (x,z) (4-vizinha), como Set de índices.
export function floorComponentAt(x, z) {
  const start = navIndexAt(x, z);
  if (start < 0 || !isFloorClass(NAV[start])) return new Set();
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const p = stack.pop();
    const r = Math.floor(p / NAV_SIZE), c = p % NAV_SIZE;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= NAV_SIZE || cc < 0 || cc >= NAV_SIZE) continue;
      const j = rr * NAV_SIZE + cc;
      if (!seen.has(j) && isFloorClass(NAV[j])) { seen.add(j); stack.push(j); }
    }
  }
  return seen;
}
`;
fs.writeFileSync(OUT, generated);

// Preview de depuração: 160×160 ampliado 4× com as cores de referência.
const colors = Object.fromEntries(LEGEND.map((e) => [e.key, hexToRgb(e.colors[0])]));
const SWATCH = 56;
const preview = new PNG({ width: MASK_SIZE * 4, height: MASK_SIZE * 4 + SWATCH });
for (let r = 0; r < MASK_SIZE; r++) for (let c = 0; c < MASK_SIZE; c++) {
  const [R, G, B] = colors[CLASS_ORDER[mask[r * MASK_SIZE + c]]];
  for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
    const i = ((r * 4 + dy) * preview.width + c * 4 + dx) * 4;
    preview.data[i] = R; preview.data[i + 1] = G; preview.data[i + 2] = B; preview.data[i + 3] = 255;
  }
}
// Faixa inferior: uma amostra de cada cor de referência, na ordem de CLASS_ORDER.
for (let k = 0; k < CLASS_ORDER.length; k++) {
  const [R, G, B] = colors[CLASS_ORDER[k]];
  for (let y = 0; y < SWATCH; y++) for (let x = 0; x < 64; x++) {
    const i = (((MASK_SIZE * 4 + y) * preview.width) + k * 64 + x) * 4;
    preview.data[i] = R; preview.data[i + 1] = G; preview.data[i + 2] = B; preview.data[i + 3] = 255;
  }
}
fs.writeFileSync(PREVIEW, PNG.sync.write(preview));
const navPreview = new PNG({ width: NAV_SIZE * 10, height: NAV_SIZE * 10 });
for (let r = 0; r < NAV_SIZE; r++) for (let c = 0; c < NAV_SIZE; c++) {
  let [R, G, B] = colors[CLASS_ORDER[nav[r * NAV_SIZE + c]]];
  if (isFloorClass(nav[r * NAV_SIZE + c])) { R = Math.min(255, R + 8); G = Math.min(255, G + 8); B = Math.min(255, B + 2); }
  for (let dy = 0; dy < 10; dy++) for (let dx = 0; dx < 10; dx++) {
    const i = ((r * 10 + dy) * navPreview.width + c * 10 + dx) * 4;
    navPreview.data[i] = R; navPreview.data[i + 1] = G; navPreview.data[i + 2] = B; navPreview.data[i + 3] = 255;
  }
}
fs.writeFileSync(NAV_PREVIEW, PNG.sync.write(navPreview));

console.log('Classificação bruta:', rawCounts);
console.log('Máscara final (160×160):', maskCounts);
console.log('NAV final (48×48):', navCounts);
console.log('Piso:', floorTotal, 'células; componente principal:', mainFloor.size, `(${STATS.floorComponentsMainRatio})`);
console.log('Postos:', POSTS.map((p) => `${p.name}=(${p.x},${p.z})`).join(' | '));
console.log('Entrada:', ENTRY, 'centro:', CENTER);
console.log('Colisores de obstáculo:', OBSTACLE_BOXES.length, `(limite ${OBSTACLE_LIMIT})`);
console.log('Gerado:', path.relative(ROOT, OUT));
console.log('Preview:', path.relative(ROOT, PREVIEW), 'e', path.relative(ROOT, NAV_PREVIEW));
