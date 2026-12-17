import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const root = process.cwd();
const url = pathToFileURL(join(root, 'index.html')).href;
const errors = [];
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__vale, null, { timeout: 20000 });
await page.waitForTimeout(400);
check(await page.evaluate(() => window.__vale.debug.getLevel()?.id === 'vale'), 'o nível de fallback inicial deveria ser o vale');

await page.evaluate(() => window.__vale.startGame());
await page.waitForTimeout(300);

// Nível sintético: piso y=20, sem terreno/água do vale, sem inimigos ativos.
// O nível fica ativo só nesta página de teste.
const setup = await page.evaluate(() => {
  const game = window.__vale;
  const level = {
    id: 'teste-base', index: -1, name: 'Teste base', floorY: 20, ceilingY: 30,
    spawn: { x: 0, y: 20, z: 8, yaw: Math.PI },
    exit: null, root: null, atmosphere: null,
    colliders: [], surfaces: [], targets: [],
    bounds: { contains: () => true, clampXZ: () => {}, isOutside: () => false },
    groundAt: () => 20,
    surfaceAt: () => 20,
    terrainAt: () => 20,
    waterAt: () => 0,
    onArrowHit: null, interact: null, update() {}, reset() {}, dispose() {},
  };
  game.debug.setLevel(level);
  game.enemies.forEach((e) => { e.alive = false; e.pos.set(1000, 0, 1000); });
  const p = game.player;
  p.invuln = 999;
  p.dead = false;
  p.fainted = false;
  p.gliding = false;
  p.pos.set(0, 22, 8);
  p.vel.set(0, 0, 0);
  p.velY = 0;
  p.grounded = false;
  return { levelId: game.debug.getLevel().id };
});
check(setup.levelId === 'teste-base', 'shared.level deveria apontar para o runtime sintético');

await page.waitForTimeout(800);
const afterFall = await page.evaluate(() => {
  const p = window.__vale.player;
  return { y: p.pos.y, grounded: p.grounded };
});
check(Math.abs(afterFall.y - 20) < 0.05, `o jogador deveria pousar no piso em y=20 (y=${afterFall.y})`);
check(afterFall.grounded === true, 'o jogador deveria ficar apoiado no piso em y=20');

await page.evaluate(() => {
  const p = window.__vale.player;
  const level = window.__vale.debug.getLevel();
  p.pos.set(0, 20, 6);
  p.vel.set(0, 0, 0);
  p.velY = 0;
  p.grounded = true;
  window.__vale.debug.setCam(Math.PI, 0.08, 4);
  level.colliders.push({
    kind: 'box', minX: -1.6, maxX: 1.6, minZ: 2.7, maxZ: 3.3, y0: 20, y1: 24,
  });
});
await page.waitForTimeout(120);
await page.keyboard.down('w');
await page.waitForTimeout(700);
await page.keyboard.up('w');
const afterWallWalk = await page.evaluate(() => {
  const p = window.__vale.player;
  return { x: p.pos.x, y: p.pos.y, z: p.pos.z };
});
check(afterWallWalk.z >= 3.3 && afterWallWalk.z <= 3.85, `o jogador não deveria atravessar a parede AABB (z=${afterWallWalk.z})`);
check(Math.abs(afterWallWalk.y - 20) < 0.05, `o jogador deveria continuar no piso em y=20 ao encostar na parede (y=${afterWallWalk.y})`);

// Flecha do jogador: deve parar na caixa AABB.
await page.evaluate(() => {
  const p = window.__vale.player;
  p.pos.set(0, 20, 8);
  p.vel.set(0, 0, 0);
  p.velY = 0;
  p.grounded = true;
  window.__vale.debug.aimAtPoint(0, 21.2, 3);
});
await page.waitForTimeout(250);
await page.evaluate(() => {
  const p = window.__vale.player;
  p.charging = true;
  p.charge = 1.6;
});
await page.waitForTimeout(60);
await page.evaluate(() => window.__vale.shoot());
await page.waitForTimeout(350);
const arrowStates = await page.evaluate(() => window.__vale.debug.arrowStates());
const wallArrow = arrowStates.find((a) => a.owner === 'player' && a.stuck && a.z >= 2.7 && a.z <= 3.6);
check(!!wallArrow, `a flecha deveria parar na parede AABB (estado: ${JSON.stringify(arrowStates)})`);

// Visão: campo aberto alcança; caixa bloqueia; superfícies caminháveis não
// devem bloquear a visão (a visão usa includeSurfaces=false).
const visibility = await page.evaluate(() => {
  const game = window.__vale;
  const level = game.debug.getLevel();
  const e = game.enemies[0];
  const p = game.player;
  p.pos.set(0, 20, 16);
  p.crouching = false;
  p.dead = false;
  e.pos.set(0, 20, 8);
  e.yaw = 0;
  const open = game.debug.visionStatus(0);
  const before = level.colliders.length;
  level.colliders.push({
    kind: 'box', minX: -1.6, maxX: 1.6, minZ: 11.5, maxZ: 12.3, y0: 20, y1: 24,
  });
  const blocked = game.debug.visionStatus(0);
  level.colliders.length = before;
  level.surfaces.push({ kind: 'circle', x: 0, z: 12, r: 3, y: 21.4 });
  const withSurface = game.debug.visionStatus(0);
  return { open, blocked, withSurface };
});
check(visibility.open.ok === true && visibility.open.reason === 'visible', `campo aberto deveria ser visível (${JSON.stringify(visibility.open)})`);
check(visibility.blocked.ok === false && visibility.blocked.reason === 'solid', 'a visão deveria ser bloqueada pela caixa AABB');
check(visibility.blocked.blocker?.shape === 'box' && Number.isInteger(visibility.blocked.blocker?.index), 'o bloqueio deveria reportar o colisor de caixa e seu índice');
check(visibility.withSurface.ok === true && visibility.withSurface.reason === 'visible', `superfície caminhável não deveria bloquear a visão (${JSON.stringify(visibility.withSurface)})`);

await browser.close();

if (errors.length) {
  console.log('\nERROS ENCONTRADOS:');
  for (const e of errors) console.log(' -', e);
  process.exit(1);
}
if (failures.length) {
  console.log('\nFALHAS:');
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
console.log('✔ Base de colisão/runtime passou: piso y=20, parede AABB, flecha e visão.');
