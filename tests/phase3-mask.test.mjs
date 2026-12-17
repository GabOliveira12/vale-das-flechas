import fs from 'node:fs';
import {
  MASK, NAV, MASK_SIZE, NAV_SIZE, NAV_CELL, NAV_HALF, WORLD_RADIUS,
  RING_INNER, RING_OUTER, FLOOR_Y, OBSTACLE_LIMIT, OBSTACLE_BOXES,
  CLASS, CLASS_ORDER, LEGEND, FLOOR_CLASSES, OBSTACLE_CLASSES,
  POSTS, CENTER, ENTRY, PHASE3_STATS,
  isFloorClass, navIndexAt, navClassAt, floorComponentAt,
} from '../src/levels/phase3-mask.js';

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const sameSet = (a, b) => a.length === b.length && a.every((v) => b.includes(v));

// 1) Legenda/paleta esperadas do PLANO §5.2.
const EXPECTED = {
  MATA: ['#182227', '#192f2e', '#203d36'],
  FOLHAGEM: ['#2c4c41', '#39614c', '#4d765d'],
  GRAMA: ['#659f48'],
  TRILHA: ['#e9cd63'],
  VERMELHO: ['#e36859', '#873a36'],
  PEDRA: ['#997e63', '#738e7d'],
  TRONCO: ['#392326', '#5a3f30'],
  NEVOA: ['#85ac9a', '#a1c7b5'],
  OSSO: ['#d8cfb2'],
  LARANJA: ['#e79d5f'],
};
check(LEGEND.length === 10, 'a legenda deveria ter 10 classes');
for (const [key, colors] of Object.entries(EXPECTED)) {
  const entry = LEGEND.find((e) => e.key === key);
  check(!!entry, `faltou a classe ${key} na legenda`);
  if (entry) {
    check(sameSet(entry.colors, colors), `${key} deveria usar as cores de referência do PLANO`);
    check(entry.classId === CLASS[key], `${key} deveria ter o id numérico correspondente`);
  }
}
check(LEGEND.filter((e) => e.floor).length === 4, 'piso deveria ser GRAMA+TRILHA+OSSO+LARANJA');
check(LEGEND.filter((e) => e.obstacle).length === 3, 'obstáculos deveriam ser FOLHAGEM+PEDRA+TRONCO');
check(MASK_SIZE === 160 && MASK.length === 160 * 160, 'máscara deveria ser 160×160');
check(NAV_SIZE === 48 && NAV.length === 48 * 48, 'nav deveria ser 48×48');
check(NAV_CELL === 0.75 && WORLD_RADIUS === 16 && FLOOR_Y === 10.2, 'escala/altura esperadas da Fase 3');

// 2) Piso: componente principal inclui entrada sul, centro e os quatro postos.
const main = floorComponentAt(CENTER.x, CENTER.z);
let floorCount = 0;
for (const v of NAV) if (isFloorClass(v)) floorCount++;
check(main.size === PHASE3_STATS.mainFloorCells, 'o tamanho publicado da componente principal deveria bater com a BFS');
check(main.size / floorCount >= 0.95, `quase todo o piso deveria estar na componente principal (${main.size}/${floorCount})`);
for (const [label, p] of [['centro', CENTER], ['entrada sul', ENTRY], ...POSTS.map((v) => [v.name, v])]) {
  const i = navIndexAt(p.x, p.z);
  check(i >= 0 && isFloorClass(NAV[i]), `${label} deveria estar em célula de piso`);
  check(main.has(i), `${label} deveria estar na componente principal de piso`);
}
check(POSTS.length === 4, 'deveria haver quatro postos');
check(new Set(POSTS.map((p) => p.id)).size === 4, 'os quatro postos deveriam ter ids distintos');
for (const p of POSTS) {
  const d = Math.hypot(p.x, p.z);
  check(d >= 9 && d <= 13, `${p.name} deveria ficar entre 9 e 13 m do centro (veio ${d.toFixed(2)})`);
}
check(ENTRY.z > 12, 'a entrada deveria ficar no sul da clareira');

// 3) Sem buracos vazios grandes: nenhuma célula MATA/NEVOA dentro do anel e
// a segunda componente de piso é minúscula.
let interiorEmptyMASK = 0, interiorEmptyNAV = 0;
for (let r = 0; r < MASK_SIZE; r++) for (let c = 0; c < MASK_SIZE; c++) {
  const x = -WORLD_RADIUS + (c + 0.5) * 0.2, z = -WORLD_RADIUS + (r + 0.5) * 0.2;
  if (Math.hypot(x, z) < RING_INNER && [CLASS.MATA, CLASS.NEVOA].includes(MASK[r * MASK_SIZE + c])) interiorEmptyMASK++;
}
for (let r = 0; r < NAV_SIZE; r++) for (let c = 0; c < NAV_SIZE; c++) {
  const x = -NAV_HALF + (c + 0.5) * NAV_CELL, z = -NAV_HALF + (r + 0.5) * NAV_CELL;
  if (Math.hypot(x, z) < RING_INNER && [CLASS.MATA, CLASS.NEVOA].includes(NAV[r * NAV_SIZE + c])) interiorEmptyNAV++;
}
check(interiorEmptyMASK === 0 && interiorEmptyNAV === 0, 'não deveria haver buracos vazios (MATA/NEVOA) dentro do anel');
const seen = new Uint8Array(NAV_SIZE * NAV_SIZE);
const compSizes = [];
for (let i = 0; i < NAV.length; i++) {
  if (seen[i] || !isFloorClass(NAV[i])) continue;
  let n = 0; const stack = [i]; seen[i] = 1;
  while (stack.length) {
    const p = stack.pop(); n++;
    const r = Math.floor(p / NAV_SIZE), c = p % NAV_SIZE;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= NAV_SIZE || cc < 0 || cc >= NAV_SIZE) continue;
      const j = rr * NAV_SIZE + cc;
      if (!seen[j] && isFloorClass(NAV[j])) { seen[j] = 1; stack.push(j); }
    }
  }
  compSizes.push(n);
}
compSizes.sort((a, b) => b - a);
check(compSizes[0] === main.size && compSizes[1] <= 20, `as demais componentes de piso deveriam ser pequenas (segunda=${compSizes[1]})`);

// 4) Anel vermelho fechado: mesmo ignorando obstáculos, não se sai do centro
// por células não-vermelhas.
{
  const start = navIndexAt(CENTER.x, CENTER.z);
  const seenRing = new Set([start]);
  const stack = [start];
  let leaked = false;
  while (stack.length) {
    const p = stack.pop();
    const r = Math.floor(p / NAV_SIZE), c = p % NAV_SIZE;
    if (r === 0 || r === NAV_SIZE - 1 || c === 0 || c === NAV_SIZE - 1) leaked = true;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= NAV_SIZE || cc < 0 || cc >= NAV_SIZE) continue;
      const j = rr * NAV_SIZE + cc;
      if (!seenRing.has(j) && NAV[j] !== CLASS.VERMELHO) { seenRing.add(j); stack.push(j); }
    }
  }
  check(!leaked, 'o anel vermelho deveria ser fechado na grade de navegação');
}
let ringCells = 0;
for (const v of NAV) if (v === CLASS.VERMELHO) ringCells++;
check(ringCells > 100, 'o anel vermelho deveria ocupar a faixa externa da grade');

// 5) Colisores simplificados: <=180, cobrindo exatamente os obstáculos.
check(OBSTACLE_BOXES.length > 0 && OBSTACLE_BOXES.length <= OBSTACLE_LIMIT,
  `colisores simplificados deveriam ficar dentro do limite (${OBSTACLE_BOXES.length}/${OBSTACLE_LIMIT})`);
check(OBSTACLE_BOXES.length === PHASE3_STATS.obstacleBoxes, 'contagem publicada de colisores deveria bater');
const cover = new Uint8Array(NAV_SIZE * NAV_SIZE);
for (const b of OBSTACLE_BOXES) {
  check(['folhagem', 'pedra', 'tronco'].includes(b.kind), `tipo de obstáculo inesperado: ${b.kind}`);
  check(b.maxX > b.minX && b.maxZ > b.minZ, 'AABB de obstáculo inválida');
  const c0 = Math.round((b.minX + NAV_HALF) / NAV_CELL), c1 = Math.round((b.maxX + NAV_HALF) / NAV_CELL);
  const r0 = Math.round((b.minZ + NAV_HALF) / NAV_CELL), r1 = Math.round((b.maxZ + NAV_HALF) / NAV_CELL);
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) cover[r * NAV_SIZE + c]++;
}
for (let i = 0; i < NAV.length; i++) {
  const obs = OBSTACLE_CLASSES.includes(NAV[i]);
  if (obs !== (cover[i] === 1)) { check(false, 'as caixas deveriam cobrir exatamente as células de obstáculo, sem sobrepor'); break; }
}

// 6) A cena da Floresta não pode ler o terreno do vale.
const florestaSource = fs.readFileSync(new URL('../src/levels/floresta.js', import.meta.url), 'utf8');
check(!/shared\.world|verticalWorld|PlayerStart|playerGroundHeight|terrainHeight\s*\(/.test(florestaSource),
  'a Floresta não deveria referenciar o terreno/colisores do vale');
check(/createCircularBounds|createLevelRuntime/.test(florestaSource), 'a Floresta deveria usar o runtime próprio de nível');

if (failures.length) {
  console.log('\nFALHAS:');
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
console.log(`✔ Máscara da Fase 3 passou: legenda 10 classes, piso ${main.size}/${floorCount} conectado, 4 postos, anel fechado, ${OBSTACLE_BOXES.length}/${OBSTACLE_LIMIT} AABBs.`);
