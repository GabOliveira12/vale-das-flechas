// Colisão com o cenário: alturas de apoio, limites de decks e sólidos
// que bloqueiam linha de visão e flechas.
import * as THREE from 'three';
import { highestSurfaceAt, surfaceYAt } from './vertical.js';
import { shared } from './state.js';

// Altura de apoio: terreno/água do vale ou uma das superfícies verticais
// (degraus, decks, pontes, pisos de casa) que não passe de maxY.
export function supportHeightAt(x, z, maxY) {
  let best = shared.level.groundAt(x, z);
  const sy = highestSurfaceAt(shared.level.surfaces, x, z, maxY);
  if (sy > best) best = sy;
  return best;
}

// Se o jogador está em um deck com guarda-corpo registrado, devolve a
// superfície e os vãos; usado para o rail invisível das bordas.
export function deckRimAt(x, z, ground) {
  for (const s of shared.level.surfaces) {
    if (s.kind !== 'circle' || !s.rimGaps) continue;
    if (Math.abs(s.y - ground) > 0.02) continue;
    const dx = x - s.x, dz = z - s.z;
    const r = Math.hypot(dx, dz);
    if (r > s.r + 0.25) continue;
    const a = Math.atan2(dz, dx);
    for (const g of s.rimGaps) {
      const d = Math.abs(((a - g + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
      if (d < (s.rimGapHalf || 0.28)) return null; // vão de passagem
    }
    return s;
  }
  return null;
}

// Devolve a hélice em que o jogador está pisando (se o piso escolhido veio
// de um degrau, e não de um deck/ponte de mesma altura). Serve para o trilho
// invisível que impede cair para fora da escada ao subir.
export function activeHelixAt(x, z, maxY, ground) {
  for (const s of shared.level.surfaces) {
    if (s.kind === 'helix') continue;
    const y = surfaceYAt(s, x, z, maxY);
    if (y !== null && Math.abs(y - ground) < 0.02) return null;
  }
  let best = -Infinity, bs = null;
  for (const s of shared.level.surfaces) {
    if (s.kind !== 'helix') continue;
    const y = surfaceYAt(s, x, z, maxY);
    if (y !== null && y > best) { best = y; bs = s; }
  }
  return bs && Math.abs(best - ground) < 0.02 ? bs : null;
}

// Colisores antigos são objetos do chão; os novos (paredes de casas, postes,
// troncos) trazem y0/y1. Assim um deck a 30 m não esbarra em uma árvore do
// térreo, e uma casa suspensa não vira parede invisível lá embaixo.
export function colliderYRange(c) {
  if (c.y0 !== undefined && c.y1 !== undefined) return { y0: c.y0, y1: c.y1 };
  const bx = c.x !== undefined ? c.x : (c.minX + c.maxX) / 2;
  const bz = c.z !== undefined ? c.z : (c.minZ + c.maxZ) / 2;
  const g = shared.level.terrainAt(bx, bz);
  const br = c.r !== undefined ? c.r : Math.max((c.maxX - c.minX) / 2, (c.maxZ - c.minZ) / 2);
  return {
    y0: c.y0 === undefined ? g - 3 : c.y0,
    y1: c.y1 === undefined ? g + (br > 1.2 ? 18 : 4.8) : c.y1,
  };
}

export function colliderActiveAtY(c, y) {
  const r = colliderYRange(c);
  return y >= r.y0 && y <= r.y1;
}

function isBoxCollider(c) {
  return c.kind === 'box' || c.maxX !== undefined;
}

// Empurra um círculo (jogador/inimigo) para fora de um colisor ativo.
export function pushOutOfSolids(pos, radius, y) {
  for (const c of shared.level.colliders) {
    if (!colliderActiveAtY(c, y)) continue;
    if (isBoxCollider(c)) {
      const nx = Math.max(c.minX, Math.min(c.maxX, pos.x));
      const nz = Math.max(c.minZ, Math.min(c.maxZ, pos.z));
      const dx = pos.x - nx, dz = pos.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = (radius - d) / d;
        pos.x += dx * push;
        pos.z += dz * push;
      } else {
        // Centro dentro da caixa: sai pelo lado mais próximo.
        const dl = pos.x - c.minX, dr = c.maxX - pos.x;
        const dn = pos.z - c.minZ, df = c.maxZ - pos.z;
        const side = Math.min(dl, dr, dn, df);
        if (side === dl) pos.x = c.minX - radius;
        else if (side === dr) pos.x = c.maxX + radius;
        else if (side === dn) pos.z = c.minZ - radius;
        else pos.z = c.maxZ + radius;
      }
    } else {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const min = radius + c.r;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.001;
        const push = (min - d) / d;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }
  }
}

// Sólidos do cenário: colisores cilíndricos (troncos, postes, paredes,
// rochas) e superfícies de decks/pisos/pontes/degraus. Usado tanto pela
// linha de visão dos inimigos quanto pelas flechas.
function closestPointParam(ax, az, bx, bz, cx, cz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  return ((cx - ax) * dx + (cz - az) * dz) / l2;
}

export function firstSolidHitInfo(a, b, includeSurfaces = true) {
  let bestT = Infinity;
  let blocker = null;
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const colliders = shared.level.colliders;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    // Grades de canil: bloqueiam pés (pushOutOfSolids), mas têm vãos para
    // flechas e linha de visão. Ver casa.js (blocksProjectiles: false).
    if (c.blocksProjectiles === false) continue;
    if (isBoxCollider(c)) {
      const ys = colliderYRange(c);
      let tmin = 0, tmax = 1;
      let miss = false;
      const lo = [c.minX, ys.y0, c.minZ];
      const hi = [c.maxX, ys.y1, c.maxZ];
      const orig = [a.x, a.y, a.z];
      const delta = [dx, dy, dz];
      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(delta[axis]) < 1e-9) {
          if (orig[axis] < lo[axis] || orig[axis] > hi[axis]) { miss = true; break; }
          continue;
        }
        let t1 = (lo[axis] - orig[axis]) / delta[axis];
        let t2 = (hi[axis] - orig[axis]) / delta[axis];
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) { miss = true; break; }
      }
      if (!miss && tmin >= 0 && tmin <= 1 && tmin < bestT) {
        bestT = tmin;
        blocker = {
          kind: 'collider', shape: 'box', index: i,
          minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ,
          y0: ys.y0, y1: ys.y1,
        };
      }
      continue;
    }
    if (l2 < 1e-9) continue;
    const t = closestPointParam(a.x, a.z, b.x, b.z, c.x, c.z);
    const px = a.x + dx * t, pz = a.z + dz * t;
    const r = c.r + 0.02;
    const d2 = (px - c.x) * (px - c.x) + (pz - c.z) * (pz - c.z);
    if (d2 > r * r || t <= 0 || t >= 1) continue;
    // O primeiro ponto em que o segmento toca o cilindro (a parede), não o
    // ponto mais próximo do eixo: a flecha fica cravada na superfície.
    const half = Math.sqrt((r * r - d2) / l2);
    const t1 = Math.max(0, t - half), t2 = Math.min(1, t + half);
    if (t1 > t2) continue;
    let tc = t1;
    if (!colliderActiveAtY(c, a.y + dy * tc)) {
      if (colliderActiveAtY(c, a.y + dy * t2)) tc = t2;
      else continue;
    }
    if (tc < bestT) {
      bestT = tc;
      const ys = colliderYRange(c);
      blocker = { kind: 'collider', shape: 'circle', index: i, x: c.x, z: c.z, r: c.r, y0: ys.y0, y1: ys.y1 };
    }
  }
  const surfaces = shared.level.surfaces;
  const len = Math.hypot(dx, dy, dz);
  const steps = Math.max(2, Math.ceil(len / 0.18));
  for (let i = 1; includeSurfaces && i < steps; i++) {
    const t = i / steps;
    if (t >= bestT) break;
    const x = a.x + dx * t, y = a.y + dy * t, z = a.z + dz * t;
    let surfaceHit = null;
    for (let si = 0; si < surfaces.length; si++) {
      const sy = surfaceYAt(surfaces[si], x, z, y + 0.26);
      if (sy === null) continue;
      if (Math.abs(sy - y) < 0.26) {
        const s = surfaces[si];
        surfaceHit = { kind: 'surface', index: si, surfaceKind: s.kind, x: s.x, z: s.z, y: sy };
        break;
      }
    }
    if (surfaceHit) {
      bestT = t;
      blocker = surfaceHit;
      break;
    }
  }
  if (!blocker) return null;
  return {
    point: new THREE.Vector3(a.x + dx * bestT, a.y + dy * bestT, a.z + dz * bestT),
    t: bestT,
    blocker,
  };
}

export function firstSolidHit(a, b) {
  const hit = firstSolidHitInfo(a, b);
  return hit ? hit.point : null;
}

export function solidBlocksSegment(a, b) {
  return firstSolidHitInfo(a, b) !== null;
}
