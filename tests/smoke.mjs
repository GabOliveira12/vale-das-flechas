import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

const root = process.cwd();
const url = pathToFileURL(join(root, 'index.html')).href;
mkdirSync(join(root, 'screenshots'), { recursive: true });

const errors = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`);
  else if (msg.type() === 'warning') console.log('[console.warn]', msg.text());
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__vale, null, { timeout: 20000 });
await page.waitForTimeout(1500);

const initial = await page.evaluate(() => window.__vale.getState());
console.log('ESTADO INICIAL:', JSON.stringify(initial));

await page.screenshot({ path: join(root, 'screenshots', 'menu.png') });

// Entra no jogo.
await page.evaluate(() => window.__vale.startVale());
await page.waitForTimeout(800);
const playing = await page.evaluate(() => window.__vale.getState());
console.log('JOGANDO:', JSON.stringify(playing));
await page.screenshot({ path: join(root, 'screenshots', 'playing.png') });

// Testa o disparo com carga cheia (botão direito).
const shotsBefore = playing.shots;
await page.evaluate(() => {
  const p = window.__vale.player;
  p.charging = true;
  p.charge = 1.6;
  window.__vale.shoot();
});
await page.waitForTimeout(300);
const afterShot = await page.evaluate(() => window.__vale.getState());
console.log('DISPARO (carga cheia):', `shots ${shotsBefore} -> ${afterShot.shots}`);

// Teletransporta para a frente das Ruínas para inspecionar o mundo.
await page.evaluate(() => window.__vale.teleport(0, 18));
await page.waitForTimeout(1200);
await page.screenshot({ path: join(root, 'screenshots', 'ruins.png') });

await page.evaluate(() => window.__vale.teleport(23, 20));
await page.waitForTimeout(1200);
await page.screenshot({ path: join(root, 'screenshots', 'lake.png') });

// Testa a coleta de uma flecha derrubada por um inimigo: o contador deve
// subir exatamente uma vez e a flecha sair da lista de coletáveis.
await page.evaluate(() => window.__vale.resetVale());
await page.waitForTimeout(120);
const pickupSetup = await page.evaluate(() => {
  const game = window.__vale;
  const enemy = game.enemies.find((e) => e.alive && !e.anchored);
  const before = game.getState();
  const drop = {
    x: enemy.pos.x + Math.cos(enemy.yaw + 1.2) * 0.45,
    y: enemy.pos.y + 0.05,
    z: enemy.pos.z + Math.sin(enemy.yaw + 1.2) * 0.45,
  };
  enemy.takeDamage(999, game.player.pos.clone(), false);
  return {
    ammo: before.ammo,
    pickups: before.pickups,
    pickupsAfterDrop: game.getState().pickups,
    drop,
  };
});
console.log('COLETA: drop criado', pickupSetup.pickups, '->', pickupSetup.pickupsAfterDrop);
await page.evaluate((drop) => {
  const p = window.__vale.player;
  p.pos.set(drop.x, drop.y, drop.z);
  p.vel.set(0, 0, 0);
  p.velY = 0;
  p.grounded = true;
}, pickupSetup.drop);
await page.waitForTimeout(140);
const pickupAfter = await page.evaluate(() => window.__vale.getState());
await page.waitForTimeout(200);
const pickupLater = await page.evaluate(() => window.__vale.getState());
console.log('COLETA: munição', pickupSetup.ammo, '->', pickupAfter.ammo, '(depois:', pickupLater.ammo + ')', 'pickups', pickupSetup.pickupsAfterDrop, '->', pickupAfter.pickups);

await browser.close();

if (errors.length) {
  console.log('\nERROS ENCONTRADOS:');
  for (const e of errors) console.log(' -', e);
  process.exit(1);
}

if (afterShot.shots <= shotsBefore) {
  console.log('FALHA: o disparo não incrementou o contador.');
  process.exit(1);
}

if (pickupSetup.pickupsAfterDrop !== pickupSetup.pickups + 1) {
  console.log('FALHA: o drop da flecha não entrou na lista de coletáveis.');
  process.exit(1);
}
if (pickupAfter.ammo !== pickupSetup.ammo + 1) {
  console.log('FALHA: a coleta deveria somar exatamente 1 flecha.');
  process.exit(1);
}
if (pickupAfter.pickups !== pickupSetup.pickups) {
  console.log('FALHA: a flecha coletada não saiu da lista de coletáveis.');
  process.exit(1);
}
if (pickupLater.ammo !== pickupAfter.ammo || pickupLater.pickups !== pickupAfter.pickups) {
  console.log('FALHA: a coleta de flecha foi contada mais de uma vez.');
  process.exit(1);
}

console.log('\n✔ Smoke test passou sem erros de console.');
