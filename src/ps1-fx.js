// Grão animado e dither Bayer 4x4 aplicados sobre HUD e menus (overlay DOM).
const ps1FxEl = document.querySelector('#ps1-fx');
let ps1FxReady = false;

// ---- Pós-processamento 2D da HUD/menus (grão + dither) -------------------
export function initPs1Fx() {
  if (ps1FxReady || !ps1FxEl) return;
  const grainEl = ps1FxEl.querySelector('.ps1-grain');
  const ditherEl = ps1FxEl.querySelector('.ps1-dither');
  if (!grainEl || !ditherEl) return;

  // Tile de ruído 128x128 gerado por canvas (sem arquivo externo).
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = grainCanvas.height = 128;
  const gctx = grainCanvas.getContext('2d');
  const gimg = gctx.createImageData(128, 128);
  let seed = 0x9e3779b9;
  for (let i = 0; i < 128 * 128; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = seed >>> 24;
    gimg.data[i * 4] = v;
    gimg.data[i * 4 + 1] = v;
    gimg.data[i * 4 + 2] = v;
    gimg.data[i * 4 + 3] = 255;
  }
  gctx.putImageData(gimg, 0, 0);

  // Matsuura/Thrun 4x4 Bayer clássico.
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const ditherCanvas = document.createElement('canvas');
  ditherCanvas.width = ditherCanvas.height = 4;
  const dctx = ditherCanvas.getContext('2d');
  const dimg = dctx.createImageData(4, 4);
  for (let i = 0; i < 16; i++) {
    const v = Math.round(((bayer[i] + 0.5) / 16) * 255);
    dimg.data[i * 4] = v;
    dimg.data[i * 4 + 1] = v;
    dimg.data[i * 4 + 2] = v;
    dimg.data[i * 4 + 3] = 255;
  }
  dctx.putImageData(dimg, 0, 0);

  grainEl.style.backgroundImage = `url(${grainCanvas.toDataURL()})`;
  ditherEl.style.backgroundImage = `url(${ditherCanvas.toDataURL()})`;
  ps1FxReady = true;
}

export function setPs1FxScale(scale) {
  if (!ps1FxEl) return;
  ps1FxEl.dataset.scale = String(scale);
  const grainEl = ps1FxEl.querySelector('.ps1-grain');
  const ditherEl = ps1FxEl.querySelector('.ps1-dither');
  if (grainEl) grainEl.style.backgroundSize = `${128 * scale}px ${128 * scale}px`;
  if (ditherEl) ditherEl.style.backgroundSize = `${4 * scale}px ${4 * scale}px`;
  // 15 passos por segundo (1s / steps(15)): passo de 37 x 53 pixels lógicos.
  ps1FxEl.style.setProperty('--ps1-grain-dx', `${-37 * scale * 15}px`);
  ps1FxEl.style.setProperty('--ps1-grain-dy', `${-53 * scale * 15}px`);
}

// Intensidade do overlay DOM por fase; sem config, valores originais.
export function setPs1FxIntensity(post = null) {
  if (!ps1FxEl) return;
  const grainEl = ps1FxEl.querySelector('.ps1-grain');
  const ditherEl = ps1FxEl.querySelector('.ps1-dither');
  if (grainEl) grainEl.style.opacity = String(post?.overlayGrain ?? 0.08);
  if (ditherEl) ditherEl.style.opacity = String(post?.overlayDither ?? 0.05);
}
