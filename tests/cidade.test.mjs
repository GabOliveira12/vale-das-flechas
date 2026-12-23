// Cidade principal: carga pelo menu, contagens, superfícies verticais,
// distribuição dos inimigos, hitbox em cápsulas e rig GLB.
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const root = process.cwd();
const url = pathToFileURL(join(root, 'index.html')).href;
const errors = [];
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const shell = join(process.env.HOME, 'workspace/.browsers/chrome-headless-shell-linux64/chrome-headless-shell');
const browser = await chromium.launch(existsSync(shell)
  ? { executablePath: shell, headless: true }
  : { channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__campaign, null, { timeout: 30000 });
check(await page.evaluate(() => !!document.querySelector('[data-action="start"]')), 'menu deveria ter botão de iniciar');
await page.evaluate(() => window.__campaign.start());
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.active && !s.transitioning && s.id === 'cidade' && s.mode === 'playing';
}, null, { timeout: 60000 });

const info = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel();
  const es = window.__vale.enemies;
  return {
    counts: l.counts,
    exit: l.exit,
    enemyYs: es.map((e) => Math.round(e.pos.y * 10) / 10),
    anchored: es.filter((e) => e.anchored).length,
    debugPoints: l.debugPoints,
    rigKind: window.__vale.player.rig.kind,
    rigScale: window.__vale.player.rig.visual.scale.y,
    bowChildren: window.__vale.player.rig.bow.children.length,
  };
});
check(info.counts.buildings >= 28 && info.counts.buildings <= 36, `construções 28-36; veio ${info.counts.buildings}`);
check(info.counts.enterable >= 6, `interiores entríveis >=6; veio ${info.counts.enterable}`);
check(info.counts.enemies >= 28 && info.counts.enemies <= 36, `inimigos ~30; veio ${info.counts.enemies}`);
check(info.counts.bridges >= 4, `pontes entre telhados >=4; veio ${info.counts.bridges}`);
check(info.counts.pointLights <= 8, `PointLights reais <=8; veio ${info.counts.pointLights}`);
check(info.exit === null, 'cidade sem saída para outra fase');
check(info.enemyYs.some((y) => y > 8), 'deveria haver inimigos em telhados');
check(info.enemyYs.some((y) => y > 14), 'deveria haver inimigo no topo da torre');
check(info.enemyYs.some((y) => y === 0), 'deveria haver inimigos nas ruas');
check(info.anchored >= 10, `ancorados (telhado/varanda/torre) >=10; veio ${info.anchored}`);
check(info.rigKind === 'glb' && info.rigScale > 1.2, `rig GLB escalado p/ ~1,7m; escala ${info.rigScale}`);
check(info.bowChildren >= 1, 'arco do rig deveria ter a flecha encaixada');

// Superfícies verticais: suporte coerente + jogador não cai ao teleportar.
for (const [name, pt] of Object.entries(info.debugPoints)) {
  const support = await page.evaluate((p) => window.__vale.debug.supportHeightAt(p.x, p.z, p.y + 0.6), pt);
  check(Math.abs(support - pt.y) < 0.05, `supportHeightAt(${name}) deveria ser ${pt.y}; veio ${support}`);
  await page.evaluate((p) => {
    const pl = window.__vale.player;
    pl.pos.set(p.x, p.y + 0.05, p.z); pl.vel.set(0, 0, 0);
  }, pt);
  await page.waitForTimeout(450);
  const y = await page.evaluate(() => window.__vale.player.pos.y);
  check(Math.abs(y - pt.y) < 0.25, `jogador em ${name} deveria ficar em y=${pt.y}; veio ${y.toFixed(2)}`);
}

// Hitbox em cápsulas (pernas/torso/cabeça).
const hits = await page.evaluate(() => {
  const hit = window.__vale.debug.arrowHitsCharacter;
  const pos = { x: 0, y: 0, z: 0 };
  const shot = (x, y) => hit({ x, y, z: -6 }, { x, y, z: 6 }, pos);
  return {
    torso: shot(0, 1.15),
    beside: shot(0.6, 1.15),
    head: shot(0, 1.72),
    legs: shot(0, 0.45),
    aboveHead: shot(0, 2.3),
  };
});
check(hits.torso.hit && !hits.torso.head && hits.torso.part === 'torso', 'tiro no centro do torso deveria acertar sem headshot');
check(!hits.beside.hit, 'tiro 0,6m ao lado do torso deveria errar');
check(hits.head.hit && hits.head.head && hits.head.part === 'head', 'tiro na cabeça deveria ser headshot');
check(hits.legs.hit && !hits.legs.head && hits.legs.part === 'legs', 'tiro nas pernas deveria acertar sem headshot');
check(!hits.aboveHead.hit, 'tiro acima da cabeça deveria errar (sem esfera flutuante)');

await browser.close();
if (errors.length) { console.log('\nERROS:'); errors.forEach((e) => console.log(' -', e)); process.exit(1); }
if (failures.length) { console.log('\nFALHAS:'); failures.forEach((f) => console.log(' -', f)); process.exit(1); }
console.log(`✔ Cidade passou: ${info.counts.buildings} construções (${info.counts.enterable} entríveis), ${info.counts.enemies} inimigos, ${info.counts.colliders} colliders, ${info.counts.surfaces} superfícies, ${info.counts.bridges} pontes, ${info.counts.pointLights} PointLights; superfícies verticais e hitbox OK.`);
