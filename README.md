# Vale das Flechas

Um jogo 3D de teste, em terceira pessoa e mundo aberto simples, feito para rodar direto no navegador.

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
| Atirar flecha | Clique esquerdo |
| Correr | `Shift` |
| Pular | `Espaço` |
| Pausar | `Esc` |
| Reiniciar | `R` |
| Ativar/desativar som | `M` |

Objetivo: derrotar os **6 arqueiros mascarados** espalhados pelo vale. Você tem **5 corações** e vence ao derrubar todos.

## Arquivos

- [`index.html`](./index.html) — o jogo completo, autocontido (Three.js, fontes e código embutidos).
- [`PROMPT.md`](./PROMPT.md) — o prompt reutilizável para pedir este jogo.
- `src/` — código-fonte dividido em módulos (mundo, personagens, áudio e lógica).
- `build.mjs` — gera o `index.html` a partir de `src/`.
- `tests/smoke.mjs` — teste de fumaça no Chrome headless.

## Recompilar (opcional)

```bash
npm install            # apenas na primeira vez
node build.mjs
```
