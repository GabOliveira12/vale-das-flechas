# Plano — Campanha vertical do Vale das Flechas

## 0. Escopo e decisões confirmadas

Este documento é só de planejamento: **não altera o jogo nesta etapa**. O objetivo é uma campanha linear de três fases dentro de um pote de ração gigante, reaproveitando o jogador, os arqueiros, as flechas, as partículas e o pós-processamento PS1 que já existem.

Decisões confirmadas:

- A campanha **substitui o Vale aberto** como jogo principal: “Jogar/Novo jogo” começa no Porão. O código do vale atual pode ficar como base/regressão interna, mas não aparece como modo no menu.
- O alvo é **cerca de 8 inimigos por andar**; o plano usa 8 em cada uma das três fases.
- Os postos de comando são ativados com **E** no teclado ou **Y** no controle.
- A campanha termina ao usar a **asa-delta** no topo da árvore central.
- O jogador começa cada fase no `S` e a próxima fase só é carregada depois de um pequeno fade ao alcançar o `E`. A subida é temática/vertical; não é necessário alinhar fisicamente todas as escadas entre plantas.
- Cada fase tem seu próprio `THREE.Group`, seus colisores, superfícies, iluminação, névoa, inimigos e estado de objetivos.

## 1. Leitura das imagens e do código

### 1.1 Imagens anexadas

- **GERAL.jpeg (768×768)** — corte vertical de um recipiente retangular vermelho de ração. Mostra três faixas empilhadas: porão basal, uma casa/canil intermediário e o topo aberto com uma árvore imensa. As paredes têm rachaduras, patinhas e manchas; há correntes, escadas, grades, ossos, tigelas e vigas vermelhas. A árvore do topo extrapola a borda do recipiente.
- **room 1.jpeg (768×768)** — planta baixa de pedra, escura. A escada fica no topo central; há um orbe central amarelo e uma cruz de pontinhos de luz, pedras, ossos, correntes, uma grade quebrada e blocos de parede em U. Não há inimigos legíveis.
- **room 2.jpeg (768×768)** — planta baixa de uma casa/canil, em cinza frio, com muitos cômodos e portas. Na parte inferior central há uma varanda com corrimãos, um portão/porta e uma placa branca circular com peça amarela que pode ser o cadeado. Há tigelas azuis, amarelas e laranja, camas vermelhas, ossos, mesas, prateleiras, correntes e blocos de parede. Não há inimigos legíveis.
- **room 3.jpeg (768×768)** — clareira circular de grama, cercada por um anel vermelho, com uma árvore central de escada em caracol. O céu é uma névoa verde-azulada e há pinheiros escuros fora do anel. Duas pequenas construções de madeira são visíveis (uma à esquerda e uma a sudeste); o texto pede **quatro** postos. Há uma asa-delta voando no alto à direita, trilha amarela, pedras, pinheiros pequenos, tigelas laranja, ossos e o rótulo “AKAD”.

> No workspace em que este plano foi escrito, a pasta `assets/reference/levels/` ainda não existia; as quatro imagens estavam em `/Users/gab/Documents/deepseek-harness/`. Antes da implementação, copiar para `assets/reference/levels/` (nomes com espaço precisam ser tratados no build/teste).

### 1.2 Pontos do código atual que condicionam o plano

- `src/world.js` cria o vale aberto inteiro (terreno, céu, água, vegetação, luzes). O terreno é global: `terrainHeight`, `playerGroundHeight`, `surfaceHeight` e `waterDepth` de `src/config.js` são usados diretamente por `player.js`, `enemy.js`, `arrows.js`, `camera.js` e `collision.js`. **Não dá para apenas criar outra cena em cima disso**: essas consultas precisam passar pelo nível ativo.
- `src/vertical.js` oferece `createVerticalWorld(scene, world)` com árvores gigantes, decks, escadas em hélice, casas, pontes, ladders, planador e superfícies. As peças úteis estão em funções internas não exportadas (`addLadder`, `makeGlider`, `addRailingArc`, construção da hélice, etc.). O layout e as escalas atuais são do vale aberto, não do pote.
- `src/collision.js` já centraliza `supportHeightAt`, `deckRimAt`, `activeHelixAt`, `colliderActiveAtY`, `firstSolidHitInfo`, `firstSolidHit` e `solidBlocksSegment`. Ele usa `shared.world.colliders` e `shared.verticalWorld.surfaces`. Hoje os colisores são cilindros verticais (`x, z, r, y0, y1`) e superfícies; **não há caixas (AABB)** — necessárias para paredes retangulares da grade ASCII.
- `src/enemy.js`: `Archer` já aceita `spawn = { x, y, z, anchored, yaw, level, type }`; usa `enemyVisionStatus` (visão com cone, alcance, relevo e colisores), `resolveEnemy` e `waterDepth`.
- `src/arrows.js`: `updateArrows` usa `firstSolidHitInfo` para sólidos e `surfaceHeight`/`waterDepth` para o chão; `updateArrowPickups` já corrige o contador. Pode ganhar um gancho para o cadeado.
- `src/player.js`: `reset()` usa `PLAYER_START` e `playerGroundHeight`; o movimento usa `waterDepth`, `supportHeightAt` via hooks, `shared.world.colliders` e limites baseados em `PLAY_RADIUS`.
- `src/input.js`: `E` chama `tryGrabGlider` e depois `tryUseLadder`, ambos lendo `shared.verticalWorld`. Na campanha, o runtime deve fornecer (ou desligar explicitamente) `glider` e `ladders`.
- `src/camera.js`: `updateSunlight` espera `shared.world.sun`; `updateCamera` usa `surfaceHeight` para não afundar no chão.
- `src/game.js`: `resetGame` reinicia o vale inteiro, inclusive `verticalWorld.arrowCaches`; o loop chama `world.updateAmbient` e `verticalWorld.update`. O menu, pausa, killcam e vitória/derrota já estão separados do estado (`state.mode`).
- `src/map.js` e parte do HUD são específicos do vale: `LANDMARKS`, `WATER`, `PATHS`, `verticalWorld.trees`. Na campanha será necessário um mapa/minimapa próprio (ou um adaptador de mapa de fase).
- `src/hud.js` já usa `enemies.length` para o total de arqueiros e tem um HUD bem genérico; falta indicar a fase/objetivo atual.

## 2. Escala e arquitetura da campanha

### 2.1 Dimensões propostas

Referência: o jogador atual tem cerca de 1,8 m (olho a 1,6 m). As imagens não têm escala métrica; as medidas abaixo são alvos de design, não medidas extraídas da arte.

| Elemento | Medida |
|---|---|
| Pegada externa do pote | 36,0 × 36,0 m (corte quadrado do GERAL) |
| Rede ASCII 1 e 2 | 24 × 24 células, **1,5 m por célula**; linha 0 no topo/norte, coluna 0 a oeste |
| Porão | piso em y=0; teto bruto em y=4,4; altura livre ~4,0 m |
| Casa | piso em y=4,4; teto bruto em y=9,8; altura livre ~5,0 m |
| Floresta | piso em y=10,2; borda superior do pote em y=31,2 |
| Clareira da floresta | raio jogável 16,0 m; anel vermelho de 1,2 m de espessura; cerca de 32 m de diâmetro |
| Árvore central | tronco de raio 1,4 m; hélice em torno de 17,0 m de altura; plataforma/asa-delta em ~27,5 m |
| Postos de comando | árvores pequenas com plataforma a ~4,2 m, a 9–13 m do centro |
| Pote total | 36 × 36 × ~31,2 m |

O mundo aberto atual fica no nível `vale`; a campanha não usa `PLAY_RADIUS` nem `PLAYER_START` de `config.js` como regra global.

### 2.2 Contrato de nível e colisão (primeiro passo)

Criar `src/levels/level-runtime.js` com um objeto de nível que forneça, no mínimo:

- `id`, `index`, `name`, `floorY`, `ceilingY`, `spawn {x,y,z,yaw}`, `exit {x,y,z,kind}`
- `root` (o `THREE.Group` do nível) e `atmosphere` (fog, luz ambiente, exposição, céu)
- `colliders` (cilindros **e caixas AABB** com `y0/y1`)
- `surfaces` (reaproveitando o formato que `vertical.js` já entende: `circle`, `rect`, `bridge`, `helix`)
- `groundAt(x, z)` (piso/base do nível), `surfaceAt(x, z)`, `waterAt(x, z)`, `bounds`
- `targets` (cadeado, alavancas dos postos, saída) e `onArrowHit(point, arrow)` / `interact(player)`
- `update(dt, time)`, `reset()`, `dispose()`

O `shared.level` passa a ser a fonte de verdade para colisão, e `shared.world`/`shared.verticalWorld` continuam existindo como **adaptadores temporários** para os consumidores que já leem `world.sun`, `verticalWorld.surfaces`, `glider`, `ladders`, etc. O nível do vale atual é registrado como mais um runtime (com as funções atuais de terreno/água como fallback), preservando o jogo existente.

Em `collision.js`:

- estender o teste de sólidos para caixas AABB além dos cilindros;
- trocar as consultas diretas a `playerGroundHeight`/`terrainHeight`/`surfaceHeight`/`waterDepth` por `shared.level` nos call sites de `player.js`, `enemy.js`, `arrows.js`, `camera.js` e `collision.js`;
- manter o `includeSurfaces = false` para a **visão** (só cobertura real: troncos, paredes e rochas). Superfícies caminháveis continuam bloqueando **flechas**;
- manter os limites de mapa via `level.bounds` em vez de `PLAY_RADIUS` fixo.

Ganchos de gameplay:

- `updateArrows` consulta `shared.level.targets` (cadeado/alavancas) antes de decidir que a flecha morreu; o acerto chama `onArrowHit` uma única vez e para a flecha.
- `input.js` ganha uma ação de interação do nível (`interact`) antes do planador/escada; `E` continua sendo a tecla.
- O gerenciador de fases só avança quando o jogador entra na área de `exit`; o estado `state.mode` continua `playing`/`paused`/`killcam`/`won`/`lost`, e a fase atual fica em `state.campaign.phase`.

### 2.3 Fluxo de jogo

Adicionar `state.campaign = { phase: 0, active: false, transitioning: false, unlocked: {}, flags: {} }` (ou equivalente em `state.js`) e um `LevelManager` em `src/levels/level-manager.js`:

1. `startGame()` (Novo jogo/Jogar) chama `startCampaign()`: limpa flechas/partículas/pickups/inimigos, esconde o grupo do vale, ativa o nível 0, define `player` no `spawn` e o `fog`/luz do nível.
2. Ao alcançar o `E`: bloqueia controle, fade curto, carrega o próximo nível, posiciona o jogador no `S`, restaura controle.
3. `returnToTitle()` volta ao menu; o vale aberto não é oferecido como opção. O grupo/atmosfera do vale podem ser restaurados para regressão interna.
4. Cada nível trata seu `reset()` (flechas, inimigos, pickups, cadeado, postos) sem depender do `resetGame()` atual.
5. A campanha termina na fase 3: depois de abrir o portão central, subir a árvore e **usar a asa-delta** no topo (`E`/`Y`), o jogo dispara a vitória final.

## 3. Fase 1 — Porão

### 3.1 Dimensões e escala

- Pegada 36 × 36 m; 24 × 24 células de 1,5 m; piso em y=0; teto em y=4,4 m.
- Escada de saída no topo central; entrada no degrau inferior central.
- A cruz de luz amarela é uma **luz guia**: a linha inferior leva do `S` ao centro e a linha superior do centro ao `E`; os braços laterais são atalhos/iscas.

### 3.2 Grade ASCII

Linhas e colunas são numeradas só para referência e não fazem parte da grade. Cada linha tem 24 caracteres.

```text
    000000000011111111112222
    012345678901234567890123
00  ########################
01  ########################
02  ###########EE###########
03  ##########   ######## ##
04  ## A ### ##  ###### # ##
05  ##               A  # ##
06  ## #     #    ##    # ##
07  ## #                # ##
08  ##A#                  ##
09  #### A ###     ###### ##
10  ###                 # ##
11  ####                # ##
12  ##              A     ##
13  ##########   ##   ### ##
14  ## #####          ### ##
15  ## #                # ##
16  ## # A ###    ##    # ##
17  ## #   #A           # ##
18  ## ##  ###   ###    # ##
19  ## ##  ###    # A  ## ##
20  ##                    ##
21  ###########S ###########
22  ########################
23  ########################
```

Legenda: `#` parede, **espaço** piso, `S` início, `E` saída, `A` arqueiro. Não há `G`/`K` nesta fase. Os oito `A` — (8,2), (17,8), (4,3), (5,17), (9,5), (12,16), (16,5) e (19,16) — seguem a decisão de cerca de 8 inimigos por andar; como a imagem não mostra inimigos, as posições são proposta de balanceamento.

**Caminho confirmado:** `S=(21,11)` e `E=(2,11)`. Uma BFS 4-vizinha acha 261 células de piso (contando `A`), todas alcançáveis a partir de `S`, e o caminho mínimo tem 19 passos subindo pela coluna 11. Portanto **existe caminho de S até E**.

### 3.3 Objetos, luz, névoa e clima

- Chão de laje de pedra escura, paredes de alvenaria irregular, blocos em U, escombros, pedras soltas, ossos, correntes penduradas, uma grade quebrada e restos de uma porta. Reaproveitar texturas procedurais e `InstancedMesh` de `world.js`/`vertical.js` para tijolos e pedras.
- **Luz guia**: pequenos glows amarelos (sprites emissivos) em intervalos de 1,5 m formando a cruz, com pulso sequencial do `S` para o centro e do centro para o `E`; o orbe central usa um point light quente. A luz laranja do canto superior esquerdo (tocha/brasa) reproduz o foco da imagem.
- Teto baixo, material pouco reflexivo, vinheta forte e HUD com pouca luz. Um pequeno facho frio pode descer da escada do `E` para tornar a saída legível.
- **Névoa:** `THREE.Fog(0x05070d, 4, 22)` aproximadamente; poeira parada em suspensão (poucas dezenas de pontos) e brasas perto da luz laranja. Clima abafado, sem vento/chuva.
- **Inimigos:** 8 arqueiros (confirmado: aproximadamente 8 por andar). Sua visão continua usando só colisores de cobertura e o relevo; não usar superfícies caminháveis para bloquear visão.
- Áudio: drone de tensão/ambiente existente; passos de pedra e impactos de madeira já disponíveis.

## 4. Fase 2 — Casa

### 4.1 Dimensões e escala

- A mesma caixa de 36 × 36 m; 24 × 24 células de 1,5 m; piso em y=4,4; teto em y=9,8 m.
- Entrada ao sul, no centro; saída como alçapão/escada no topo central. A planta segue a orientação da imagem (norte em cima, sul embaixo).
- A porta principal é o gargalo `K`; depois de destravada, vira piso. As grades `G` são nichos de canil que bloqueiam a passagem mas deixam flechas passarem pelos vãos.

### 4.2 Grade ASCII

```text
    000000000011111111112222
    012345678901234567890123
00  ########################
01  ########################
02  ############E###########
03  ##G                   ##
04  ###                   ##
05  #### A            A ####
06  #####   #  #        ####
07  ###G#                 ##
08  ###                   ##
09  ###        ##   ########
10  ###  A            A  ###
11  ###                  G##
12  ##G     A            ###
13  ###                  ###
14  ######      ##  ########
15  ########        #G######
16  #####G##    A   #   A###
17  ####   #        #    ###
18  ####A  ##       #  #####
19  #######          #######
20  #######          #######
21  ###########K############
22  ###########S############
23  ########################
```

Legenda: `#` parede, **espaço** piso, `S` início, `E` saída, `G` grade de canil, `K` cadeado/porta, `A` arqueiro. Os oito `A` propostos estão em (5,5), (5,18), (10,5), (10,18), (16,12), (16,20), (18,4) e (12,8); a imagem não mostra inimigos, então a distribuição é uma proposta de balanceamento.

**Caminho confirmado:** `S=(22,11)`, `K=(21,11)` e `E=(2,12)`.

- Com `K` trancado, `S` é um nicho de uma célula e está imediatamente ao sul de `K`; o cadeado é alcançável pelo tiro, mas sua célula não é piso transitável.
- Tratando `K` como piso depois de destravado, a BFS alcança 248 células a partir de `S`, incluindo `E`, e o caminho mínimo tem 23 passos. Existe, portanto, **caminho S→E após abrir o cadeado** e `S→K` como alvo alcançável de imediato.
- Os `G` foram colocados em becos sem saída; bloqueiam passagem de pés e não são necessários para a rota mínima.

### 4.3 Objetos, luz, névoa e clima

- Estrutura: paredes cinza-azuladas, piso de cimento/terra fria, portas, vigas, mesas, prateleiras, cadeiras, caixotes; camas de cachorro vermelhas/amarelas, tigelas azuis, amarelas e laranja, ossos, correntes, arranhões e patinhas.
- **Grades de canil** (`G`): barras verticais de ferro em InstancedMesh; colisão retangular/linha para o jogador e inimigos; para flechas, registrar as barras como cilindros finos (ou permitir explicitamente o passe pelos vãos, documentando a escolha).
- **Cadeado** (`K`): placa/aro branco com corpo amarelo (como a placa da porta inferior da imagem), alvo esférico/ caixa com `id='porta-casa'`. Uma flecha do jogador aquecida o suficiente acerta o alvo e chama `onArrowHit` uma vez; o cadeado cai, a porta gira para abrir e o colisor é removido. Flechas inimigas não abrem o cadeado.
- Luz: ambiente frio de casa (azul-acinzentado), duas luzes quentes nos lampiões da varanda inferior (como na imagem), luz suave em criados e corredores; a claridade diminui em salas fechadas. Fog interno claro `Fog(0x101822, 12, 36)`; poeira leve e nenhuma fumaça externa.
- **Inimigos:** 8 arqueiros, mais que os 2 do porão. Deixar visão/`F3` funcionando e incluir arqueiros que possam ver o jogador pelos vãos das grades, respeitando a oclusão.
- Som: drone/ambiente diminuto, madeira, correntes, impacto metálico no cadeado; opcionalmente reutilizar `hit_wood` para portas e criar um som curto de destravamento.

## 5. Fase 3 — Floresta circular

### 5.1 Dimensões e escala

- Clareira circular no topo do pote: piso em y=10,2, **raio jogável de 16,0 m** (32 m de diâmetro), anel vermelho de 1,2 m de espessura, borda superior em y≈31,2.
- A árvore central fica na origem `(0,0)` da clareira; a hélice sobe aproximadamente 17 m até a plataforma da asa-delta.
- Os quatro postos de comando ficam em árvores pequenas com plataforma a ~4,2 m, aproximadamente entre 9 e 13 m do centro. Da imagem, duas construções são legíveis (a oeste e a sudeste); as outras duas são assumidas.
- A imagem é uma vista com perspectiva. Para a máscara, considerar a elipse do anel vermelho: centro aproximado `(386,444)` em pixels de 768×768, raios `282` (x) e `202` (y). Mapear para a clareira com:
  `X = (pixelX − 386) / 282 × 16` e `Z = (pixelY − 444) / 202 × 16`.

### 5.2 Legenda de cores da máscara

A máscara é uma grade lógica, não uma imagem de arte. Cada pixel/amostra da `room 3` é classificado pela cor de referência mais próxima. As cores abaixo são aproximações obtidas de agrupamento de cores/amostras reais da imagem; tons de sombra da mesma família pertencem à mesma classe.

| Classe | Cores de referência (hex) | Significado / jogo |
|---|---|---|
| `MATA` | `#182227`, `#192f2e`, `#203d36` | mata externa/escura; **fora** da clareira, não é piso |
| `FOLHAGEM` | `#2c4c41`, `#39614c`, `#4d765d` | pinheiros pequenos/vegetação; **obstáculo** no chão |
| `GRAMA` | `#659f48` | gramado; **piso** |
| `TRILHA` | `#e9cd63` | trilha amarela; **piso** (pode ser só decalque visual) |
| `VERMELHO` | `#e36859`, `#873a36` | parede/anel vermelho; **limite intransponível** |
| `PEDRA` | `#997e63`, `#738e7d` | rochas; **obstáculo** |
| `TRONCO` | `#392326`, `#5a3f30` | troncos/postes; **obstáculo** |
| `NEVOA` | `#85ac9a`, `#a1c7b5` | névoa/céu; **não é piso**, apenas fundo |
| `OSSO` | `#d8cfb2` | ossos/restos; detalhe no chão, sem colisão |
| `LARANJA` | `#e79d5f` | tigelas/ração; prop pequeno sem colisão (ou colisão pequena, a decidir) |

Classificação, em passos:

1. Carregar `room 3` em um canvas offscreen e reduzir para uma grade de **160 × 160** (célula de 0,2 m na clareira). Para cada célula, usar a mediana de uma janela 3×3 da imagem original, ou descartar se estiver fora do elipse do anel.
2. Converter a cor da amostra e as cores de referência de sRGB para CIELAB (D65). A classe é a que minimiza a distância euclidiana ΔE76; para as classes com duas ou três cores de referência, usar a menor distância entre todas.
3. Fora do elipse (ou pixel sem cor válida) → `MATA`/`NEVOA` (fora). Aplicar um filtro de maioria 3×3; remover componentes de uma ou duas células (ruído). Garantir que a faixa radial externa seja `VERMELHO`.
4. Piso = `GRAMA ∪ TRILHA` (+ `OSSO` como decalque). Obstáculos = `PEDRA ∪ TRONCO ∪ FOLHAGEM`. `MATA` e `NEVOA` são fundo/fora. `LARANJA` fica como prop; `VERMELHO` fecha o anel.
5. Reamostrar a máscara de piso para uma grade de navegação de **0,75 m** (48×48). Marcar célula como bloqueada se a maioria dos pixels da fonte for obstáculo, e usar os componentes conexos para limitar a colisão a áreas válidas. Nunca criar um colisor por pixel: agrupar células vizinhas em caixas/círculos simplificados e validar a contagem.
6. Gerar a máscara offline em `tools/build-phase3-mask.mjs` e versionar o resultado como um `Uint8Array`/JSON leve em `src/levels/phase3-mask.js`. O runtime não deve depender de carregar o JPEG por `file://`.

Critérios para a máscara: a componente conexa de piso deve incluir a entrada sul, o centro (base da árvore) e os quatro postos; não pode haver buracos grandes dentro da clareira; a borda vermelha deve ser fechada; a saída manual de depuração deve mostrar as classes com as cores de referência em um PNG.

### 5.3 Layout, postos, árvore central e asa-delta

- **Chão**: grama/terra com a trilha amarela e manchas de barro geradas a partir da máscara. Rochas, troncos e pinheiros pequenos são os obstáculos reais da máscara; não usar a cor de folhagem da copa para bloquear o chão.
- **Quatro postos de comando** em árvores pequenas: plataforma a ~4,2 m, alavanca/sino/brasa no posto. A interação é **E** no teclado ou **Y** no controle; cada posto ativo acende uma luz e marca `flags.post[i]=true`. O portão da árvore central só abre com os quatro ativos.
- **Árvore central**: tronco com raiz, hélice de 5 voltas × 10 degraus de 0,35 m (≈17 m) e largura de 1,2 m; corrimão e decks usando as ideias já existentes em `vertical.js` (extrair `addRailingArc`, `addLadder`, `makeGlider` para um `tree-kit.js` reutilizável). O portão fica na base, fechando a subida até os quatro postos serem ativados.
- **Inimigos:** 8 no total (4 nos postos, 2 no chão, 1 na escada e 1 no topo). O jogador precisa usar cobertura e flechas, podendo subir a hélice para o topo.
- **Asa-delta** no topo: reaproveitar `makeGlider`/o comportamento existente de `Player` e `input`; usar a asa-delta finaliza a campanha (confirmado). A arte de `room 3` mostra a asa-delta voando à direita, mas o texto pede “no topo”; o plano a coloca na plataforma do topo da árvore central.
- **Névoa/fumaça/clima**: manhã esverdeada e enevoada. `Fog(0x91b2a3, 14, 42)` aproximadamente, sprites/planos transparentes de fumaça baixa girando devagar entre os troncos, partículas de esporos e uma luz direcional clara/difusa. Não usar chuva; usar vento suave nos sprites. O anel vermelho deve continuar legível mesmo com a névoa.
- Iluminação: luz ambiente fria/verde, luz quente nos postos, duas lanternas na árvore central; as lanternas dos postos ficam mais fortes quando ativados. A asa-delta deve receber um realce de borda para ser vista de longe.
- **Áudio**: ambiente de floresta/vento existente, drone de mistério, sons de postos ativados e de portão; a mesma lógica de `audio.setCombat`.

## 6. Arquivos a criar ou alterar

### Novos

| Arquivo | Papel |
|---|---|
| `src/levels/level-runtime.js` | contrato do nível ativo, adaptação de chão/água/surfaces/colisores e alvos |
| `src/levels/level-manager.js` | carregar, descarregar, trocar de fase, fade, reset e modo campanha |
| `src/levels/grid.js` | parser da grade ASCII (paredes → caixas, `S/E/G/K/A`, BFS de validação) |
| `src/levels/porao.js` | construtor da fase 1 e seus props/luz |
| `src/levels/casa.js` | construtor da fase 2, cadeado e grades |
| `src/levels/floresta.js` | construtor da fase 3, postos, árvore central e portão |
| `src/levels/props.js` | tijolos, lajes, barras, tigelas, camas, ossos, correntes, fumaça (instanciados) |
| `src/levels/phase3-mask.js` | legenda/paleta e grade classificada pré-computada |
| `src/levels/campaign-map.js` | desenho do mapa/minimapa da fase no HUD |
| `src/tree-kit.js` | helpers de `vertical.js` extraídos/reutilizáveis (hélice, corrimão, ladder, planador) |
| `tools/build-phase3-mask.mjs` | lê `room 3`, classifica cada pixel pela cor mais próxima e gera a máscara |
| `tests/campaign-maps.test.mjs` | valida BFS, dimensões e regras de `G/K` das grades |
| `tests/campaign-smoke.mjs` | percorre o menu → fases → vitória, testa cadeado e postos |
| `assets/reference/levels/` | copiar `GERAL.jpeg`, `room 1.jpeg`, `room 2.jpeg`, `room 3.jpeg` (ainda ausentes no workspace) |

### Alterados

| Arquivo | Alteração |
|---|---|
| `src/collision.js` | caixas AABB, consulta a `shared.level`, manter visão só com colisores e flechas com superfícies |
| `src/state.js` | `campaign` (fase, flags, transição), `shared.level` e hooks de interação/alvo |
| `src/game.js` | “Novo jogo/Jogar” inicia a campanha (substitui o vale no menu), loop do nível ativo, troca de fase, reset, vitória final, visibilidade do vale |
| `src/player.js` | chão/água/limites via runtime; spawn do nível; manter `resolvePlayer` compatível |
| `src/enemy.js` | `terrainHeight`/`waterDepth` via runtime; `home.y` e colisores do nível; manter F3 |
| `src/arrows.js` | chão/água via runtime; chamar `shared.level.targets`; flechas do inimigo continuam com a mesma colisão |
| `src/camera.js` | `surfaceHeight` e luz do sol via runtime; não depender do `world` do vale na campanha |
| `src/input.js` | `E` (teclado) / `Y` (controle) para interagir com postos/cadeado; planador e ladders do runtime; F3 continua |
| `src/hud.js` | indicar fase/objetivo e contagem de arqueiros do nível; `hudState` continua genérico |
| `src/map.js` | quando `shared.level` for campanha, usar `campaign-map.js`; não ler `LANDMARKS/WATER/trees` do vale |
| `src/render-ps1.js` | aplicar/restaurar névoa, exposição e céu do nível (ou expor helper para o manager) |
| `src/vertical.js` | extrair helpers para `tree-kit.js` sem mudar o comportamento do vale atual |
| `README.md` | documentar o novo modo, controles de interação, fases e testes |

## 7. Etapas pequenas e critérios de aceitação

Ordem obrigatória: **base de colisão e gerenciador primeiro**, depois uma fase por etapa.

### Etapa 1 — Base de colisão + runtime

- Adicionar caixas AABB em `collision.js`; criar `level-runtime.js`; trocar as consultas globais de altura/água por `shared.level` (com o vale atual registrado como nível de fallback).
- Aceite: `npm run build` e `npm test` continuam passando; um teste sintético com piso em y=20, parede em caixa e chão qualquer mostra que o jogador fica de pé, não cai, não atravessa a parede, a flecha para na parede e a linha de visão é bloqueada só por cobertura real; o vale aberto não muda.

### Etapa 2 — Gerenciador de fases + fluxo/menu

- Criar `state.campaign` e `level-manager.js`; “Novo jogo/Jogar” inicia a campanha (sem botão/modo separado do vale); carregar fase 0; fade e reset; esconder o grupo do vale; expor `window.__campaign` para testes.
- Aceite: menu → Porão → Casa → Floresta → asa-delta; `returnToTitle` restaura só o menu; pausa, killcam, morte, reset e troca de fase não deixam flechas, partículas ou inimigos vazando; F3 continua funcionando.

### Etapa 3 — Parser ASCII + validações

- Implementar `grid.js`; colocar as duas grades em dados; montar colisores, spawns, saídas, grades e cadeado; testes BFS.
- Aceite: as duas grades têm 24 colunas; BFS do Porão acha E; na Casa `S→K` é adjacente e `S→E` só existe com K destravado; `G` não é atravessável a pé; os testes de mapa passam no `npm test`.

### Etapa 4 — Fase 1 (Porão)

- Construir `porao.js` com as paredes da grade, chão, escada, luz guia, tocha superior esquerda, névoa escura, partículas e 8 arqueiros.
- Aceite: o jogador sai de `S`, consegue seguir a luz até `E` em menos de, por exemplo, 90 s (teste automatizado pode teletransportar); paredes colidem; escada aciona a próxima fase; HUD/fog escuros mas legíveis; sem erros de console.

### Etapa 5 — Fase 2 (Casa)

- Construir a planta, os cômodos, tigelas/camas/ossos, grades `G`, porta `K`, 8 arqueiros e dois lampiões quentes da varanda.
- Aceite: `K` bloqueia a entrada; uma flecha do jogador no alvo abre a porta exatamente uma vez; flecha inimiga não abre; depois de aberta, a BFS do mapa leva a `E`; as grades bloqueiam o jogador e os inimigos; o passe de flechas está documentado/testado; sem erros de console.

### Etapa 6 — Fase 3: máscara + chão

- Criar o script de máscara, a paleta e a grade `phase3-mask.js`; construir o chão da clareira, pinheiros/pedras/blocos a partir dos obstáculos e o anel vermelho.
- Aceite: a classificação produzir a legenda esperada; a componente conexa de piso inclui entrada sul, centro e os quatro postos; não há buracos grandes; colisores simplificados não passam de um limite acordado (por exemplo, 180 AABBs); a cena não usa terreno do vale.

### Etapa 7 — Fase 3: postos, árvore central, portão e asa-delta

- Extrair helpers de `vertical.js` para `tree-kit.js`; construir os 4 postos, a hélice, o portão, os 8 arqueiros e o planador no topo.
- Aceite: o portão não abre com 0–3 postos e abre com os 4; a hélice é escalável e não deixa cair; cada posto é interagível de forma idempotente; a asa-delta só fica disponível no topo e encerra a campanha; F3/visão continua coerente.

### Etapa 8 — Atmosfera, HUD/mapa, áudio e transições

- Ajustar luz, névoa, exposição e céu de cada fase; fumaça baixa e spore particles; HUD com “Fase 1/3 — Porão” etc.; mapa da campanha (`Tab`); troca de faixa/ambiente; sons.
- Aceite: as três fases são visualmente distintas; nada do menu/HUD do vale aparece indevidamente; troca de fase não cai no chão nem desativa o pointer lock; `npm run build` e `npm test` passam; desempenho de 1280×800 no Chrome headless fica aceitável (meta: ≥45 fps de média em jogo parado; ajustar partículas se cair).

### Etapa 9 — Regressão, balanceamento e documentação

- Escrever `campaign-smoke` (menu → fases → cadeado → 4 postos → planador), completar `campaign-maps`, revisar contagem de flechas/inimigos e atualizar README.
- Aceite: o teste de campanha completo passa; o smoke do vale aberto continua passando; nenhum console.error; não há referências a `PLAYER_START`/`PLAY_RADIUS`/terreno antigo nos controladores da campanha; documentação atualizada.

## 8. Riscos e conflitos entre imagens e texto

1. **Inimigos ausentes nas imagens**: `room 1` e `room 2` não mostram arqueiros. A contagem confirmada é de cerca de 8 por andar; as posições `A` são propostas de balanceamento, não cópias da arte.
2. **Postos e árvore em `room 3`**: a imagem mostra só duas construções pequenas claras, não quatro; o texto exige quatro. O plano distribui quatro em árvores pequenas e mantém as duas posições legíveis como base.
3. **Saída e cadeado na Casa**: a top-down não marca `E`, `K` ou `G`. Assumi a porta inferior com placa branca/amarela como `K` e o topo central como `E`; as grades foram postas nos becos sem saída. Isso precisa de confirmação visual/design.
4. **Cães presos**: as imagens mostram tigelas, camas, ossos, patinhas e grades, mas não mostram cães. Não há modelo/rig de cão no projeto. O plano trata isso como tema/atmosfera; se cães devem aparecer (presos, vivos ou como objetivos), será necessário arte e animação novos.
5. **Escala e perspectiva**: as imagens não têm escala; `room 3` é uma vista em perspectiva e a árvore parece deslocada para o norte, embora o texto a chame de central. A máscara é deformada da elipse para um círculo e o plano fixa a árvore no centro. As medidas propostas podem mudar depois de um teste de câmera.
6. **Alturas e passagem entre fases**: `room 1` termina numa escada superior; `room 2` começa numa porta inferior, então não há alinhamento físico natural entre `E` de uma e `S` da outra. O plano usa fade e reposicionamento no `S` seguinte; se a subida física contínua for obrigatória, serão necessárias escadas/patamares extras.
7. **Reaproveitamento de `vertical.js`**: as funções úteis estão presas ao `createVerticalWorld` e aos tamanhos/coordenadas do vale (árvore de 49 m, specs fixas). Não chamar `createVerticalWorld` inteiro na campanha; extrair helpers altera um arquivo já grande e exige testes de regressão do vale.
8. **Acoplamento de terreno**: `terrainHeight`, `playerGroundHeight`, `surfaceHeight`, `waterDepth` e `PLAY_RADIUS` são importados diretamente em vários módulos. A troca de runtime é o maior risco de regressão e precisa ser feita antes de qualquer arte de fase.
9. **Colisão por grade**: converter 24×24 paredes em caixas AABB exige mexer também em `resolvePlayer`/`resolveEnemy`, não só em `firstSolidHitInfo`. Cuidado com cantos, escadas e com a diferença entre visão (sem superfícies) e flechas (com superfícies).
10. **Máscara de cores**: a imagem tem gradientes, sombras, névoa e perspectiva. A paleta é aproximada; é necessário revisar visualmente a máscara e ter uma versão de depuração. Não aceitar a classificação de cor cegamente.
11. **Desempenho**: many pinheiros/pedras, fumaça, vários arqueiros e colliders de grade podem pesar com pós-processamento PS1. Usar `InstancedMesh`, agrupar colisores e limitar partículas; medir no browser.
12. **Escopo/modo**: a campanha **substitui** o Vale aberto; o menu deve iniciar a campanha. O risco agora é manter o código/mapa antigos apenas como regressão interna, sem deixar controles ou referências do vale vazarem para o fluxo principal.
13. **Arquivos de referência ausentes no caminho citado**: `assets/reference/levels/` não existia; as imagens estavam fora do repositório. É preciso copiá-las e decidir se entram no build ou só servem de referência.

## 9. Decisões confirmadas e pendência

- **Modo de jogo:** confirmado que a campanha substitui o Vale aberto.
- **Inimigos:** confirmado cerca de 8 por andar; o plano usa 8 no Porão, 8 na Casa e 8 na Floresta, com os arqueiros-lontra atuais.
- **Postos e final:** confirmado que os postos são ativados com `E`/`Y` e que a campanha termina ao usar a asa-delta no topo.

**Pergunta restante (1):** “Cães presos” deve aparecer visualmente com um modelo/rig novo, ou basta o cenário com tigelas, camas, grades, patinhas e ossos?
