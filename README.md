# Vale das Flechas

Um jogo 3D de teste, em terceira pessoa e mundo aberto simples, com visual low-poly estilo PS1 e interface em pixel art (fontes VT323, Silkscreen e Press Start 2P, licença OFL), feito para rodar direto no navegador.

## Como abrir

- **Sem instalar nada:** dê dois cliques em [`index.html`](./index.html) — ele abre no Chrome/Edge/Firefox.
- Opcionalmente, sirva por HTTP:
  ```bash
  python3 -m http.server 8890
  # e abra http://localhost:8890
  ```

## Controles

| Ação | Tecla / botão |
| --- | --- |
| Mover | `W` `A` `S` `D` |
| Olhar / mirar | Mouse (pointer lock) |
| Carregar o arco | Segurar botão direito (até 0,7 s para carga máxima) |
| Atirar flecha | Soltar o botão direito (quanto mais carga, mais longe) |
| Empurrar | Clique esquerdo |
| Dash / rolamento (0,95 s de recarga) | `Shift` |
| Pular | `Espaço` |
| Planador (topo central) / escadinhas das guaritas | `E` |
| Planar: direção / velocidade | Mouse ou `A` `D` / `W` `S` |
| Pausar | `Esc` |
| Reiniciar | `R` |
| Ativar/desativar som | `M` |
| Mapa do vale | `Tab` |
| Ficar furtivo (agachar) | Segurar `C` ou `Ctrl` |

### Controle (Gamepad, mapeamento padrão)

| Ação | Botão |
| --- | --- |
| Mover | Analógico esquerdo |
| Olhar / mirar | Analógico direito |
| Carregar o arco | Segurar **R2** |
| Atirar flecha | Soltar **R2** |
| Pular | **A** |
| Empurrar | **L2** |
| Dash / rolamento | **R1** |
| Pausar / continuar | **Start** |
| Mapa | **Select** |
| Furtivo (agachar) | Segurar **L3** |

Nas telas de menu (Começar, Continuar, Jogar de novo), **A** ou **Start** também confirmam.

Cuidado com a respiração: segurar o botão direito por **2,5 s** faz o personagem desmaiar e ficar caído por 2 s.

O zoom de mira acompanha a carga do botão direito: na carga máxima ele ficou **cerca de 35% mais forte** que antes (FOV de 58° para ~30°).

## Telas e logo

As telas de menu, pausa, vitória e derrota usam uma **resolução lógica fixa de 427×240**, ampliada por escala inteira (zoom), com paleta curta e painéis em bisel de 1px.

- Navegação por teclado: **W/S** ou setas para escolher, **Enter/Espaço** para confirmar, **Esc** para voltar/continuar.
- No controle: direcional para escolher e **A/Start** para confirmar.
- O logo vem de [`assets/ui/logo.png`](./assets/ui/logo.png), com `<img>` e `image-rendering: pixelated`. O tamanho lógico está em `LOGO` (`src/config.js`): `{ src, largura, altura }`. Para trocar a arte, substitua só o arquivo (ajuste largura/altura se as proporções mudarem).
- A função `logoMarkup()` em `src/game.js` gera o logo e é usada em todas as telas. Se o arquivo não existir, o título aparece em texto como reserva.

O `#ps1-fx` (topo de tudo, `pointer-events: none`) aplica grão animado em `steps(15)` (~15 fps) e dither Bayer 4×4 por cima da HUD e das telas. O mundo é renderizado numa escala inteira (`max(2, round(altura/360))`) e os tiles do grão usam a mesma escala.

A HUD de jogo (calendário/relógio, retrato, corações, contador de arqueiros, mira, barra de carga e hitmarker) é desenhada em um **canvas 2D do tamanho do `psTarget`** e composta dentro do shader (`uniform tHud`, `CanvasTexture` com `NearestFilter`), depois do tonemapping/colorspace e antes do dither — então ela também recebe dither, paleta reduzida, grão e vinheta. Os menus continuam em HTML.

## Furtividade, cabeça e killcam

- Cada arqueiro enxerga num **cone frontal de 120° e até 15 m**, bloqueado pelos sólidos do cenário (troncos, rochas, paredes, decks, pisos, pontes e degraus) e pelo relevo. Ficar **agachado** (`C`) reduz o alcance de detecção para ~55% e deixa o status **Furtivo**; os cones de visão ficam visíveis no chão enquanto você está furtivo e sempre no mapa (`Tab`).
- **Flechas não atravessam sólidos**: tanto as do jogador quanto as dos inimigos param em troncos, paredes, rochas, decks, pisos, pontes e degraus. A visão dos inimigos usa só colisores de cobertura (troncos, paredes e rochas); superfícies caminháveis não bloqueiam a visão.
- **F3** liga/desliga o diagnóstico de visão: cada arqueiro aparece com o motivo (visível, fora do alcance/cone, relevo, ou o colisor que bloqueou com índice, x, z, r, y0 e y1).
- O mapa mostra trilhas, água, os seis locais numerados, sua posição/orientação, os arqueiros e seus cones. `Tab` abre e fecha; o jogo fica congelado enquanto o mapa está aberto.
- O **minimapa de papel** no canto inferior direito mostra a mesma região, sua seta, os arqueiros, os seis locais e os **cones de visão com o alcance real** (que encolhem quando você agacha). A borda fica vermelha quando você é visto.
- Tiro na **cabeça do inimigo** dobra o dano (100 em vez de 50 — mata de um tiro). Flecha inimiga na **cabeça do jogador** tira **2 corações**.
- A **killcam** só começa depois que a colisão da flecha com a cabeça é confirmada; então o jogo reproduz o último trecho do voo em câmera lenta, seguindo a flecha até o impacto (letterbox, HUD oculta). Não há mais previsão que disparava a câmera em tiros errados.
- A HUD in-game está **1,5× maior** e os textos de tutorial/contagem durante o jogo foram removidos para não poluir a tela; os avisos ficam no mapa e no menu "Como jogar".

## Inimigos, noite e som

- Os arqueiros inimigos agora são as **lontras arqueiras** de `otter_rigged.glb` (malha decimada em ~8 mil triângulos, textura 512 px, 23 ossos).
- As animações do jogador e das lontras foram refeitas a partir dos FBX de **Longbow Aiming Pack / Pro Longbow Pack** (retarget espelhado para o esqueleto do jogo): `standing draw arrow` → `standing aim overdraw` → `standing aim recoil`, caminhada/corrida nas quatro direções, pulo/queda/aterrissagem, reação a dano/headshot, soco e morte para os dois lados.
- O **dash** agora é um **rolamento** (`standing dive forward`), e desmaio/morte usam as quedas `standing death forward/backward 01` em vez da rotação rígida antiga.
- O vale ficou mais sombrio: céu crepuscular mais fundo com estrelas, névoa mais fechada, luz mais fria/baixa e uma revoada de corvos circulando. O minimapa de papel e o mapa grande mostram trilhas, água, vegetação e os cones de visão em tempo real.
- O jogador carrega um **brilho quente** que o acompanha (uma luz pontual suave e um halo aditivo), iluminando um pouco os ambientes mais escuros como uma luz de Dark Souls.
- Nova trilha: **piano de terror** no menu, **drone de suspense** explorando e **ambiente de pesadelo** em combate. Sons novos para encaixar a flecha, puxar o arco, disparar, flecha passando no ar, impacto e um estalo especial de **headshot** (arquivos em `assets/audio/`).

Objetivo: derrotar os **21 arqueiros** espalhados pelo vale e pela árvore do Comando. Você tem **5 corações** e vence ao derrubar todos.

## Vale vertical — árvores gigantes, casas e o Comando

- O vale ganhou **cinco árvores gigantes**. A **Árvore do Comando** fica no centro `(0,0)`, tem o tronco mais grosso e a maior copa, e sobe por **cinco voltas de escada em hélice** até o deck de 49 m (copa perto de 66 m). Quatro árvores satélite — leste `(22,-6)`, noroeste `(-34,-24)`, sudeste `(30,31)` e sudoeste `(-27,26)` — têm três voltas cada e também são escaláveis do chão ao topo.
- As escadas são **degraus de madeira instanciados** com corrimão em tubo e um trilho invisível nas bordas que impede cair para fora ao subir (dá para pular para sair); cada volta tem um deck circular com vigas, postes, corrimãos com vãos de passagem e bandeiras. Há **mirantes** com bancos e lanternas, escadinhas de serviço funcionais nas guaritas (`E` para subir/descer, com piso próprio), uma **ponte suspensa** entre o 3º deck do Comando e o topo da árvore leste, e um **posto de comando** no topo com telhado, mesa de guerra, mapa e baús.
- A **física tem pisos reais**: terreno, decks circulares, escadas em hélice (em degraus), pontes, pisos de cabana e mirantes. O jogador pode subir, pular, andar por cima e cair de verdade quando sai da borda.
- **21 arqueiros** guardam o mapa: os 6 do chão, 8 nas árvores satélite, 6 no Comando e 1 numa cabana ocupada. Os guardas de copa ficam ancorados em seus decks, miram para fora e ficam mais agressivos nos andares superiores (desenham e atiram mais rápido).
- Seis **cabanas com interior de verdade**: quatro no chão e duas suspensas nas árvores noroeste e sudeste (ligadas a mirantes por passarelas). Têm cama, mesa, banco, baú, prateleira, tapete, janela acesa, lanterna e colisão nas paredes com vão de porta. Três estão ocupadas por arqueiros.
- Em cada cabana há um **monte de flechas** (4 por monte, 24 no total) para incentivar a exploração. O monte some ao ser pego e volta ao reiniciar a partida.
- No topo do Comando fica o **planador**: `E` para pegar, mouse/A/D para virar, W/S para acelerar ou frear. Ele desce devagar (é possível atravessar o vale), não deixa atirar enquanto está no ar e pousa sozinho ao encostar no chão, em um deck ou numa casa. É uma oportunidade por partida.

- O analógico do controle só passa a valer depois que **um botão do controle é usado** (e o teclado/mouse retomam na hora). Isso evita que um Pro Controller parado, com drift, empurre o personagem sozinho — o que atrapalhava a subida nas escadas e as transições de animação.

## Munição de flechas

- Todo jogo começa com **8 flechas** (mostradas na HUD ao lado de `FLECHAS`, com ícone de seta). Um disparo bem-sucedido desconta exatamente **1**. Com 0, o botão direito não carrega, o contador fica vermelho e aparece um clique seco.
- Todo inimigo derrotado solta **exatamente 1 flecha** no piso onde caiu, inclusive os guardas de copa e o morador da cabana. Ela brilha e tem um aro pulsante; encostar no jogador já coleta e soma +1 na hora.
- Não há regeneração por tempo nem munição infinita. O contador vive em `player.arrows` e é usado pelo disparo, pelos drops, pelas pilhas das casas e pela HUD.
- Como cada acerto no corpo custa 2 flechas e mata devolvendo 1, os montes das cabanas (4 cada) são a reserva que permite terminar o jogo mesmo sem depender só de tiros na cabeça.

## Arquivos

- [`index.html`](./index.html) — o jogo completo (Three.js, fontes, áudio e o modelo do arqueiro embutidos).
- [`PROMPT.md`](./PROMPT.md) — o prompt reutilizável para pedir este jogo.
- `src/` — código-fonte dividido em módulos ES (lista abaixo).
- `assets/` — áudio, imagens de referência/HUD e os modelos: `archer.glb` (malha estática), `archer_rigged.glb` (jogador rigado com 23 ossos) e `otter_rigged.glb` (inimigos lontra, com o mesmo conjunto de clipes).
- `build.mjs` — gera o `index.html` a partir de `src/`.
- `tests/smoke.mjs` — teste de fumaça no Chrome headless.

## Módulos de `src/`

- `config.js` — constantes de ajuste do mundo, jogador, câmera, flechas e visão.
- `state.js` — estado compartilhado entre módulos (`state`, `enemies`, `arrows`, `particles`, `player`, `scene`, `camera`, `world`, etc.), estado de câmera/entrada e os hooks usados para evitar imports circulares.
- `game.js` — ponto de entrada: criação de mundo/áudio, estado local, fluxo de menu/pausa/vitória/morte, loop principal, inicialização e integração entre módulos.
- `render-ps1.js` — renderizador WebGL, cena principal, câmera e pós-processamento PS1 (baixa resolução, dither e grão).
- `ps1-fx.js` — grão animado e dither Bayer 4×4 2D por cima da HUD e dos menus (DOM).
- `collision.js` — alturas de apoio do vale vertical e consulta de sólidos que bloqueiam a linha de visão e as flechas.
- `arrows.js` — flechas e tiros: malhas, rastros, balística, mira, acertos, killcam (hook), coletáveis e colisão com sólidos.
- `particles.js` — partículas de impacto/folhas.
- `camera.js` — câmera em terceira pessoa, replay de killcam, tremor, luz do sol e escala de tempo da carga.
- `hud.js` — HUD em canvas 2D: corações, retrato, relógio, munição, mira, barra de carga, toasts, vinheta e hitmarker.
- `map.js` — mapa grande (`Tab`) e minimapa de papel: trilhas, água, locais, árvores, jogador e cones de visão.
- `input.js` — teclado, mouse, pointer lock, interações (`E`/planador/escadinhas) e gamepad com bloqueio de drift de analógico.
- `player.js` — classe `Player` (movimento, dash, pulo, planador, tiro, desmaio, dano, luz/halo) e `tryShove`.
- `enemy.js` — classe `Archer` e IA dos arqueiros: patrulha, visão/linha de sólidos, mira, tiro, vida e morte.
- `world.js` — mundo base, terreno, vegetação, ruínas, iluminação e ambiente.
- `vertical.js` — árvores gigantes, decks, escadas em hélice, casas, pontes, mirantes, planador e superfícies de apoio.
- `character.js` — modelos/rigs, animações e efeitos dos personagens.
- `audio.js` — motor de áudio e efeitos sonoros.

## Recompilar (opcional)

```bash
npm install            # apenas na primeira vez
node build.mjs
```
