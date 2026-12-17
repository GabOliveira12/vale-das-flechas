// Mapa grande (Tab) e minimapa de papel: trilhas, locais, árvores e inimigos.
import { PLAY_RADIUS, WATER, LANDMARKS, PATHS, VISION_HALF_ANGLE, clamp } from './config.js';
import { state, enemies, shared, hooks } from './state.js';
import { enemyVisionRange } from './enemy.js';

// ---- Mapa do vale (Tab) ---------------------------------------------------
export function drawWorldMap(ctx, w, h, now) {
  ctx.fillStyle = '#060a0c';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = "700 10px Silkscreen";
  ctx.fillStyle = '#06030f';
  ctx.fillText('MAPA DO VALE', 11, 9);
  ctx.fillStyle = '#f4ead4';
  ctx.fillText('MAPA DO VALE', 10, 8);
  ctx.textAlign = 'right';
  ctx.font = "400 5px 'Press Start 2P'";
  ctx.fillStyle = '#c7d3fa';
  ctx.fillText('TAB FECHAR', w - 10, 12);

  const size = Math.min(h - 32, Math.round(w * 0.54));
  const mx = 10, my = 24;
  const cx = mx + size / 2, cy = my + size / 2;
  const R = size / 2 - 2;
  const sc = R / (PLAY_RADIUS + 2);
  const mapX = (x) => cx + x * sc;
  const mapZ = (z) => cy + z * sc;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#0a171b';
  ctx.fillRect(mx, my, size, size);

  // grade e eixos
  ctx.strokeStyle = 'rgba(199,211,250,0.12)';
  ctx.lineWidth = 1;
  for (const r of [0.33, 0.66]) {
    ctx.beginPath(); ctx.arc(cx, cy, R * r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();

  // água
  ctx.beginPath();
  ctx.arc(mapX(WATER.x), mapZ(WATER.z), WATER.radius * sc, 0, Math.PI * 2);
  ctx.fillStyle = '#34507a';
  ctx.fill();
  ctx.strokeStyle = '#7ea2d2';
  ctx.stroke();

  // trilhas
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const path of PATHS) {
    ctx.beginPath();
    path.forEach(([x, z], i) => (i ? ctx.lineTo(mapX(x), mapZ(z)) : ctx.moveTo(mapX(x), mapZ(z))));
    ctx.strokeStyle = '#5f523f';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#c2aa8c';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Árvores gigantes: marcos verdes; a do centro é o Comando.
  for (const t of shared.verticalWorld.trees) {
    const tx = mapX(t.x), tz = mapZ(t.z);
    ctx.beginPath();
    ctx.arc(tx, tz, t.command ? 10 : 7, 0, Math.PI * 2);
    ctx.fillStyle = t.command ? 'rgba(104, 128, 70, 0.9)' : 'rgba(72, 102, 62, 0.8)';
    ctx.fill();
    ctx.strokeStyle = t.command ? '#ffd36a' : '#91aa7a';
    ctx.lineWidth = t.command ? 2 : 1;
    ctx.stroke();
    if (t.command) {
      ctx.beginPath();
      ctx.arc(tx, tz, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd36a';
      ctx.fill();
    }
  }

  // locais numerados
  LANDMARKS.forEach((lm, i) => {
    const x = mapX(lm.x), z = mapZ(lm.z);
    ctx.beginPath();
    ctx.moveTo(x, z - 4.5); ctx.lineTo(x + 4.5, z); ctx.lineTo(x, z + 4.5); ctx.lineTo(x - 4.5, z);
    ctx.closePath();
    ctx.fillStyle = '#ffd36a';
    ctx.fill();
    ctx.strokeStyle = '#17132e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#17132e';
    ctx.font = "700 5px Silkscreen";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, z + 0.5);
  });

  // arqueiros + cones de visão (mostra o alcance real; diminui ao agachar)
  for (const e of enemies) {
    if (!e.alive || e.anchored) continue;
    const ex = mapX(e.pos.x), ez = mapZ(e.pos.z);
    const range = enemyVisionRange(e) * sc;
    const dirA = Math.atan2(Math.cos(e.yaw), Math.sin(e.yaw));
    ctx.beginPath();
    ctx.moveTo(ex, ez);
    ctx.arc(ex, ez, range, dirA - VISION_HALF_ANGLE, dirA + VISION_HALF_ANGLE);
    ctx.closePath();
    ctx.fillStyle = e.alerted ? 'rgba(255, 80, 60, 0.10)' : 'rgba(255, 180, 80, 0.09)';
    ctx.fill();
    if (!e.alerted) {
      ctx.strokeStyle = 'rgba(255, 180, 80, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = e.alerted ? '#ff4a3c' : '#ff9b62';
    ctx.fillRect(Math.round(ex) - 2, Math.round(ez) - 2, 4, 4);
  }

  // jogador
  const px = mapX(shared.player.pos.x), pz = mapZ(shared.player.pos.z);
  ctx.save();
  ctx.translate(px, pz);
  ctx.rotate(Math.PI - shared.player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -5.5); ctx.lineTo(4.2, 4); ctx.lineTo(0, 1.8); ctx.lineTo(-4.2, 4);
  ctx.closePath();
  ctx.fillStyle = '#f4ead4';
  ctx.fill();
  ctx.strokeStyle = '#17132e';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  ctx.strokeStyle = '#c7d3fa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#14112b';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx - 1, my - 1, size + 2, size + 2);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = "700 6px Silkscreen";
  ctx.fillStyle = '#f4ead4';
  ctx.fillText('N', cx, cy - R + 4);

  // painel lateral
  const sx = mx + size + 10;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = "400 5px 'Press Start 2P'";
  ctx.fillStyle = '#ffd36a';
  ctx.fillText('LEGENDA', sx, my + 1);
  ctx.fillStyle = '#17132e'; ctx.fillRect(sx, my + 16, 7, 5); ctx.fillStyle = '#ffd36a'; ctx.fillRect(sx, my + 16, 7, 5);
  ctx.font = "400 12px VT323"; ctx.fillStyle = '#f4ead4';
  ctx.fillText('VOCÊ', sx + 12, my + 10);
  ctx.fillStyle = '#ff9b62'; ctx.fillRect(sx + 2, my + 27, 4, 4);
  ctx.fillText('ARQUEIRO', sx + 12, my + 22);
  ctx.strokeStyle = '#ffb463'; ctx.lineWidth = 1; ctx.strokeRect(sx + 1, my + 37, 6, 6);
  ctx.fillStyle = '#f4ead4'; ctx.fillText('CAMPO DE VISÃO', sx + 12, my + 34);

  ctx.beginPath(); ctx.arc(sx + 4, my + 49, 4, 0, Math.PI * 2); ctx.fillStyle = '#6d8e5f'; ctx.fill();
  ctx.font = "400 12px VT323"; ctx.fillStyle = '#f4ead4'; ctx.fillText('ÁRVORE GIGANTE', sx + 12, my + 42);
  ctx.font = "400 5px 'Press Start 2P'"; ctx.fillStyle = '#ffd36a';
  ctx.fillText('LOCAIS', sx, my + 64);
  ctx.font = "400 12px VT323";
  LANDMARKS.forEach((lm, i) => {
    const yy = my + 76 + i * 13;
    ctx.fillStyle = '#ffd36a';
    ctx.fillText(`${i + 1}`, sx, yy);
    ctx.fillStyle = '#f4ead4';
    ctx.fillText(lm.name.toUpperCase(), sx + 12, yy);
  });

  ctx.font = "400 12px VT323";
  ctx.fillStyle = shared.player.crouching ? '#ffd36a' : '#87927f';
  ctx.fillText(shared.player.crouching ? 'FURTIVO' : 'EM PÉ', sx, my + 162);

}

export function toggleMap() {
  if (state.mode === 'playing' && !shared.killCam && !shared.player.dead && state.endTimer <= 0) {
    state.mode = 'map';
    if (shared.player.charging) {
      shared.player.charging = false;
      shared.player.charge = 0;
    }
    // Mantém o pointer lock: assim o mouse não gira a câmera e não é preciso
    // re-capturar o mouse (alguns navegadores aplicam um cooldown após sair).
  } else if (state.mode === 'map') {
    state.mode = 'playing';
    if (document.pointerLockElement !== shared.canvas) hooks.requestLock();
  }
}


// ---- Minimapa de papel (canto inferior direito) ---------------------------
const MM_SIZE = 112;
const MM_CX = MM_SIZE / 2;
const MM_CY = MM_SIZE / 2 + 4;
const MM_R = 46;
const MM_SCALE = MM_R / (PLAY_RADIUS + 2);
let mmPaper = null;

export function buildMinimapPaper() {
  const c = document.createElement('canvas');
  c.width = MM_SIZE;
  c.height = MM_SIZE;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  let seed = 0x5eed1234;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  // Papel velho, com borda queimada e algumas manchas.
  g.fillStyle = '#3a2b1c';
  g.fillRect(0, 0, MM_SIZE, MM_SIZE);
  const grad = g.createLinearGradient(0, 0, MM_SIZE, MM_SIZE);
  grad.addColorStop(0, '#e2d0a7');
  grad.addColorStop(0.52, '#d6c195');
  grad.addColorStop(1, '#c4ac7f');
  g.fillStyle = grad;
  g.fillRect(1.5, 1.5, MM_SIZE - 3, MM_SIZE - 3);
  g.fillStyle = 'rgba(91, 58, 26, 0.12)';
  g.fillRect(2, 2, MM_SIZE - 4, 2);
  g.fillRect(2, MM_SIZE - 4, MM_SIZE - 4, 2);
  for (let i = 0; i < 5; i++) {
    const sx = 8 + rnd() * (MM_SIZE - 16), sy = 12 + rnd() * (MM_SIZE - 22);
    const rr = 4 + rnd() * 12;
    g.beginPath();
    g.ellipse(sx, sy, rr, rr * (0.45 + rnd() * 0.35), rnd() * 3, 0, Math.PI * 2);
    g.fillStyle = `rgba(103, 70, 31, ${0.025 + rnd() * 0.04})`;
    g.fill();
  }
  for (let i = 0; i < 34; i++) {
    g.fillStyle = `rgba(80, 55, 28, ${0.05 + rnd() * 0.1})`;
    g.fillRect(3 + Math.floor(rnd() * (MM_SIZE - 6)), 3 + Math.floor(rnd() * (MM_SIZE - 6)), 1, 1);
  }
  // Dobra no canto e borda; uma linha irregular segura o "papel".
  g.fillStyle = '#b39a6e';
  g.beginPath();
  g.moveTo(MM_SIZE - 12, MM_SIZE - 2);
  g.lineTo(MM_SIZE - 2, MM_SIZE - 12);
  g.lineTo(MM_SIZE - 2, MM_SIZE - 2);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(76, 49, 22, 0.6)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(MM_SIZE - 12, MM_SIZE - 2);
  g.lineTo(MM_SIZE - 2, MM_SIZE - 12);
  g.stroke();
  g.strokeStyle = '#5b3e21';
  g.lineWidth = 1;
  g.strokeRect(3.5, 3.5, MM_SIZE - 7, MM_SIZE - 7);
  g.strokeStyle = 'rgba(107, 77, 44, 0.7)';
  g.strokeRect(5.5, 5.5, MM_SIZE - 11, MM_SIZE - 11);

  // Interior do mapa (recorte circular).
  g.save();
  g.beginPath();
  g.arc(MM_CX, MM_CY, MM_R, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = 'rgba(142, 112, 68, 0.16)';
  g.fillRect(0, 0, MM_SIZE, MM_SIZE);
  // vegetação rabiscada
  for (const c0 of shared.world.colliders) {
    if (c0.r > 1.15 || c0.r < 0.2) continue;
    const x = MM_CX + c0.x * MM_SCALE;
    const y = MM_CY + c0.z * MM_SCALE;
    if (Math.hypot(x - MM_CX, y - MM_CY) > MM_R - 1) continue;
    g.fillStyle = `rgba(61, 67, 40, ${0.12 + (c0.r % 0.2) * 1.6})`;
    g.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  // linhas guia / rosa dos ventos
  g.strokeStyle = 'rgba(96, 66, 34, 0.22)';
  g.lineWidth = 0.6;
  for (const f of [0.35, 0.68]) {
    g.beginPath(); g.arc(MM_CX, MM_CY, MM_R * f, 0, Math.PI * 2); g.stroke();
  }
  g.beginPath();
  g.moveTo(MM_CX - MM_R, MM_CY); g.lineTo(MM_CX + MM_R, MM_CY);
  g.moveTo(MM_CX, MM_CY - MM_R); g.lineTo(MM_CX, MM_CY + MM_R);
  g.stroke();

  // água com lavagem azulada e ondas
  g.beginPath();
  g.arc(MM_CX + WATER.x * MM_SCALE, MM_CY + WATER.z * MM_SCALE, WATER.radius * MM_SCALE, 0, Math.PI * 2);
  g.fillStyle = 'rgba(101, 132, 137, 0.62)';
  g.fill();
  g.strokeStyle = 'rgba(61, 80, 78, 0.8)';
  g.lineWidth = 0.8;
  g.stroke();
  g.strokeStyle = 'rgba(65, 91, 93, 0.55)';
  g.lineWidth = 0.6;
  for (let k = -2; k <= 2; k++) {
    const wy = MM_CY + WATER.z * MM_SCALE + k * 4;
    g.beginPath();
    g.moveTo(MM_CX + WATER.x * MM_SCALE - 7, wy);
    g.quadraticCurveTo(MM_CX + WATER.x * MM_SCALE, wy - 2, MM_CX + WATER.x * MM_SCALE + 7, wy);
    g.stroke();
  }

  // trilhas a nanquim
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const path of PATHS) {
    g.beginPath();
    path.forEach(([x, z], i) => (i ? g.lineTo(MM_CX + x * MM_SCALE, MM_CY + z * MM_SCALE) : g.moveTo(MM_CX + x * MM_SCALE, MM_CY + z * MM_SCALE)));
    g.strokeStyle = 'rgba(81, 56, 30, 0.86)';
    g.lineWidth = 2.1;
    g.stroke();
    g.strokeStyle = 'rgba(234, 214, 167, 0.65)';
    g.lineWidth = 0.7;
    g.stroke();
  }

  // locais: pequenos losangos de tinta, numerados
  g.font = "700 4px Silkscreen";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  LANDMARKS.forEach((lm, i) => {
    const x = MM_CX + lm.x * MM_SCALE, y = MM_CY + lm.z * MM_SCALE;
    g.beginPath();
    g.moveTo(x, y - 3.2); g.lineTo(x + 3.2, y); g.lineTo(x, y + 3.2); g.lineTo(x - 3.2, y);
    g.closePath();
    g.fillStyle = '#8a3727';
    g.fill();
    g.fillStyle = '#f2dfb6';
    g.fillText(String(i + 1), x, y + 0.3);
  });
  g.restore();

  // borda do mundo
  g.strokeStyle = 'rgba(71, 47, 25, 0.9)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(MM_CX, MM_CY, MM_R, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(94, 64, 34, 0.4)';
  g.lineWidth = 0.6;
  g.beginPath();
  g.arc(MM_CX, MM_CY, MM_R - 2, 0, Math.PI * 2);
  g.stroke();

  // título escrito e a rosa dos ventos
  g.font = "400 7px VT323";
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.fillStyle = '#4d3218';
  g.fillText('MAPA DO VALE', MM_CX, 4.4);
  g.font = "700 5px Silkscreen";
  g.fillStyle = '#4d3218';
  g.fillText('N', 104, 4.5);
  g.beginPath();
  g.moveTo(106.5, 11); g.lineTo(104.5, 14); g.lineTo(108.5, 14); g.closePath();
  g.fillStyle = '#8a3727';
  g.fill();
  return c;
}

export function drawHudMinimap(ctx, vw, vh, now) {
  if (!shared.player) return;
  if (!mmPaper) mmPaper = buildMinimapPaper();
  // O desenho continua em coordenadas 112x112, mas é reduzido à metade
  // (56x56 lógicos) no canto inferior direito.
  const box = MM_SIZE / 2;
  const x0 = Math.round(vw - 8 - box);
  const y0 = Math.round(vh - 8 - box);
  ctx.save();
  ctx.translate(x0, y0);
  ctx.scale(box / MM_SIZE, box / MM_SIZE);
  // sombra dura, como um pedaço de papel pousado sobre a tela
  ctx.fillStyle = 'rgba(2, 2, 6, 0.55)';
  ctx.fillRect(2, 2, MM_SIZE, MM_SIZE);
  ctx.drawImage(mmPaper, 0, 0);

  const cx = MM_CX, cy = MM_CY;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, MM_R, 0, Math.PI * 2);
  ctx.clip();

  // As gigantes aparecem como manchas de copa; a central com ponto dourado.
  for (const t of shared.verticalWorld.trees) {
    const tx = cx + t.x * MM_SCALE, tz = cy + t.z * MM_SCALE;
    ctx.beginPath();
    ctx.arc(tx, tz, t.command ? 3.2 : 2.1, 0, Math.PI * 2);
    ctx.fillStyle = t.command ? 'rgba(85, 112, 67, 0.85)' : 'rgba(77, 103, 65, 0.7)';
    ctx.fill();
    if (t.command) { ctx.fillStyle = '#b58636'; ctx.fillRect(tx - 0.7, tz - 0.7, 1.4, 1.4); }
  }

  // Cones de visão dos inimigos: o alcance REAL (encolhe quando você agacha).
  for (const e of enemies) {
    if (!e.alive || e.anchored) continue;
    const ex = cx + e.pos.x * MM_SCALE, ez = cy + e.pos.z * MM_SCALE;
    const range = enemyVisionRange(e) * MM_SCALE;
    const dirA = Math.atan2(Math.cos(e.yaw), Math.sin(e.yaw));
    const a0 = dirA - VISION_HALF_ANGLE, a1 = dirA + VISION_HALF_ANGLE;
    ctx.beginPath();
    ctx.moveTo(ex, ez);
    ctx.arc(ex, ez, range, a0, a1);
    ctx.closePath();
    ctx.fillStyle = e.alerted ? 'rgba(126, 31, 22, 0.27)' : 'rgba(134, 55, 28, 0.20)';
    ctx.fill();
    ctx.strokeStyle = e.alerted ? 'rgba(95, 20, 15, 0.85)' : 'rgba(93, 44, 24, 0.72)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(ex, ez, range, a0, a1);
    ctx.stroke();
    ctx.setLineDash([]);
    // pequenas linhas radiais para parecer traçado a pena
    ctx.strokeStyle = 'rgba(96, 48, 25, 0.26)';
    ctx.lineWidth = 0.6;
    for (const f of [0.5, 0.75]) {
      const a = dirA + (f - 0.5) * 2 * VISION_HALF_ANGLE;
      ctx.beginPath();
      ctx.moveTo(ex, ez);
      ctx.lineTo(ex + Math.sin(a) * range, ez + Math.cos(a) * range);
      ctx.stroke();
    }
  }

  // Marcas dos arqueiros.
  for (const e of enemies) {
    if (!e.alive) continue;
    const ex = cx + e.pos.x * MM_SCALE, ez = cy + e.pos.z * MM_SCALE;
    if (e.alerted) {
      ctx.beginPath();
      ctx.arc(ex, ez, 4.3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(118, 26, 20, 0.95)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(ex, ez, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = e.alerted ? '#741d15' : '#7c3520';
    ctx.fill();
    ctx.strokeStyle = '#eed9ae';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Sua seta (posição + direção da câmera).
  const px = cx + shared.player.pos.x * MM_SCALE, pz = cy + shared.player.pos.z * MM_SCALE;
  ctx.save();
  ctx.translate(px, pz);
  ctx.rotate(Math.PI - shared.player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -6.5); ctx.lineTo(4.8, 4.5); ctx.lineTo(0, 2.2); ctx.lineTo(-4.8, 4.5);
  ctx.closePath();
  ctx.fillStyle = shared.player.crouching ? '#d7b44f' : '#fff4d5';
  ctx.fill();
  ctx.strokeStyle = '#24170d';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Se o jogador foi visto, a borda do papel pulsa em tinta vermelha.
  const seen = enemies.some((e) => e.alive && e.alerted) || shared.player.dead;
  if (seen) {
    ctx.save();
    ctx.globalAlpha = 0.5 + 0.35 * Math.sin(now * 0.012);
    ctx.strokeStyle = '#9c3324';
    ctx.lineWidth = 2;
    ctx.strokeRect(1.5, 1.5, MM_SIZE - 3, MM_SIZE - 3);
    ctx.restore();
  }
  ctx.restore();
}
