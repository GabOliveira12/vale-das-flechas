import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const root = process.cwd();
const url = pathToFileURL(join(root, 'index.html')).href;
const errors = [];
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__campaign, null, { timeout: 20000 });
await page.waitForTimeout(300);
await page.evaluate(() => window.__campaign.loadLevel(1));
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.active && s.mode === 'playing' && s.id === 'casa' && !s.transitioning;
}, null, { timeout: 5000 });
await page.waitForTimeout(350);

const loaded = await page.evaluate(() => {
  const s = window.__campaign.getState();
  const l = window.__vale.debug.getLevel();
  const t = l.targets?.[0];
  return {
    state: s,
    gates: l.gates?.length || 0,
    lock: l.locks?.[0]?.locked,
    colliders: l.colliders.length,
    target: t ? { active: t.active, hits: t.hits, radius: t.radius } : null,
    fog: l.atmosphere?.fog || null,
  };
});
check(loaded.state.id === 'casa' && loaded.state.name === 'Casa', 'loadLevel(1) deveria carregar a Casa');
check(loaded.state.enemies === 8, 'a Casa deveria ter os 8 arqueiros da grade');
check(loaded.gates === 6, 'a Casa deveria ter 6 grades G');
check(loaded.lock === true, 'K deveria começar trancado');
check(loaded.target && loaded.target.active === true && loaded.target.hits === 0, 'o alvo porta-casa deveria começar ativo');
check(loaded.fog && loaded.fog.near === 12 && loaded.fog.far === 36, 'a Casa deveria aplicar a névoa clara da Etapa 5');

// 1) Flecha inimiga NÃO abre o cadeado.
await page.evaluate(() => {
  const p = window.__vale.player, e = window.__vale.enemies[0];
  p.invuln = 999;
  p.pos.set(17.25, 4.4, 29.5); p.vel.set(0, 0, 0); p.velY = 0; p.grounded = true;
  e.pos.set(17.25, 4.4, 33.5);
  e.fire();
});
const enemyShot = await page.evaluate(() => ({ owner: window.__vale.debug.arrowStates()[0]?.owner, active: window.__vale.debug.getLevel().targets[0].active }));
check(enemyShot.owner === 'enemy', 'o teste deveria criar uma flecha inimiga');
check(enemyShot.active === true, 'flecha inimiga não deveria abrir o cadeado');
await page.waitForTimeout(400);
const afterEnemyShot = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel(), t = l.targets[0];
  return { active: t.active, hits: t.hits, lock: l.locks[0].locked, colliders: l.colliders.length };
});
check(afterEnemyShot.active === true && afterEnemyShot.hits === 0 && afterEnemyShot.lock === true,
  'flecha inimiga não deveria destravar K nem registrar acerto');
check(afterEnemyShot.colliders === loaded.colliders, 'a porta deveria continuar bloqueando depois da flecha inimiga');

// Recarrega a Casa para os próximos testes (limpa a flecha e reposiciona o jogador em S).
await page.evaluate(() => window.__campaign.loadLevel(1));
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.active && s.mode === 'playing' && s.id === 'casa' && !s.transitioning;
}, null, { timeout: 5000 });
await page.waitForTimeout(350);

// 2) Grades G bloqueiam pés (jogador e inimigos) e deixam flechas/visão passarem.
const gate = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel();
  const g = l.gates[0];
  const col = l.colliders.find((c) => c.gateId === g.id);
  let neighbor = null;
  for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const nx = g.x + dc * 1.5, nz = g.z + dr * 1.5;
    if (window.__vale.debug.solidHitInfo(nx, g.y + 1.2, nz, nx, g.y + 1.2, nz, false) === null) {
      neighbor = { x: nx, z: nz };
      break;
    }
  }
  const straight = window.__vale.debug.solidHitInfo(g.x, g.y + 1.2, g.z - 0.5, g.x, g.y + 1.2, g.z + 0.5, false);
  const wall = l.colliders.find((c) => c.kind === 'box' && c.blocksProjectiles !== false);
  const wallHit = window.__vale.debug.solidHitInfo(
    (wall.minX + wall.maxX) / 2, g.y + 1.2, (wall.minZ + wall.maxZ) / 2 - 0.2,
    (wall.minX + wall.maxX) / 2, g.y + 1.2, (wall.minZ + wall.maxZ) / 2 + 0.2, false);
  const pushedPlayer = window.__vale.debug.pushOut(g.x, g.y + 1.2, g.z, 0.42);
  const pushedEnemy = window.__vale.debug.pushOut(g.x, g.y + 1.2, g.z, 0.45);
  return { g, col, neighbor, straight, wallHit: !!wallHit, pushedPlayer, pushedEnemy };
});
check(gate.col && gate.col.blocksProjectiles === false, 'G deveria ter collider de pés sem bloquear projéteis');
check(gate.straight === null, 'flecha/linha de visão deveria atravessar a grade G');
check(gate.wallHit === true, 'uma parede sólida ainda deveria bloquear o raio (controle negativo)');
check(Math.hypot(gate.pushedPlayer.x - gate.g.x, gate.pushedPlayer.z - gate.g.z) > 0.15, 'pushOut deveria expulsar o jogador da grade');
check(Math.hypot(gate.pushedEnemy.x - gate.g.x, gate.pushedEnemy.z - gate.g.z) > 0.15, 'pushOut deveria expulsar o inimigo da grade');
check(gate.neighbor, 'deveria existir uma célula de piso vizinha à primeira grade');

if (gate.neighbor) {
  await page.evaluate(({ g, n }) => {
    const p = window.__vale.player;
    p.invuln = 999;
    p.pos.set(n.x, g.y, n.z); p.vel.set(0, 0, 0); p.velY = 0; p.grounded = true;
    window.__vale.debug.setCam(Math.atan2(g.x - n.x, g.z - n.z), 0.3, 4.3);
  }, { g: gate.g, n: gate.neighbor });
  await page.waitForTimeout(200);
  await page.keyboard.down('w');
  await page.waitForTimeout(650);
  await page.keyboard.up('w');
  await page.waitForTimeout(120);
  const afterGate = await page.evaluate(() => window.__vale.getState().playerPos);
  const dot = (afterGate.x - gate.g.x) * (gate.neighbor.x - gate.g.x) + (afterGate.z - gate.g.z) * (gate.neighbor.z - gate.g.z);
  check(dot > 0, 'o jogador não deveria atravessar a grade a pé');
  check(Math.hypot(afterGate.x - gate.neighbor.x, afterGate.z - gate.neighbor.z) > 0.2, 'o jogador deveria avançar até encostar na grade');
}

// Volta para S, olhando para a porta.
await page.evaluate(() => {
  const p = window.__vale.player;
  p.pos.set(17.25, 4.4, 33.75); p.vel.set(0, 0, 0); p.velY = 0; p.grounded = true;
  window.__vale.debug.setCam(Math.PI, 0.28, 4.3);
});
await page.waitForTimeout(200);

// 3) K bloqueia a entrada.
const z0 = await page.evaluate(() => window.__vale.getState().playerPos.z);
await page.keyboard.down('w');
await page.waitForTimeout(900);
await page.keyboard.up('w');
await page.waitForTimeout(120);
const zBlocked = await page.evaluate(() => window.__vale.getState().playerPos.z);
check(zBlocked > 33.25 && zBlocked <= z0, 'K deveria bloquear a passagem para a Casa');

// Recua para o arco não ficar dentro da porta e atira no alvo.
await page.keyboard.down('s');
await page.waitForTimeout(330);
await page.keyboard.up('s');
await page.waitForTimeout(150);
const zBack = await page.evaluate(() => window.__vale.getState().playerPos.z);
check(zBack > 33.85, 'o jogador deveria conseguir recuar um pouco dentro de S');
const target = await page.evaluate(() => {
  const t = window.__vale.debug.getLevel().targets[0];
  return { x: t.center.x, y: t.center.y, z: t.center.z };
});
await page.evaluate((t) => window.__vale.debug.aimAtPoint(t.x, t.y, t.z), target);
await page.waitForTimeout(150);
await page.evaluate(() => {
  const p = window.__vale.player;
  p.charging = true; p.charge = 1.6;
  window.__vale.shoot();
});
await page.waitForFunction(() => {
  const t = window.__vale.debug.getLevel().targets?.[0];
  return t && t.active === false && t.hits === 1;
}, null, { timeout: 4000 });
await page.waitForTimeout(200);
const afterShot = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel(), t = l.targets[0];
  return { active: t.active, hits: t.hits, lock: l.locks[0].locked, colliders: l.colliders.length };
});
check(afterShot.active === false && afterShot.hits === 1, 'a flecha do jogador deveria abrir o cadeado uma vez');
check(afterShot.lock === false, 'K deveria ficar destravado');
check(afterShot.colliders === loaded.colliders - 1, 'o collider da porta deveria sair depois de aberto');

// O alvo desativado não pode abrir de novo (exatamente uma vez).
const once = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel(), t = l.targets[0];
  const r = l.onArrowHit(t, null);
  return { r, hits: t.hits };
});
check(once.r === false && once.hits === 1, 'onArrowHit deveria recusar um segundo acionamento');

// Atravessa a porta destravada e sai pelo E.
await page.evaluate(() => window.__vale.debug.setCam(Math.PI, 0.28, 4.3));
await page.waitForTimeout(150);
await page.keyboard.down('w');
await page.waitForTimeout(900);
await page.keyboard.up('w');
await page.waitForTimeout(120);
const afterDoor = await page.evaluate(() => window.__vale.getState().playerPos);
check(afterDoor.z < 32.0, 'depois de destravada, a porta deveria deixar o jogador entrar');
const exit = await page.evaluate(() => window.__vale.debug.getLevel().exit);
await page.evaluate((ex) => { window.__vale.player.pos.set(ex.x, ex.y, ex.z); }, exit);
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.id === 'floresta' && s.phase === 2 && !s.transitioning;
}, null, { timeout: 5000 });

// Recarregar a Casa depois de abrir deve restaurar K trancado (sem mapa mutado).
await page.evaluate(() => window.__campaign.loadLevel(1));
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.id === 'casa' && s.phase === 1 && s.mode === 'playing' && !s.transitioning;
}, null, { timeout: 5000 });
await page.waitForTimeout(250);
const resetCasa = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel(), t = l.targets[0];
  return { lock: l.locks[0].locked, colliders: l.colliders.length, active: t.active, hits: t.hits };
});
check(resetCasa.lock === true && resetCasa.colliders === loaded.colliders && resetCasa.active === true && resetCasa.hits === 0,
  'recarregar a Casa deveria restaurar K trancado, collider e alvo ativo');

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
console.log('✔ Casa passou: K bloqueia, flecha do jogador abre uma vez, flecha inimiga não abre, grades bloqueiam pés e deixam flechas passar.');
