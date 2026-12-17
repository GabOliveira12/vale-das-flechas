import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, 'src');

function fontDataUri(rel) {
  const buf = readFileSync(join(root, 'node_modules', rel));
  return `data:font/woff2;base64,${buf.toString('base64')}`;
}

const fonts = `
@font-face {
  font-family: 'Fraunces';
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url(${fontDataUri('@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2')}) format('woff2-variations');
}
@font-face {
  font-family: 'Fraunces';
  font-style: italic;
  font-weight: 100 900;
  font-display: swap;
  src: url(${fontDataUri('@fontsource-variable/fraunces/files/fraunces-latin-wght-italic.woff2')}) format('woff2-variations');
}
@font-face {
  font-family: 'Manrope';
  font-style: normal;
  font-weight: 200 800;
  font-display: swap;
  src: url(${fontDataUri('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2')}) format('woff2-variations');
}
@font-face {
  font-family: 'VT323';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(${fontDataUri('@fontsource/vt323/files/vt323-latin-400-normal.woff2')}) format('woff2');
}
@font-face {
  font-family: 'Silkscreen';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(${fontDataUri('@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2')}) format('woff2');
}
@font-face {
  font-family: 'Silkscreen';
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url(${fontDataUri('@fontsource/silkscreen/files/silkscreen-latin-700-normal.woff2')}) format('woff2');
}
@font-face {
  font-family: 'Press Start 2P';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(${fontDataUri('@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2')}) format('woff2');
}
`;

const css = readFileSync(join(src, 'style.css'), 'utf8');

const bundle = await build({
  entryPoints: [join(src, 'game.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: false,
  write: false,
  logLevel: 'warning',
});

let js = bundle.outputFiles[0].text;
// Evita fechar o <script> prematuramente por qualquer string literal.
js = js.replace(/<\/script>/gi, '<\\/script>');

// O GLB do arqueiro vai embutido em base64 para funcionar também abrindo o
// index.html direto (file://), onde fetch/XHR são bloqueados pelo navegador.
const archerB64 = readFileSync(join(root, 'assets/models/archer_rigged.glb')).toString('base64');
const otterB64 = readFileSync(join(root, 'assets/models/otter_rigged.glb')).toString('base64');
const portraitB64 = readFileSync(join(root, 'assets/reference/portrait.png')).toString('base64');

let html = readFileSync(join(src, 'index.template.html'), 'utf8');
html = html
  .replace('/*__FONTS__*/', fonts)
  .replace('/*__CSS__*/', css)
  .replace('/*__ARCHER_B64__*/', archerB64)
  .replace('/*__OTTER_B64__*/', otterB64)
  .replace('/*__PORTRAIT_B64__*/', portraitB64)
  .replace('/*__BUNDLE__*/', js);

const out = join(root, 'index.html');
writeFileSync(out, html);
console.log(`✔ index.html gerado (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
