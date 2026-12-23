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

// Visão: parede bloqueia detecção e disparo; céu aberto detecta.
const vision = await page.evaluate(() => {
  const v = window.__vale;
  const lvl = v.debug.getLevel();
  const wall = lvl.colliders.find((c) => c.kind === 'box' && c.y1 >= 3.5 && ((c.maxX - c.minX) < 0.6 || (c.maxZ - c.minZ) < 0.6) && Math.max(c.maxX - c.minX, c.maxZ - c.minZ) > 4);
  const cx = (wall.minX + wall.maxX) / 2, cz = (wall.minZ + wall.maxZ) / 2;
  const thinX = (wall.maxX - wall.minX) < (wall.maxZ - wall.minZ);
  const e = v.enemies.find((en) => !en.anchored);
  const idx = v.enemies.indexOf(e);
  e.pos.set(thinX ? cx + 3.2 : cx, 0, thinX ? cz : cz + 3.2);
  e.home.copy(e.pos); e.alerted = false; e.drawing = false;
  v.player.pos.set(thinX ? cx - 3.2 : cx, 0, thinX ? cz : cz - 3.2);
  v.player.vel.set(0, 0, 0);
  e.yaw = Math.atan2(v.player.pos.x - e.pos.x, v.player.pos.z - e.pos.z);
  const behindWall = v.debug.visionStatus(idx);
  e.alert(); e.cooldown = 0;
  const alertedBehindWall = e.alerted;
  e.pos.set(0, 0, 34); e.home.copy(e.pos); e.yaw = 0; e.alerted = false;
  v.player.pos.set(0, 0, 40);
  const open = v.debug.visionStatus(idx);
  return { behindWall, open, alertedBehindWall };
});
check(!vision.behindWall.ok && vision.behindWall.reason === 'solid', `atrás da parede não deveria ver; veio ${JSON.stringify(vision.behindWall)}`);
check(vision.open.ok, `em céu aberto deveria ver; veio ${JSON.stringify(vision.open)}`);
// Alertado atrás da parede por 3,5s: sem armar arco, sem flecha inimiga.
await page.evaluate(() => {
  const v = window.__vale;
  const lvl = v.debug.getLevel();
  const wall = lvl.colliders.find((c) => c.kind === 'box' && c.y1 >= 3.5 && ((c.maxX - c.minX) < 0.6 || (c.maxZ - c.minZ) < 0.6) && Math.max(c.maxX - c.minX, c.maxZ - c.minZ) > 4);
  const cx = (wall.minX + wall.maxX) / 2, cz = (wall.minZ + wall.maxZ) / 2;
  const thinX = (wall.maxX - wall.minX) < (wall.maxZ - wall.minZ);
  const e = v.enemies.find((en) => !en.anchored);
  e.pos.set(thinX ? cx + 3.2 : cx, 0, thinX ? cz : cz + 3.2);
  e.home.copy(e.pos);
  v.player.pos.set(thinX ? cx - 3.2 : cx, 0, thinX ? cz : cz - 3.2);
  e.alert(); e.cooldown = 0;
});
await page.waitForTimeout(3500);
const behindWallState = await page.evaluate(() => {
  const v = window.__vale;
  const e = v.enemies.find((en) => !en.anchored);
  return { drawing: e.drawing, seesPlayer: e.seesPlayer, enemyArrows: v.debug.arrowStates().filter((a) => a.owner === 'enemy').length };
});
check(!behindWallState.drawing && !behindWallState.seesPlayer && behindWallState.enemyArrows === 0,
  `alertado atrás da parede não deveria armar/atirar; veio ${JSON.stringify(behindWallState)}`);

// Mira: flecha converge ao centro da mira (inimigo centrado a 20 m,
// carga mínima e máxima acertam o torso).
async function aimShot(charge, dist) {
  await page.evaluate((d) => {
    const v = window.__vale;
    v.player.pos.set(0, 0, 40); v.player.vel.set(0, 0, 0); v.player.yaw = Math.PI;
    v.player.arrows = 8; v.player.health = 5; v.player.dead = false;
    v.player.charging = false; v.player.fainted = false; v.player.holdTime = 0;
    const e = v.enemies.find((en) => en.anchored);
    // Isola o alvo: nenhum outro inimigo cruza a linha de tiro.
    for (const o of v.enemies) {
      if (o === e) continue;
      o.pos.set(44, 0, 44); o.home.set(44, 0, 44); o.alerted = false; o.drawing = false;
    }
    e.pos.set(0, 0, 40 - d); e.home.copy(e.pos);
    e.hp = 100; e.alive = true; e.alerted = false; e.drawing = false;
    v.debug.aimAtPoint(0, 1.15, 40 - d);
  }, dist);
  await page.waitForTimeout(700);
  for (let i = 0; i < 80; i++) {
    const err = await page.evaluate((d) => {
      const v = window.__vale;
      const c = v.debug.cameraInfo();
      const dx = 0 - c.pos[0], dy = 1.15 - c.pos[1], dz = (40 - d) - c.pos[2];
      const len = Math.hypot(dx, dy, dz);
      const want = [dx / len, dy / len, dz / len];
      const e = Math.hypot(want[0] - c.dir[0], want[1] - c.dir[1], want[2] - c.dir[2]);
      v.debug.setCam(Math.atan2(want[0], want[2]),
        Math.asin(Math.max(-1, Math.min(1, -want[1]))), 4.3);
      return e;
    }, dist);
    await page.waitForTimeout(350);
    if (err < 0.004) break;
  }
  await page.evaluate((c) => {
    window.__vale.player.health = 5; window.__vale.player.dead = false;
    window.__vale.player.fainted = false; window.__vale.player.holdTime = 0;
    window.__vale.player.charging = true;
    window.__vale.player.charge = c;
    window.__vale.shoot();
  }, charge);
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(700);
    const hp = await page.evaluate(() => window.__vale.enemies.find((e) => e.anchored).hp);
    if (hp < 100) return hp;
  }
  console.log('MIRA FALHOU', JSON.stringify(await page.evaluate(() => {
    const v = window.__vale;
    const e = v.enemies.find((en) => en.anchored);
    return { cam: v.debug.cameraInfo(), player: [v.player.pos.x, v.player.pos.y, v.player.pos.z],
      enemy: [e.pos.x, e.pos.y, e.pos.z], hp: e.hp, arrows: v.debug.arrowStates(),
      playerArrows: v.player.arrows, fainted: v.player.fainted, dead: v.player.dead };
  })));
  return 100;
}
check(await aimShot(0.05, 20) < 100, 'mira: carga mínima a 20m deveria acertar o inimigo centrado');
check(await aimShot(10, 20) < 100, 'mira: carga máxima a 20m deveria acertar o inimigo centrado');


await browser.close();
if (errors.length) { console.log('\nERROS:'); errors.forEach((e) => console.log(' -', e)); process.exit(1); }
if (failures.length) { console.log('\nFALHAS:'); failures.forEach((f) => console.log(' -', f)); process.exit(1); }
console.log(`✔ Cidade passou: ${info.counts.buildings} construções (${info.counts.enterable} entríveis), ${info.counts.enemies} inimigos, ${info.counts.colliders} colliders, ${info.counts.surfaces} superfícies, ${info.counts.bridges} pontes, ${info.counts.pointLights} PointLights; superfícies verticais, hitbox, visão sem atravessar parede e mira no centro OK.`);
