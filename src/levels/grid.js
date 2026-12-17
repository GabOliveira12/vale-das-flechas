// Parser das grades ASCII da campanha. As paredes viram caixas AABB (os
// mesmos colliders do runtime), e S/E/K/G/A viram dados de gameplay.
const VALID_CELLS = new Set(['#', ' ', 'S', 'E', 'G', 'K', 'A']);

export function cellToWorld(map, row, col) {
  const cs = map.cellSize;
  return {
    x: col * cs + cs / 2,
    z: row * cs + cs / 2,
    y: map.floorY,
  };
}

export function cellIsPassable(ch, options = {}) {
  if (ch === '#') return false;
  if (ch === 'G') return !!options.openGates;
  if (ch === 'K') return !!options.openLocks;
  return true;
}

function buildWallColliders(cells, width, height, cellSize, floorY, ceilingY) {
  const visited = Array.from({ length: height }, () => new Array(width).fill(false));
  const colliders = [];
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      if (cells[r][c] !== '#' || visited[r][c]) continue;
      let c1 = c;
      while (c1 < width && cells[r][c1] === '#' && !visited[r][c1]) c1++;
      let r1 = r;
      while (r1 < height) {
        let ok = true;
        for (let cc = c; cc < c1; cc++) {
          if (cells[r1][cc] !== '#' || visited[r1][cc]) { ok = false; break; }
        }
        if (!ok) break;
        r1++;
      }
      for (let rr = r; rr < r1; rr++) {
        for (let cc = c; cc < c1; cc++) visited[rr][cc] = true;
      }
      colliders.push({
        kind: 'box',
        minX: c * cellSize, maxX: c1 * cellSize,
        minZ: r * cellSize, maxZ: r1 * cellSize,
        y0: floorY, y1: ceilingY,
      });
    }
  }
  return colliders;
}

export function parseGrid(rows, options = {}) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Grade vazia');
  const cellSize = options.cellSize !== undefined ? options.cellSize : 1.5;
  const floorY = options.floorY !== undefined ? options.floorY : 0;
  const ceilingY = options.ceilingY !== undefined ? options.ceilingY : floorY + 4;
  const height = rows.length;
  const width = rows[0].length;
  if (!width) throw new Error('Grade sem colunas');
  for (let r = 0; r < height; r++) {
    if (typeof rows[r] !== 'string' || rows[r].length !== width) {
      throw new Error(`Linha ${r} com largura ${rows[r]?.length}; esperado ${width}`);
    }
    for (let c = 0; c < width; c++) {
      if (!VALID_CELLS.has(rows[r][c])) throw new Error(`Célula inválida "${rows[r][c]}" em (${r},${c})`);
    }
  }
  const cells = rows.map((row) => row.split(''));
  const map = {
    id: options.id || 'mapa',
    name: options.name || options.id || 'Mapa',
    width, height, cellSize, floorY, ceilingY,
    rows: rows.slice(),
    cells,
    spawns: [], exits: [], archers: [], gates: [], locks: [],
    wallColliders: [],
    colliders: [],
  };
  let lockCount = 0;
  let gateCount = 0;
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const ch = cells[r][c];
      if (ch === ' ') continue;
      const pos = cellToWorld(map, r, c);
      const item = { row: r, col: c, ...pos };
      if (ch === 'S') map.spawns.push(item);
      else if (ch === 'E') map.exits.push(item);
      else if (ch === 'A') map.archers.push(item);
      else if (ch === 'G') {
        gateCount++;
        map.gates.push({ ...item, id: `grade-${gateCount}`, box: {
          kind: 'box', minX: c * cellSize, maxX: (c + 1) * cellSize,
          minZ: r * cellSize, maxZ: (r + 1) * cellSize, y0: floorY, y1: ceilingY,
        } });
      } else if (ch === 'K') {
        lockCount++;
        map.locks.push({ ...item, id: lockCount === 1 ? (options.lockId || 'cadeado') : `${options.lockId || 'cadeado'}-${lockCount}`, locked: true,
          box: { kind: 'box', minX: c * cellSize, maxX: (c + 1) * cellSize,
            minZ: r * cellSize, maxZ: (r + 1) * cellSize, y0: floorY, y1: ceilingY } });
      }
    }
  }
  map.spawn = map.spawns[0] || null;
  map.exit = map.exits[0] || null;
  map.wallColliders = buildWallColliders(cells, width, height, cellSize, floorY, ceilingY);
  map.colliders = map.wallColliders;
  return map;
}

function findCell(map, ch) {
  for (let r = 0; r < map.height; r++) {
    for (let c = 0; c < map.width; c++) if (map.cells[r][c] === ch) return r * map.width + c;
  }
  return -1;
}

// Retorna os índices (row*width+col) alcançáveis a partir de S (ou de uma
// célula inicial), respeitando # e, por padrão, também G/K.
export function bfsReachable(map, start = 'S', options = {}) {
  const seen = new Set();
  let startIndex;
  if (start && typeof start === 'object') startIndex = start.row * map.width + start.col;
  else if (typeof start === 'number') startIndex = start;
  else startIndex = findCell(map, start || 'S');
  if (startIndex < 0) return seen;
  const passable = (r, c) => cellIsPassable(map.cells[r][c], options);
  if (!passable(Math.floor(startIndex / map.width), startIndex % map.width)) return seen;
  const queue = [startIndex];
  seen.add(startIndex);
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    const r = Math.floor(idx / map.width), c = idx % map.width;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= map.height || nc < 0 || nc >= map.width) continue;
      const ni = nr * map.width + nc;
      if (seen.has(ni) || !passable(nr, nc)) continue;
      seen.add(ni);
      queue.push(ni);
    }
  }
  return seen;
}

export function hasReachableCell(map, visited, ch = 'E') {
  for (let r = 0; r < map.height; r++) {
    for (let c = 0; c < map.width; c++) if (map.cells[r][c] === ch && visited.has(r * map.width + c)) return true;
  }
  return false;
}
