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
| Dash (0,7 s de recarga) | `Shift` |
| Pular | `Espaço` |
| Pausar | `Esc` |
| Reiniciar | `R` |
| Ativar/desativar som | `M` |

### Controle (Gamepad, mapeamento padrão)

| Ação | Botão |
| --- | --- |
| Mover | Analógico esquerdo |
| Olhar / mirar | Analógico direito |
| Carregar o arco | Segurar **R2** |
| Atirar flecha | Soltar **R2** |
| Pular | **A** |
| Empurrar | **L2** |
| Dash | **R1** |
| Pausar / continuar | **Start** |

Nas telas de menu (Começar, Continuar, Jogar de novo), **A** ou **Start** também confirmam.

Cuidado com a respiração: segurar o botão direito por **2,5 s** faz o personagem desmaiar e ficar caído por 2 s.

## Telas e logo

As telas de menu, pausa, vitória e derrota usam uma **resolução lógica fixa de 427×240**, ampliada por escala inteira (zoom), com paleta curta e painéis em bisel de 1px.

- Navegação por teclado: **W/S** ou setas para escolher, **Enter/Espaço** para confirmar, **Esc** para voltar/continuar.
- No controle: direcional para escolher e **A/Start** para confirmar.
- O logo vem de [`assets/ui/logo.png`](./assets/ui/logo.png), com `<img>` e `image-rendering: pixelated`. O tamanho lógico está em `LOGO` (`src/config.js`): `{ src, largura, altura }`. Para trocar a arte, substitua só o arquivo (ajuste largura/altura se as proporções mudarem).
- A função `logoMarkup()` em `src/game.js` gera o logo e é usada em todas as telas. Se o arquivo não existir, o título aparece em texto como reserva.

O `#ps1-fx` (topo de tudo, `pointer-events: none`) aplica grão animado em `steps(15)` (~15 fps) e dither Bayer 4×4 por cima da HUD e das telas. O mundo é renderizado numa escala inteira (`max(2, round(altura/270))`) e os tiles do grão usam a mesma escala.

A HUD de jogo (calendário/relógio, retrato, corações, contador de arqueiros, mira, barra de carga, hitmarker, avisos e dica) é desenhada em um **canvas 2D do tamanho do `psTarget`** e composta dentro do shader (`uniform tHud`, `CanvasTexture` com `NearestFilter`), depois do tonemapping/colorspace e antes do dither — então ela também recebe dither, paleta reduzida, grão e vinheta. Os menus continuam em HTML.

Objetivo: derrotar os **6 arqueiros** espalhados pelo vale. Você tem **5 corações** e vence ao derrubar todos.

## Arquivos

- [`index.html`](./index.html) — o jogo completo (Three.js, fontes, áudio e o modelo do arqueiro embutidos).
- [`PROMPT.md`](./PROMPT.md) — o prompt reutilizável para pedir este jogo.
- `src/` — código-fonte dividido em módulos (mundo, personagens, áudio, lógica e pós-processamento PS1).
- `assets/` — áudio, imagens de referência/HUD e os modelos do arqueiro: `archer.glb` (malha estática) e `archer_rigged.glb` (rigado com esqueleto de 23 ossos e clipes Idle/Walk/Jog/Sprint/Aim_Start/Aim_Draw).
- `build.mjs` — gera o `index.html` a partir de `src/`.
- `tests/smoke.mjs` — teste de fumaça no Chrome headless.

## Recompilar (opcional)

```bash
npm install            # apenas na primeira vez
node build.mjs
```
