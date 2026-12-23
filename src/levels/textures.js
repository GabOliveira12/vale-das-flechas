// Texturas pixeladas procedurais compartilhadas (NearestFilter), paleta
// azul-violeta da referência. Geradas em canvas, sem arquivo externo.
import * as THREE from 'three';
import { mulberry32 } from '../config.js';

// Etapa 3 — texturas pixeladas pintadas no código (NearestFilter), na
// paleta azul-violeta da referência. Geradas em canvas, sem arquivo externo.
export function canvasTexture(c, srgb = true) {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function speckle(g, rng, size, count, colors) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(rng() * colors.length)];
    g.fillRect(Math.floor(rng() * size), Math.floor(rng() * size), 1 + Math.floor(rng() * 3), 1 + Math.floor(rng() * 2));
  }
}

// Paralelepípedo irregular: pedras arredondadas desencontradas, junta escura,
// brilho na borda superior e manchas claras de umidade.
export function makeCobbleTexture(seed) {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#23264a'; g.fillRect(0, 0, S, S); // junta/molhado escuro
  const tones = ['#4a4f82', '#565b92', '#3f4476', '#6066a0', '#4e548c', '#585080'];
  const rows = 5, rh = S / rows;
  for (let r = 0; r < rows; r++) {
    let x = -Math.floor(rng() * 18);
    while (x < S) {
      const w = 22 + Math.floor(rng() * 16);
      const y = r * rh + 2 + Math.floor(rng() * 3);
      const h = rh - 5 - Math.floor(rng() * 3);
      g.fillStyle = tones[Math.floor(rng() * tones.length)];
      g.beginPath(); g.roundRect(x + 2, y, w - 4, h, 6); g.fill();
      g.fillStyle = 'rgba(190,198,240,0.35)'; // luz na borda de cima
      g.fillRect(x + 5, y + 1, w - 10, 2);
      g.fillStyle = 'rgba(16,18,40,0.45)'; // sombra embaixo
      g.fillRect(x + 5, y + h - 3, w - 10, 2);
      if (rng() < 0.4) { // mancha úmida clara
        g.fillStyle = 'rgba(168,178,232,0.20)';
        g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 4, h / 4, 0, 0, 7); g.fill();
      }
      x += w;
    }
  }
  speckle(g, rng, S, 500, ['rgba(12,14,34,0.35)', 'rgba(200,206,246,0.16)', 'rgba(120,110,190,0.20)']);
  return canvasTexture(c);
}

// Mapa de rugosidade do piso: manchas escuras = poças lisas que refletem.
export function makeWetRoughnessTexture(seed) {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.fillStyle = '#b4b4b4'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) {
    const x = rng() * S, y = rng() * S, r = 8 + rng() * 22;
    const grad = g.createRadialGradient(x, y, 1, x, y, r);
    grad.addColorStop(0, 'rgba(38,38,38,0.95)');
    grad.addColorStop(1, 'rgba(38,38,38,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(x, y, r, r * 0.55, rng() * 3, 0, 7); g.fill();
  }
  return canvasTexture(c, false);
}

// Parede de blocos de pedra pintados, fiadas desencontradas e rachaduras.
export function makeWallTexture(seed) {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#2a2d55'; g.fillRect(0, 0, S, S);
  const tones = ['#555a8e', '#4c5184', '#60659c', '#525078', '#5a5f96'];
  const rows = 4, rh = S / rows;
  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -24;
    while (x < S) {
      const w = 38 + Math.floor(rng() * 22);
      const y = r * rh;
      g.fillStyle = tones[Math.floor(rng() * tones.length)];
      g.fillRect(x + 2, y + 2, w - 4, rh - 4);
      g.fillStyle = 'rgba(196,202,244,0.28)';
      g.fillRect(x + 2, y + 2, w - 4, 2);
      g.fillStyle = 'rgba(14,16,38,0.5)';
      g.fillRect(x + 2, y + rh - 4, w - 4, 2);
      if (rng() < 0.5) { // rachadura
        g.fillStyle = 'rgba(18,20,44,0.55)';
        let cx = x + 6 + rng() * (w - 12), cy = y + 4;
        while (cy < y + rh - 5) { g.fillRect(cx, cy, 1, 3); cx += Math.floor(rng() * 3) - 1; cy += 3; }
      }
      x += w;
    }
  }
  speckle(g, rng, S, 650, ['rgba(12,14,34,0.32)', 'rgba(202,208,248,0.14)', 'rgba(110,100,180,0.18)']);
  return canvasTexture(c);
}

// Madeira pintada: tábuas com veios, nós e bordas gastas (degraus).
export function makeWoodTexture(seed) {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  const tones = ['#5d4a63', '#66516b', '#54425e', '#6d5872'];
  const planks = 4, ph = S / planks;
  for (let i = 0; i < planks; i++) {
    g.fillStyle = tones[i % tones.length];
    g.fillRect(0, i * ph, S, ph);
    for (let v = 0; v < 9; v++) { // veios
      g.fillStyle = rng() < 0.5 ? 'rgba(30,22,40,0.4)' : 'rgba(190,168,200,0.18)';
      const y = i * ph + 3 + Math.floor(rng() * (ph - 6));
      g.fillRect(0, y, S, 1);
    }
    if (rng() < 0.8) { // nó
      const x = 14 + rng() * (S - 28), y = i * ph + ph / 2;
      g.fillStyle = 'rgba(34,24,44,0.75)';
      g.beginPath(); g.ellipse(x, y, 4, 3, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(190,168,200,0.35)';
      g.beginPath(); g.ellipse(x, y, 7, 5, 0, 0, 7); g.stroke();
    }
    g.fillStyle = 'rgba(16,12,28,0.8)';
    g.fillRect(0, i * ph + ph - 2, S, 2);
  }
  speckle(g, rng, S, 300, ['rgba(20,14,30,0.3)', 'rgba(200,180,210,0.12)']);
  return canvasTexture(c);
}


// Enxaimel pintado: reboco azulado com vigas escuras e diagonais.
export function makeTimberTexture(seed, plaster = '#6a6fa8', beam = '#2c2440') {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  g.fillStyle = plaster; g.fillRect(0, 0, S, S);
  speckle(g, rng, S, 520, ['rgba(20,22,52,0.28)', 'rgba(214,218,250,0.16)', 'rgba(120,104,190,0.20)']);
  g.fillStyle = beam;
  g.fillRect(0, 0, S, 9); g.fillRect(0, S - 9, S, 9); g.fillRect(0, 58, S, 8);
  g.fillRect(0, 0, 9, S); g.fillRect(S - 9, 0, 9, S); g.fillRect(58, 0, 8, S);
  g.save(); g.translate(32, 32); g.rotate(0.72); g.fillRect(-34, -4, 68, 8); g.restore();
  g.save(); g.translate(96, 96); g.rotate(-0.72); g.fillRect(-34, -4, 68, 8); g.restore();
  g.fillStyle = 'rgba(220,226,255,0.20)';
  g.fillRect(0, 9, S, 2); g.fillRect(9, 0, 2, S);
  return canvasTexture(c);
}

// Telhas escuras azul-violeta com fileiras e brilho úmido.
export function makeRoofTexture(seed) {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#26224a'; g.fillRect(0, 0, S, S);
  const tones = ['#3a3568', '#443d78', '#322d5e', '#4a427f', '#3d346e'];
  for (let y = 0; y < S; y += 16) {
    const off = (y / 16) % 2 ? -10 : 0;
    for (let x = off; x < S; x += 20) {
      g.fillStyle = tones[Math.floor(rng() * tones.length)];
      g.beginPath(); g.roundRect(x + 1, y + 1, 18, 15, 5); g.fill();
      g.fillStyle = 'rgba(190,198,246,0.28)'; g.fillRect(x + 3, y + 2, 14, 2);
      g.fillStyle = 'rgba(10,10,30,0.55)'; g.fillRect(x + 2, y + 13, 16, 2);
    }
  }
  speckle(g, rng, S, 260, ['rgba(8,8,28,0.35)', 'rgba(200,208,250,0.14)']);
  return canvasTexture(c);
}

// Céu noturno em degradê com nuvens pixeladas (fundo/silhueta).
export function makeSkyTexture(seed) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d'); const rng = mulberry32(seed);
  g.imageSmoothingEnabled = false;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#141638'); grad.addColorStop(0.55, '#2b2c5c');
  grad.addColorStop(0.82, '#45407e'); grad.addColorStop(1, '#5a548f');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = rng() < 0.7 ? 'rgba(220,226,255,0.75)' : 'rgba(255,220,170,0.8)';
    g.fillRect(Math.floor(rng() * 256), Math.floor(rng() * 70), 1, 1);
  }
  for (let i = 0; i < 26; i++) {
    const x = rng() * 256, y = 18 + rng() * 72, w = 24 + rng() * 54;
    g.fillStyle = 'rgba(24,24,58,0.55)';
    g.beginPath(); g.ellipse(x, y, w, 5 + rng() * 6, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(126,122,190,0.20)';
    g.beginPath(); g.ellipse(x, y - 3, w * 0.8, 3.5, 0, 0, 7); g.fill();
  }
  const tex = canvasTexture(c);
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
