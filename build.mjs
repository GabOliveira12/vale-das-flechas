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
const archerB64 = readFileSync(join(root, 'assets/models/archer.glb')).toString('base64');

let html = readFileSync(join(src, 'index.template.html'), 'utf8');
html = html
  .replace('/*__FONTS__*/', fonts)
  .replace('/*__CSS__*/', css)
  .replace('/*__ARCHER_B64__*/', archerB64)
  .replace('/*__BUNDLE__*/', js);

const out = join(root, 'index.html');
writeFileSync(out, html);
console.log(`✔ index.html gerado (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
