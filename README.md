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

## Telas e logo

As telas de menu, pausa, vitória e derrota usam uma **resolução lógica fixa de 427×240**, ampliada por escala inteira (zoom), com paleta curta e painéis em bisel de 1px.

- Navegação por teclado: **W/S** ou setas para escolher, **Enter/Espaço** para confirmar, **Esc** para voltar/continuar.
- No controle: direcional para escolher e **A/Start** para confirmar.
- O logo vem de [`assets/ui/logo.png`](./assets/ui/logo.png), com `<img>` e `image-rendering: pixelated`. O tamanho lógico está em `LOGO` (`src/config.js`): `{ src, largura, altura }`. Para trocar a arte, substitua só o arquivo (ajuste largura/altura se as proporções mudarem).
- A função `logoMarkup()` em `src/game.js` gera o logo e é usada em todas as telas. Se o arquivo não existir, o título aparece em texto como reserva.

O `#ps1-fx` (topo de tudo, `pointer-events: none`) aplica grão animado em `steps(15)` (~15 fps) e dither Bayer 4×4 por cima da HUD e das telas. O mundo é renderizado numa escala inteira (`max(2, round(altura/360))`) e os tiles do grão usam a mesma escala.

A HUD de jogo (calendário/relógio, retrato, corações, contador de arqueiros, mira, barra de carga e hitmarker) é desenhada em um **canvas 2D do tamanho do `psTarget`** e composta dentro do shader (`uniform tHud`, `CanvasTexture` com `NearestFilter`), depois do tonemapping/colorspace e antes do dither — então ela também recebe dither, paleta reduzida, grão e vinheta. Os menus continuam em HTML.

## Furtividade, cabeça e killcam

- Cada arqueiro enxerga num **cone frontal de 120° e até 30 m**, bloqueado por troncos/rochas/ruínas e pelo relevo. Ficar **agachado** (`C`) reduz o alcance de detecção para ~55% e deixa o status **Furtivo**; os cones de visão ficam visíveis no chão enquanto você está furtivo e sempre no mapa (`Tab`).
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
- Nova trilha: **piano de terror** no menu, **drone de suspense** explorando e **ambiente de pesadelo** em combate. Sons novos para encaixar a flecha, puxar o arco, disparar, flecha passando no ar, impacto e um estalo especial de **headshot** (arquivos em `assets/audio/`).

Objetivo: derrotar os **6 arqueiros** espalhados pelo vale. Você tem **5 corações** e vence ao derrubar todos.

## Arquivos

- [`index.html`](./index.html) — o jogo completo (Three.js, fontes, áudio e o modelo do arqueiro embutidos).
- [`PROMPT.md`](./PROMPT.md) — o prompt reutilizável para pedir este jogo.
- `src/` — código-fonte dividido em módulos (mundo, personagens, áudio, lógica e pós-processamento PS1).
- `assets/` — áudio, imagens de referência/HUD e os modelos: `archer.glb` (malha estática), `archer_rigged.glb` (jogador rigado com 23 ossos) e `otter_rigged.glb` (inimigos lontra, com o mesmo conjunto de clipes).
- `build.mjs` — gera o `index.html` a partir de `src/`.
- `tests/smoke.mjs` — teste de fumaça no Chrome headless.

## Recompilar (opcional)

```bash
npm install            # apenas na primeira vez
node build.mjs
```
