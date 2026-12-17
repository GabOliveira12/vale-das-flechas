// HUD em canvas 2D na resolução lógica do PS1 (barras, retrato, toasts, etc.).
import * as THREE from 'three';
import { clamp, MAX_CHARGE, FAINT_TIME, MAX_HEALTH } from './config.js';
import { state, enemies, shared, hooks } from './state.js';
import { drawWorldMap, drawHudMinimap } from './map.js';

// ---- Setup do canvas/textura da HUD ---------------------------------------
export const hudCanvas = document.createElement('canvas');
hudCanvas.width = 1;
hudCanvas.height = 1;
export const hudCtx = hudCanvas.getContext('2d');
export const hudTexture = new THREE.CanvasTexture(hudCanvas);
hudTexture.minFilter = THREE.NearestFilter;
hudTexture.magFilter = THREE.NearestFilter;
hudTexture.generateMipmaps = false;
hudTexture.colorSpace = THREE.NoColorSpace;
const portraitImage = new Image();
portraitImage.src = window.__PORTRAIT_SRC || 'assets/reference/portrait.png';
const allSoundLabels = () => document.querySelectorAll('.sound-label');
let tipTimer = null;

// ---- HUD (canvas 2D na resolução lógica do PS1) ---------------------------
const HUDC = {
  bg: '#17132e',
  border: '#c7d3fa',
  gold: '#ffd36a',
  cream: '#f4ead4',
  light: '#e8e2ff',
  dark: '#06030f',
  card: '#c5d2f6',
  cardLine: '#14112b',
  cardText: '#1e2044',
  clockBg: '#1e2148',
  clockLine: '#0f0e25',
  statusText: '#17142d',
  heart: '#ff4f68',
  heartEmpty: 'rgba(76, 66, 114, 0.55)',
};

const HUD_HEART_BMP = [
  '.##...##.',
  '####.####',
  '#########',
  '#########',
  '.#######.',
  '..#####..',
  '...###...',
  '....#....',
];
const HUD_STAR_BMP = [
  '....#....',
  '...#.#...',
  '..#...#..',
  '.#..#..#.',
  '#########',
  '.#..#..#.',
  '..#...#..',
  '...#.#...',
  '....#....',
];
const HUD_SUN_BMP = [
  '....#....',
  '.#..#..#.',
  '..#.#.#..',
  '...###...',
  '##.###.##',
  '...###...',
  '..#.#.#..',
  '.#..#..#.',
  '....#....',
];
const HUD_SPEAKER_BMP = [
  '..##....',
  '.###..#.',
  '####.#.#',
  '####.#.#',
  '####.#.#',
  '.###..#.',
  '..##....',
];

const HUD_ARROW_BMP = [
  '.....#.',
  '....##.',
  '#######',
  '....##.',
  '.....#.',
];

const HUD_TIP_TEXT = 'Segure o botão direito para prender a respiração e carregar a flecha. Solte para atirar — se prender demais, você desmaia!';
const HUD_CONTROLS_TEXT = 'WASD mover · Mouse mirar · Segure dir. p/ armar · Solte p/ atirar · Clique esq. empurra · Shift dash · Espaço pular · E planador no topo / escadinhas';

export const hudState = {
  visible: false,
  shownAt: 0,
  lostHeart: -1,
  heartLostAt: 0,
  portraitFlashAt: 0,
  vignetteFrom: 0,
  vignetteAt: 0,
  ammoFlashAt: 0,
  hitmarkerAt: 0,
  tipVisible: false,
  tipShownAt: 0,
  tipHiddenAt: 0,
  toastText: '',
  toastVisible: false,
  toastShownAt: 0,
  toastHiddenAt: 0,
  weekday: '',
  date: '',
  clock: '18:40',
  status: 'Calmo',
  reticleEnemy: false,
  reticleAiming: false,
  reticleCharged: false,
  chargeShow: false,
  chargeRatio: 0,
};

export function updateHearts(justLost = -1) {
  if (justLost >= 0) {
    hudState.lostHeart = justLost;
    hudState.heartLostAt = performance.now();
  } else {
    hudState.lostHeart = -1;
    hudState.heartLostAt = 0;
  }
}

export function flashPortrait() {
  hudState.portraitFlashAt = performance.now();
}

export function setHudDate() {
  const now = new Date();
  const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  hudState.weekday = days[now.getDay()];
  hudState.date = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;
}

let lastClockText = '';
let lastStatusText = '';

export function updateCozyHud() {
  const total = Math.floor(18 * 60 + 40 + state.playTime * 0.25) % 1440;
  const text = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  if (text !== lastClockText) {
    lastClockText = text;
    hudState.clock = text;
  }
  let status = 'Calmo';
  if (state.mode === 'playing') {
    if (shared.player.fainted) status = 'Desmaiado';
    else if (shared.player.dead) status = 'Caído';
    else if (shared.player.gliding) status = 'Planando';
    else if (shared.player.charging) {
      if (shared.player.holdTime >= FAINT_TIME - 0.7) status = 'Sem ar!';
      else if (shared.player.charge >= MAX_CHARGE) status = 'Carga máx.';
      else status = 'Mirando';
    } else if (shared.player.crouching) status = 'Furtivo';
    else if (shared.player.health <= 2) status = 'Ferido';
  } else if (state.mode === 'paused') status = 'Pausa';
  if (status !== lastStatusText) {
    lastStatusText = status;
    hudState.status = status;
  }
}

export function updateHUD() {
  updateHearts();
  // O contador é lido de state.kills no desenho; mantém o reset igual ao antigo.
}

export function updateSoundLabels() {
  allSoundLabels().forEach((el) => {
    el.textContent = shared.audio.enabled ? 'som ligado' : 'som desligado';
    el.classList.toggle('off', !shared.audio.enabled);
  });
}

export function showToast(text, ms = 1900) {
  hudState.toastText = text;
  hudState.toastShownAt = performance.now();
  hudState.toastVisible = true;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    hudState.toastVisible = false;
    hudState.toastHiddenAt = performance.now();
  }, ms);
}

export function showTutorialTip() {
  hudState.tipVisible = true;
  hudState.tipShownAt = performance.now();
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    hudState.tipVisible = false;
    hudState.tipHiddenAt = performance.now();
  }, 5600);
}

export function hideTutorialTip() {
  clearTimeout(tipTimer);
  if (hudState.tipVisible) {
    hudState.tipVisible = false;
    hudState.tipHiddenAt = performance.now();
  }
}

export function vignetteFlash(v = 0.5) {
  hudState.vignetteFrom = v;
  hudState.vignetteAt = performance.now();
}

export function hitmarker() {
  hudState.hitmarkerAt = performance.now();
}

export function drawHudBox(ctx, x, y, w, h, line = HUDC.border, bg = HUDC.bg, bw = 2, shadow = 2) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  if (shadow > 0) {
    ctx.fillStyle = HUDC.dark;
    ctx.fillRect(x + shadow, y + shadow, w, h);
  }
  ctx.fillStyle = line;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(x + bw, y + bw, w - bw * 2, h - bw * 2);
}

export function drawBitmap(ctx, rows, x, y, color) {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = color;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== '.') ctx.fillRect(x + c, y + r, 1, 1);
    }
  }
}

export function hudWrapLines(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(test).width <= maxWidth) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function hudOctagonPath(ctx, x, y, s, ch) {
  ctx.beginPath();
  ctx.moveTo(x + ch, y);
  ctx.lineTo(x + s - ch, y);
  ctx.lineTo(x + s, y + ch);
  ctx.lineTo(x + s, y + s - ch);
  ctx.lineTo(x + s - ch, y + s);
  ctx.lineTo(x + ch, y + s);
  ctx.lineTo(x, y + s - ch);
  ctx.lineTo(x, y + ch);
  ctx.closePath();
}

export function drawHudPortrait(ctx, x, y, s, now) {
  const since = now - hudState.portraitFlashAt;
  let dx = 0, dy = 0;
  if (since >= 0 && since < 420) {
    const frame = Math.min(5, Math.floor(since / 84));
    const off = [[0, 0], [-2, 1], [2, -1], [-1, 0], [1, 0], [0, 0]][frame];
    dx = off[0]; dy = off[1];
  }
  const px = x + dx, py = y + dy;
  ctx.save(); hudOctagonPath(ctx, px + 2, py + 2, s, 4); ctx.fillStyle = HUDC.dark; ctx.fill(); ctx.restore();
  ctx.save(); hudOctagonPath(ctx, px, py, s, 4); ctx.fillStyle = HUDC.card; ctx.fill(); ctx.restore();

  const inset = 2;
  ctx.save();
  hudOctagonPath(ctx, px + inset, py + inset, s - inset * 2, 3);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  if (portraitImage.complete && portraitImage.naturalWidth > 0) {
    ctx.drawImage(portraitImage, px + inset, py + inset, s - inset * 2, s - inset * 2);
  } else {
    ctx.fillStyle = '#1e1a38';
    ctx.fillRect(px + inset, py + inset, s - inset * 2, s - inset * 2);
  }
  if (since >= 0 && since < 550) {
    const a = 0.9 * (1 - since / 550);
    ctx.fillStyle = `rgba(255, 59, 53, ${a.toFixed(3)})`;
    ctx.fillRect(px, py, s, s);
  }
  ctx.restore();
}

export function drawHudHearts(ctx, x, y, now) {
  const hp = shared.player ? shared.player.health : 0;
  for (let i = 0; i < MAX_HEALTH; i++) {
    const hx = x + i * 11;
    if (i < hp) {
      drawBitmap(ctx, HUD_HEART_BMP, hx, y, HUDC.heart);
    } else if (i === hudState.lostHeart) {
      const el = now - hudState.heartLostAt;
      if (el >= 0 && el < 550) {
        const step = Math.min(5, Math.floor(el / (550 / 6)));
        const p = step / 6;
        const scale = 1.35 - 0.95 * p;
        const alpha = 1 - 0.85 * p;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(hx + 4.5, y + 4.5);
        ctx.rotate(-0.14 + 0.21 * p);
        ctx.scale(scale, scale);
        drawBitmap(ctx, HUD_HEART_BMP, -4.5, -4, HUDC.heart);
        ctx.restore();
      }
    } else {
      drawBitmap(ctx, HUD_HEART_BMP, hx, y, HUDC.heartEmpty);
    }
  }
}

export function drawHudTopLeft(ctx) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = "700 7px Silkscreen";
  ctx.fillStyle = HUDC.dark;
  ctx.fillText('VALE DAS FLECHAS', 9, 8);
  ctx.fillStyle = HUDC.light;
  ctx.fillText('VALE DAS FLECHAS', 8, 7);

  ctx.font = "400 4px 'Press Start 2P'";
  const label = 'ARQUEIROS';
  const lw = ctx.measureText(label).width;
  ctx.font = "700 11px Silkscreen";
  const num = String(state.kills);
  const nw = ctx.measureText(num).width;
  const totalEnemies = enemies.length || 6;
  const ofText = `/ ${totalEnemies}`;
  ctx.font = "400 10px VT323";
  const fw = ctx.measureText(ofText).width;
  const padX = 4, gapA = 3, gapB = 2;
  const sw = Math.ceil(padX * 2 + lw + gapA + Math.max(nw, 6) + gapB + fw);
  const sy = 17, sh = 16;
  drawHudBox(ctx, 8, sy, sw, sh);

  const midY = sy + sh / 2 + 0.5;
  const nx = 8 + padX + lw + gapA;
  ctx.textBaseline = 'middle';
  ctx.font = "400 4px 'Press Start 2P'";
  ctx.fillStyle = HUDC.border;
  ctx.fillText(label, 8 + padX, midY);
  ctx.font = "700 11px Silkscreen";
  ctx.fillStyle = HUDC.dark;
  ctx.fillText(num, nx + 1, midY + 1);
  ctx.fillStyle = HUDC.gold;
  ctx.fillText(num, nx, midY);
  ctx.font = "400 10px VT323";
  ctx.fillStyle = HUDC.light;
  ctx.fillText(ofText, nx + Math.max(nw, 6) + gapB, midY);

  // Contador de flechas: mesmo estilo dos outros blocos, com ícone.
  const ammo = shared.player ? shared.player.arrows : 0;
  const now = performance.now();
  const ammoLabel = 'FLECHAS';
  ctx.font = "400 4px 'Press Start 2P'";
  const alw = ctx.measureText(ammoLabel).width;
  ctx.font = "700 11px Silkscreen";
  const anum = String(ammo);
  const anw = ctx.measureText(anum).width;
  const iconW = 7;
  const aw = Math.ceil(padX * 2 + alw + gapA + iconW + gapB + Math.max(anw, 5));
  const ax = 8 + sw + 4;
  const flash = now - (hudState.ammoFlashAt || 0) < 280;
  drawHudBox(ctx, ax, sy, aw, sh, flash ? HUDC.gold : HUDC.border, HUDC.bg);
  ctx.textBaseline = 'middle';
  ctx.font = "400 4px 'Press Start 2P'";
  ctx.fillStyle = ammo === 0 ? '#d96a59' : HUDC.border;
  ctx.fillText(ammoLabel, ax + padX, midY);
  const amx = ax + padX + alw + gapA;
  drawBitmap(ctx, HUD_ARROW_BMP, amx, midY - 3, ammo === 0 ? '#d96a59' : HUDC.cream);
  ctx.font = "700 11px Silkscreen";
  ctx.fillStyle = HUDC.dark;
  ctx.fillText(anum, amx + iconW + gapB + 1, midY + 1);
  ctx.fillStyle = ammo === 0 ? '#ff5a4a' : HUDC.gold;
  ctx.fillText(anum, amx + iconW + gapB, midY);

  const soundY = sy + sh + 3;
  ctx.font = "700 5px Silkscreen";
  const soundText = shared.audio.enabled ? 'SOM LIGADO' : 'SOM DESLIGADO';
  const tw = ctx.measureText(soundText).width;
  const shw = Math.ceil(3 + 8 + 3 + tw + 4);
  const shh = 13;
  drawHudBox(ctx, 8, soundY, shw, shh, HUDC.border, HUDC.bg, 2, 2);
  drawBitmap(ctx, HUD_SPEAKER_BMP, 11, soundY + 3, shared.audio.enabled ? HUDC.cream : '#777092');
  ctx.font = "700 5px Silkscreen";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = shared.audio.enabled ? HUDC.light : '#928cb0';
  ctx.fillText(soundText, 11 + 8 + 3, soundY + shh / 2 + 0.5);
}

export function drawHudTopRight(ctx, w, now) {
  const avS = 36, gap = 4, margin = 8, top = 8;
  const avX = w - margin - avS, avY = top;
  const cardW = 68, cardH = 46;
  const cardX = avX - gap - cardW, cardY = top;

  ctx.fillStyle = HUDC.dark; ctx.fillRect(cardX + 2, cardY + 2, cardW, cardH);
  ctx.fillStyle = HUDC.cardLine; ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.fillStyle = HUDC.card; ctx.fillRect(cardX + 2, cardY + 2, cardW - 4, cardH - 4);

  ctx.save();
  ctx.beginPath(); ctx.rect(cardX + 2, cardY + 2, cardW - 4, cardH - 4); ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  for (let yy = 0; yy < cardH; yy += 4) {
    for (let xx = 0; xx < cardW; xx += 4) {
      if ((((xx / 4) | 0) + ((yy / 4) | 0)) % 2 === 0) ctx.fillRect(cardX + xx, cardY + yy, 4, 4);
    }
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(238, 240, 255, 0.85)';
  ctx.fillRect(cardX + 3, cardY + 3, cardW - 6, 1);
  ctx.fillRect(cardX + 3, cardY + 3, 1, cardH - 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(cardX + 3, cardY + cardH - 4, cardW - 6, 1);
  ctx.fillRect(cardX + cardW - 4, cardY + 3, 1, cardH - 6);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = HUDC.cardText;
  ctx.font = "700 6px Silkscreen";
  ctx.fillText((hudState.weekday || '').toUpperCase(), cardX + 5, cardY + 4);
  ctx.font = "700 10px Silkscreen";
  ctx.fillText(hudState.date, cardX + 5, cardY + 10);

  drawBitmap(ctx, HUD_STAR_BMP, cardX + cardW - 12, cardY + 3, '#3d4275');

  const ckx = cardX + 4, cky = cardY + 24, ckw = cardW - 8, ckh = 11;
  ctx.fillStyle = HUDC.clockLine; ctx.fillRect(ckx, cky, ckw, ckh);
  ctx.fillStyle = HUDC.clockBg; ctx.fillRect(ckx + 1, cky + 1, ckw - 2, ckh - 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "700 10px Silkscreen";
  ctx.fillStyle = '#0a081a';
  ctx.fillText(hudState.clock, Math.round(ckx + ckw / 2) + 1, cky + 6 + 1);
  ctx.fillStyle = HUDC.cream;
  ctx.fillText(hudState.clock, Math.round(ckx + ckw / 2), cky + 6);

  drawBitmap(ctx, HUD_SUN_BMP, cardX + 4, cardY + 36, '#e8a03c');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = "400 4px 'Press Start 2P'";
  ctx.fillStyle = '#343968';
  ctx.fillText('ENTARDECER', cardX + 4 + 9 + 3, cardY + 41);

  drawHudPortrait(ctx, avX, avY, avS, now);

  const st = (hudState.status || 'Calmo').toUpperCase();
  ctx.font = "700 5px Silkscreen";
  const stw = Math.max(avS, Math.ceil(ctx.measureText(st).width) + 8);
  const stx = Math.round(avX + avS / 2 - stw / 2);
  const sty = avY + avS + 4;
  drawHudBox(ctx, stx, sty, stw, 11, HUDC.cardLine, HUDC.card, 2, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = HUDC.statusText;
  ctx.font = "700 5px Silkscreen";
  ctx.fillText(st, Math.round(avX + avS / 2), sty + 6);

  drawHudHearts(ctx, cardX + 3, cardY + cardH + 3, now);
}

export function drawHudReticle(ctx, w, h) {
  if (shared.player && shared.player.gliding) return;
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const size = hudState.reticleAiming ? 10 : 12;
  const half = size >> 1;
  const x = cx - half, y = cy - half;
  let color = '#ffffff';
  if (hudState.reticleEnemy) color = '#ff9b62';
  if (hudState.reticleCharged) color = '#ff5a4a';

  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(x + 1, y + 1, size, 2);
  ctx.fillRect(x + 1, y + size - 1, size, 2);
  ctx.fillRect(x + 1, y + 1, 2, size);
  ctx.fillRect(x + size - 1, y + 1, 2, size);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, size, 2);
  ctx.fillRect(x, y + size - 2, size, 2);
  ctx.fillRect(x, y, 2, size);
  ctx.fillRect(x + size - 2, y, 2, size);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(cx, cy, 2, 2);
  ctx.fillStyle = color;
  ctx.fillRect(cx - 1, cy - 1, 2, 2);
}

export function drawHudCharge(ctx, w, h, now) {
  const bw = Math.round(w * 0.28), bh = 9;
  const full = hudState.chargeRatio >= 1;
  const vibr = full ? (Math.floor(now / 80) % 2 ? 1 : 0) : 0;
  const bx = Math.round((w - bw) / 2) + vibr;
  const by = h - 30;
  drawHudBox(ctx, bx, by, bw, bh, HUDC.cream, HUDC.bg, 2, 2);
  const innerW = bw - 4;
  const fillW = Math.round(innerW * clamp(hudState.chargeRatio, 0, 1));
  const c1 = full ? '#ff5a4a' : '#ffd36a';
  const c2 = full ? '#c93535' : '#e6a83f';
  for (let i = 0, seg = 0; i < fillW; i += 3, seg++) {
    ctx.fillStyle = seg % 2 ? c2 : c1;
    ctx.fillRect(bx + 2 + i, by + 2, Math.min(3, fillW - i), bh - 4);
  }
}

export function drawHudTip(ctx, w, h, now) {
  let alpha;
  if (hudState.tipVisible) alpha = Math.min(1, (now - hudState.tipShownAt) / 350);
  else alpha = Math.max(0, 1 - (now - hudState.tipHiddenAt) / 350);
  if (alpha <= 0.01) return 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "400 12px VT323";
  const lines = hudWrapLines(ctx, HUD_TIP_TEXT, Math.min(210, w * 0.46));
  let textW = 0;
  for (const ln of lines) textW = Math.max(textW, ctx.measureText(ln).width);
  const padX = 7, padY = 5, lineH = 12;
  const boxW = Math.ceil(textW) + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const bx = Math.round((w - boxW) / 2), by = 30;
  drawHudBox(ctx, bx, by, boxW, boxH, HUDC.border, HUDC.bg, 2, 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = HUDC.cream;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], Math.round(w / 2), by + padY + i * lineH);
  }
  ctx.restore();
  return by + boxH + 4;
}

export function drawHudToast(ctx, w, h, now, tipBottom) {
  if (!hudState.toastText) return;
  let alpha;
  if (hudState.toastVisible) alpha = Math.min(1, (now - hudState.toastShownAt) / 350);
  else alpha = Math.max(0, 1 - (now - hudState.toastHiddenAt) / 350);
  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "400 11px VT323";
  const lines = hudWrapLines(ctx, hudState.toastText, Math.min(250, w * 0.58));
  let textW = 0;
  for (const ln of lines) textW = Math.max(textW, ctx.measureText(ln).width);
  const padX = 6, padY = 4, lineH = 11;
  const boxW = Math.ceil(textW) + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const bx = Math.round((w - boxW) / 2);
  const by = tipBottom > 0 ? tipBottom : Math.max(52, 30);
  drawHudBox(ctx, bx, by, boxW, boxH, HUDC.gold, HUDC.bg, 2, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = HUDC.cream;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], Math.round(w / 2), by + padY + i * lineH);
  }
  ctx.restore();
}

export function drawHudVignette(ctx, w, h, now) {
  if (hudState.vignetteFrom <= 0) return;
  const el = now - hudState.vignetteAt;
  if (el < 0 || el >= 500) return;
  const p = el / 500;
  const k = 1 - p * p * (3 - 2 * p);
  const a = hudState.vignetteFrom * 0.55 * k;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, 'rgba(190, 30, 25, 0)');
  g.addColorStop(0.5, 'rgba(190, 30, 25, 0)');
  g.addColorStop(1, `rgba(190, 30, 25, ${a.toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function drawHudHitmarker(ctx, w, h, now) {
  const el = now - hudState.hitmarkerAt;
  if (el < 0 || el >= 220) return;
  const alpha = 1 - el / 220;
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const bars = [
    [cx - 3, cy - 6, 1, 5],
    [cx + 2, cy - 6, 1, 5],
    [cx - 6, cy + 1, 5, 1],
    [cx + 1, cy + 1, 5, 1],
  ];
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.45 * alpha).toFixed(3)})`;
  for (const [x, y, bw, bh] of bars) ctx.fillRect(x + 1, y + 1, bw, bh);
  ctx.fillStyle = `rgba(255, 224, 122, ${alpha.toFixed(3)})`;
  for (const [x, y, bw, bh] of bars) ctx.fillRect(x, y, bw, bh);
}

export function drawHudControlsHint(ctx, w, h, now) {
  const elapsed = (now - hudState.shownAt) / 1000;
  let alpha = 1;
  if (elapsed > 5.85) alpha = 1 - 0.88 * Math.min(1, (elapsed - 5.85) / 3.15);
  let fs = 8;
  ctx.font = `400 ${fs}px VT323`;
  while (fs > 5 && ctx.measureText(HUD_CONTROLS_TEXT).width > w - 16) {
    fs--;
    ctx.font = `400 ${fs}px VT323`;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = HUDC.dark;
  ctx.fillText(HUD_CONTROLS_TEXT, Math.round(w / 2) + 1, h - 5 + 1);
  ctx.fillStyle = HUDC.cream;
  ctx.fillText(HUD_CONTROLS_TEXT, Math.round(w / 2), h - 5);
  ctx.restore();
}

export function drawHudGliderPrompt(ctx, w, h, now) {
  const glider = hooks.canGrabGlider();
  const ladder = glider ? null : hooks.ladderAction();
  if (!glider && !ladder) return;
  const text = glider ? 'E  PEGAR O PLANADOR' : (ladder.up ? 'E  SUBIR A ESCADINHA' : 'E  DESCER A ESCADINHA');
  ctx.font = "700 5px Silkscreen";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = Math.ceil(ctx.measureText(text).width);
  const bw = tw + 16, bh = 14;
  const bx = Math.round((w - bw) / 2), by = h - 48 + Math.round(Math.sin(now * 0.004) * 1.2);
  drawHudBox(ctx, bx, by, bw, bh, HUDC.gold, HUDC.bg, 2, 2);
  ctx.fillStyle = HUDC.light;
  ctx.fillText(text, bx + 8, by + bh / 2 + 0.5);
}

export const HUD_ZOOM = 1.5;

export function drawHud() {
  const ctx = hudCtx;
  const w = hudCanvas.width, h = hudCanvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  if (!hudState.visible || w < 10 || h < 10) return;
  const now = performance.now();
  if (shared.killCam) {
    const bar = Math.max(10, Math.round(h * 0.075));
    ctx.fillStyle = '#020305';
    ctx.fillRect(0, 0, w, bar);
    ctx.fillRect(0, h - bar, w, bar);
    return;
  }
  if (state.mode === 'map') {
    drawWorldMap(ctx, w, h, now);
    return;
  }
  // HUD maior: desenha em unidades lógicas 427x240 (1.5x) e deixa o PS1 ampliar.
  ctx.save();
  ctx.scale(HUD_ZOOM, HUD_ZOOM);
  const vw = w / HUD_ZOOM, vh = h / HUD_ZOOM;
  drawHudTopLeft(ctx);
  drawHudTopRight(ctx, vw, now);
  drawHudReticle(ctx, vw, vh);
  if (hudState.chargeShow) drawHudCharge(ctx, vw, vh, now);
  drawHudGliderPrompt(ctx, vw, vh, now);
  drawHudToast(ctx, vw, vh, now, 0);
  drawHudVignette(ctx, vw, vh, now);
  drawHudHitmarker(ctx, vw, vh, now);
  drawHudMinimap(ctx, vw, vh, now);
  ctx.restore();
}
