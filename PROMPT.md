# Prompt para pedir o jogo

Copie o texto abaixo e cole em qualquer assistente de código quando quiser gerar (ou regenerar) o joguinho:

```text
Crie um jogo jogável no navegador, em português do Brasil, chamado "Vale das Flechas":
um protótipo pequeno de mundo aberto em terceira pessoa, estilizado em low-poly, com o
jogador usando arco e flecha.

Entregue UM ÚNICO arquivo HTML autocontido (Three.js embutido; sem build, sem servidor e
sem assets ou dependências de rede) que abra com duplo clique no Chrome.

Requisitos:
- Câmera em terceira pessoa atrás do personagem (pointer lock no mouse para olhar),
  WASD relativo à câmera, Shift para correr, Espaço para pular, clique esquerdo para
  atirar, Esc pausa, R reinicia, M ativa/desativa o som.
- Mundo aberto compacto (raio de ~60 m) com relevo suave, grama animada, árvores, pedras,
  um lago, ruínas, uma torre, uma árvore gigante e pedras rúnicas; delimitado por montanhas.
- Seis arqueiros inimigos espalhados pelo mapa: detectam o jogador, mantêm distância, fazem
  mira telegrafada (linha/cor) e atiram flechas com leve dispersão para dar chance de esquiva.
- Jogador com 5 corações, flechas com queda balística leve e compensação de mira, dano por
  acerto, flash de dano, tremor de câmera e partículas.
- HUD com vida, inimigos restantes, mira e dica de controles; telas de início/pausa/vitória/
  derrota; som procedural (Web Audio) e tecla/botão de mudo.
- Visual coerente de campo ao entardecer (sol baixo, sombras, névoa, fogo e vaga-lumes),
  rodando a 60 FPS em notebook comum, sem inventário, missões complexas, multijogador ou
  suporte a mobile.

Verifique você mesmo no navegador: carregamento sem erro no console, movimentação, colisão
básica, inimigos atirando, dano e vitória/derrota.
```
