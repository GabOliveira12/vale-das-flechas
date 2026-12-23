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
  return s.active && !s.transitioning && s.id === 'cidade';
}, null, { timeout: 60000 });
const started = await page.evaluate(() => window.__campaign.getState());
check(started.phase === 0 && started.name === 'Cidade', 'o botão Novo jogo deveria carregar a Cidade (fase única)');
check(started.valeVisible === false, 'o grupo do vale deveria ficar escondido na campanha');
check(started.mode === 'playing', 'a campanha deveria entrar em state.mode playing');
check(started.enemies === 32, 'a Cidade deveria ter 32 arqueiros distribuídos');
const cidadeLevel = await page.evaluate(() => {
  const l = window.__vale.debug.getLevel();
  return { fog: l.atmosphere?.fog || null, exit: l.exit, cameraCollision: !!l.cameraCollision };
});
check(cidadeLevel.fog && cidadeLevel.fog.near === 20 && cidadeLevel.fog.far === 96, 'a Cidade deveria aplicar a névoa azul-violeta');
check(cidadeLevel.exit === null, 'a Cidade não deveria ter saída para outra fase');
check(cidadeLevel.cameraCollision === true, 'a Cidade deveria ativar a colisão de câmera (interiores)');

// F3 continua funcionando depois de trocar para um runtime de campanha.
await page.keyboard.press('F3');
await page.waitForTimeout(80);
check(await page.evaluate(() => !!document.querySelector('#vision-debug')), 'F3 deveria continuar abrindo o diagnóstico de visão');
await page.keyboard.press('F3');

// Morte -> overlay de derrota -> reinício pela campanha -> sem vazamentos.
await page.evaluate(() => { const p = window.__vale.player; p.invuln = 0; p.takeHit(5); });
await page.waitForFunction(() => window.__campaign.getState().mode === 'lost', null, { timeout: 60000 });
const afterDeath = await page.evaluate(() => window.__campaign.getState());
check(afterDeath.mode === 'lost', 'a morte deveria continuar levando ao estado lost');
await page.evaluate(() => window.__campaign.restart());
await page.waitForFunction(() => {
  const s = window.__campaign.getState();
  return s.active && !s.transitioning && s.id === 'cidade' && s.mode === 'playing';
}, null, { timeout: 60000 });
const restarted = await page.evaluate(() => ({ ...window.__campaign.getState(), health: window.__vale.getState().health }));
check(restarted.health === 5, 'reiniciar deveria restaurar a vida');
check(restarted.enemies === 32 && restarted.arrows === 0 && restarted.particles === 0 && restarted.pickups === 0,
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
// Sem saída: limpar os inimigos vence; advance final também fecha a campanha.
check(await page.evaluate(() => window.__campaign.advance()), 'o advance final deveria iniciar a transição de vitória');
await page.waitForFunction(() => window.__campaign.getState().mode === 'won', null, { timeout: 60000 });
check(await page.evaluate(() => window.__campaign.getState().completed === true), 'a campanha deveria marcar completed ao final da Cidade');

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
console.log('✔ Gerenciador de campanha passou: menu, Cidade→vitória, morte/reset, limpeza e retorno.');
