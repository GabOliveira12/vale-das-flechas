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

const initial = await page.evaluate(() => window.__campaign.getState());
check(initial.active === false && initial.levelId === 'vale', 'o menu deveria começar no runtime de fallback do vale');
check(initial.valeVisible === true, 'o vale deveria estar visível no fundo do menu');

// O botão principal inicia a campanha; não deve existir botão separado do vale.
await page.click('[data-action="start"]');
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.active && !s.transitioning && s.id === 'porao';
}, null, { timeout: 5000 });
const started = await page.evaluate(() => window.__campaign.getState());
check(started.phase === 0 && started.name === 'Porão', 'o botão Novo jogo deveria carregar o Porão (fase 0)');
check(started.valeVisible === false, 'o grupo do vale deveria ficar escondido na campanha');
check(started.mode === 'playing', 'a campanha deveria entrar em state.mode playing');
check(started.enemies === 8, 'o Porão deveria ter os 8 arqueiros da grade (sem os 21 do vale)');
const poraoLevel = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel();
  return { fog: l.atmosphere?.fog || null, exit: l.exit, cameraCollision: !!l.cameraCollision };
});
check(poraoLevel.fog && poraoLevel.fog.near === 4 && poraoLevel.fog.far === 22, 'o Porão deveria aplicar a névoa escura da Etapa 4');
check(poraoLevel.exit && poraoLevel.exit.y === 0, 'o Porão deveria ter a saída na escada (E)');
check(poraoLevel.cameraCollision === true, 'o Porão deveria ativar a colisão de câmera interior');

// F3 continua funcionando depois de trocar para um runtime de campanha.
await page.keyboard.press('F3');
await page.waitForTimeout(80);
check(await page.evaluate(() => !!document.querySelector('#vision-debug')), 'F3 deveria continuar abrindo o diagnóstico de visão');
await page.keyboard.press('F3');

// Morte -> overlay de derrota -> reinício pela campanha -> sem vazamentos.
await page.evaluate(() => { const p = window.__vale.player; p.invuln = 0; p.takeHit(5); });
await page.waitForFunction(() => window.__campaign.getState().mode === 'lost', null, { timeout: 5000 });
const afterDeath = await page.evaluate(() => window.__campaign.getState());
check(afterDeath.mode === 'lost', 'a morte deveria continuar levando ao estado lost');
await page.evaluate(() => window.__campaign.restart());
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.active && !s.transitioning && s.id === 'porao' && s.mode === 'playing';
}, null, { timeout: 5000 });
const restarted = await page.evaluate(() => ({ ...window.__campaign.getState(), health: window.__vale.getState().health }));
check(restarted.health === 5, 'reiniciar deveria restaurar a vida');
check(restarted.enemies === 8 && restarted.arrows === 0 && restarted.particles === 0 && restarted.pickups === 0,
  'reiniciar não deveria deixar entidades da tentativa anterior');

// Dispara uma flecha e confirma que o avanço limpa flechas/partículas ao trocar de fase.
await page.evaluate(() => {
  const p = window.__vale.player;
  p.charging = true;
  p.charge = 1.6;
  window.__vale.shoot();
});
await page.waitForTimeout(80);
check(await page.evaluate(() => window.__campaign.getState().arrows > 0), 'o disparo de teste deveria criar uma flecha');
// A saída da escada do Porão (E) dispara a transição para a Casa.
const poraoExit = await page.evaluate(() => window.__vale.debug.getLevel().exit);
await page.evaluate((ex) => { window.__vale.player.pos.set(ex.x, ex.y, ex.z); }, poraoExit);
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.phase === 1 && !s.transitioning && s.id === 'casa';
}, null, { timeout: 5000 });
const casa = await page.evaluate(() => window.__campaign.getState());
check(casa.name === 'Casa', 'a segunda fase deveria se chamar Casa');
check(casa.arrows === 0 && casa.particles === 0 && casa.enemies === 8 && casa.pickups === 0,
  'a troca de fase não deveria deixar flechas, partículas, pickups ou inimigos da fase anterior');
// A Casa real é coberta pelo teste específico (casa-phase). Aqui seguimos o
// fluxo de fases do gerenciador para a Floresta.
check(await page.evaluate(() => window.__campaign.advance()), 'advance deveria iniciar a transição da Casa para a Floresta');
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.phase === 2 && !s.transitioning && s.id === 'floresta';
}, null, { timeout: 5000 });
const floresta = await page.evaluate(() => window.__campaign.getState());
check(floresta.name === 'Floresta', 'a terceira fase deveria se chamar Floresta');
const forestLevel = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel();
  return {
    id: l.id,
    floorY: l.floorY,
    ground: l.groundAt(0, 0),
    terrain: l.terrainAt(0, 0),
    water: l.waterAt(0, 0),
    playerY: window.__vale.getState().playerPos.y,
    colliders: l.colliders.length,
    boxes: l.colliders.every((c) => c.kind === 'box'),
    posts: l.posts?.length,
    fog: l.atmosphere?.fog || null,
    sharesValeColliders: l.colliders === window.__vale.world.colliders,
    sharesValeSurfaces: l.surfaces === window.__vale.vertical.surfaces,
    boundCenter: l.bounds.contains(0, 0),
    boundEdge: l.bounds.contains(15.5, 0),
  };
});
check(forestLevel.id === 'floresta' && forestLevel.floorY === 10.2 && forestLevel.ground === 10.2 && forestLevel.terrain === 10.2,
  'a Floresta deveria usar piso próprio em y=10,2');
check(forestLevel.water === 0 && Math.abs(forestLevel.playerY - 10.2) < 0.01, 'o jogador deveria nascer no chão da clareira');
check(forestLevel.colliders > 0 && forestLevel.colliders <= 180 && forestLevel.boxes, 'a Floresta deveria ter no máximo 180 AABBs de obstáculo');
check(forestLevel.posts === 4, 'a Floresta deveria expor os quatro postos da máscara');
check(forestLevel.fog && forestLevel.fog.near === 14 && forestLevel.fog.far === 42, 'a Floresta deveria aplicar a névoa verde da Fase 3');
check(forestLevel.sharesValeColliders === false && forestLevel.sharesValeSurfaces === false,
  'a Floresta não deveria usar o terreno/colisores do vale');
check(forestLevel.boundCenter === true && forestLevel.boundEdge === false, 'o limite circular da clareira deveria ser próprio');

// O advance final chama a vitória (a asa-delta real entra na Etapa 7).
check(await page.evaluate(() => window.__campaign.advance()), 'o advance final deveria iniciar a transição de vitória');
await page.waitForFunction(() => window.__campaign.getState().mode === 'won', null, { timeout: 6000 });
check(await page.evaluate(() => window.__campaign.getState().completed === true), 'a campanha deveria marcar completed ao final da Floresta');

// Voltando ao título: apenas menu, vale como fundo, sem campanha ativa.
await page.evaluate(() => window.__campaign.toTitle());
await page.waitForTimeout(120);
const title = await page.evaluate(() => ({
  ...window.__campaign.getState(),
  overlay: document.querySelector('#overlay').dataset.kind,
  overlayHidden: document.querySelector('#overlay').classList.contains('hidden'),
}));
check(title.active === false && title.mode === 'menu' && title.levelId === 'vale', 'o título deveria desativar a campanha e voltar ao runtime de fallback');
check(title.valeVisible === true && title.overlay === 'menu' && !title.overlayHidden, 'o título deveria restaurar somente o menu com o vale ao fundo');
check(title.enemies === 0 && title.arrows === 0 && title.particles === 0 && title.pickups === 0,
  'voltar ao título não deveria deixar entidades da campanha');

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
console.log('✔ Gerenciador de campanha passou: menu, Porão→Casa→Floresta→vitória, morte/reset, limpeza e retorno.');
