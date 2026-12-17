import { CAMPAIGN_MAPS, CAMPAIGN_MAP_ORDER } from '../src/levels/maps.js';
import { parseGrid, bfsReachable, hasReachableCell, cellIsPassable } from '../src/levels/grid.js';

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const countChar = (map, ch) => map.rows.reduce((n, row) => n + [...row].filter((c) => c === ch).length, 0);

const porao = parseGrid(CAMPAIGN_MAPS.porao.rows, CAMPAIGN_MAPS.porao);
const casa = parseGrid(CAMPAIGN_MAPS.casa.rows, CAMPAIGN_MAPS.casa);

for (const [name, map] of [['porao', porao], ['casa', casa]]) {
  check(map.width === 24 && map.height === 24, `${name} deveria ter 24 colunas e 24 linhas`);
  check(map.rows.every((row) => row.length === 24), `${name} deveria manter 24 caracteres por linha`);
  check(map.spawns.length === 1, `${name} deveria ter exatamente um S`);
  check(map.archers.length === 8, `${name} deveria ter 8 A`);
  check(map.wallColliders.length > 0 && map.colliders === map.wallColliders, `${name} deveria montar colisores de parede`);
  const wallCells = countChar(map, '#');
  const covered = new Set();
  for (let r = 0; r < map.height; r++) {
    for (let c = 0; c < map.width; c++) {
      if (map.cells[r][c] !== '#') continue;
      if (map.wallColliders.some((b) => b.minX <= c * map.cellSize && b.maxX >= (c + 1) * map.cellSize && b.minZ <= r * map.cellSize && b.maxZ >= (r + 1) * map.cellSize)) {
        covered.add(r * map.width + c);
      }
    }
  }
  check(covered.size === wallCells, `${name}: todos os # deveriam estar cobertos por AABB`);
  check(map.wallColliders.every((b) => b.y0 < b.y1 && b.minX < b.maxX && b.minZ < b.maxZ), `${name}: AABB inválida`);
  check(cellIsPassable('#') === false && cellIsPassable(' ') === true && cellIsPassable('A') === true, `${name}: regras básicas de piso inválidas`);
}

check(countChar(porao, 'E') === 2 && porao.exits.length === 2, 'o Porão deveria manter os dois E da grade');
check(countChar(porao, 'G') === 0 && countChar(porao, 'K') === 0, 'o Porão não deveria ter G/K');
const poraoReach = bfsReachable(porao, 'S', {});
check(hasReachableCell(porao, poraoReach, 'E'), 'BFS do Porão deveria alcançar E');
check(poraoReach.size === 261, `o Porão deveria alcançar 261 células; veio ${poraoReach.size}`);

check(casa.locks.length === 1 && casa.gates.length === 6, 'a Casa deveria ter 1 K e 6 G');
const casaS = casa.spawn, casaK = casa.locks[0];
check(Math.abs(casaS.row - casaK.row) + Math.abs(casaS.col - casaK.col) === 1, 'S deveria ser adjacente a K');
const casaClosed = bfsReachable(casa, 'S', {});
check(casaClosed.size === 1 && !hasReachableCell(casa, casaClosed, 'E'), 'com K trancado, S não deveria alcançar E');
const casaOpen = bfsReachable(casa, 'S', { openLocks: true });
check(hasReachableCell(casa, casaOpen, 'E'), 'com K destravado, BFS deveria alcançar E');
check(casaOpen.has(casaK.row * casa.width + casaK.col), 'K destravado deveria ser piso transitável');
check(casa.gates.every((g) => !casaOpen.has(g.row * casa.width + g.col)), 'G não deveria ser atravessável a pé');
check(casaOpen.size === 248, `com K destravado e G bloqueando, a BFS deveria alcançar 248 células; veio ${casaOpen.size}`);

let rejected = false;
try { parseGrid(['###', '##']); } catch { rejected = true; }
check(rejected, 'o parser deveria rejeitar grades com linhas de largura diferente');

if (failures.length) {
  console.log('\nFALHAS:');
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
console.log('✔ Mapas ASCII passaram: 24×24, AABB, S/E/K/G/A, BFS do Porão e da Casa.');
