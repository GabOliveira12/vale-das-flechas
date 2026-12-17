// Colisão com o cenário: alturas de apoio, limites de decks e sólidos
// que bloqueiam linha de visão e flechas.
import * as THREE from 'three';
import { playerGroundHeight, terrainHeight } from './config.js';
import { highestSurfaceAt, surfaceYAt } from './vertical.js';
import { shared } from './state.js';

// Altura de apoio: terreno/água do vale ou uma das superfícies verticais
// (degraus, decks, pontes, pisos de casa) que não passe de maxY.
export function supportHeightAt(x, z, maxY) {
  let best = playerGroundHeight(x, z);
  const sy = highestSurfaceAt(shared.verticalWorld.surfaces, x, z, maxY);
  if (sy > best) best = sy;
  return best;
}

// Se o jogador está em um deck com guarda-corpo registrado, devolve a
// superfície e os vãos; usado para o rail invisível das bordas.
export function deckRimAt(x, z, ground) {
  for (const s of shared.verticalWorld.surfaces) {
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
  for (const s of shared.verticalWorld.surfaces) {
    if (s.kind === 'helix') continue;
    const y = surfaceYAt(s, x, z, maxY);
    if (y !== null && Math.abs(y - ground) < 0.02) return null;
  }
  let best = -Infinity, bs = null;
  for (const s of shared.verticalWorld.surfaces) {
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
  const g = terrainHeight(c.x, c.z);
  return {
    y0: c.y0 === undefined ? g - 3 : c.y0,
    y1: c.y1 === undefined ? g + (c.r > 1.2 ? 18 : 4.8) : c.y1,
  };
}

export function colliderActiveAtY(c, y) {
  const r = colliderYRange(c);
  return y >= r.y0 && y <= r.y1;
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
  const colliders = shared.world.colliders;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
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
      blocker = { kind: 'collider', index: i, x: c.x, z: c.z, r: c.r, y0: ys.y0, y1: ys.y1 };
    }
  }
  const surfaces = shared.verticalWorld.surfaces;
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
