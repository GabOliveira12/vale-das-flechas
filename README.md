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
