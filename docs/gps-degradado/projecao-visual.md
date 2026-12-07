# Projeção visual com GPS degradado

A projeção mostra um marcador estimado na tela de navegação de uma viagem ativa. A faixa é **maior que 65 m e até 100 m, inclusive**. A projeção começa após uma leitura aceita pelo motor e dois fixes recentes e coerentes da assinatura GPS com permissão precisa.

A camada usa uma posição suavizada e aproxima o marcador do trecho ativo quando ele está a até 12 m, combina com o rumo e a geometria tem um encaixe inequívoco. Com rumo oposto ou ambiguidade no cruzamento, conserva a estimativa pelo par de leituras coerentes. Em repouso, fixa a estimativa em vez de seguir a deriva do sensor. O marcador usa aparência de baixa precisão e oculta a seta de rumo durante a estimativa.

A camada anima suas próprias coordenadas. A câmera, a linha de navegação, o histórico da viagem, as confirmações de parada, o motor físico, Directions e a telemetria continuam usando seus dados anteriores. Ao recuperar um fix válido, o marcador retorna gradualmente ao quadro normal. Sem novos fixes elegíveis, a estimativa para após 5 s e expira no limite visual de 30 s. Ao perder foco, permissão ou sair do primeiro plano, a projeção é descartada e precisa de uma nova âncora.

## D04 e reconexão

O instante de observação e o primeiro callback recebido pelo aplicativo têm papéis distintos. Um fix observado enquanto a rede estava indisponível pode ser enviado se seu primeiro callback ocorrer após a reconexão. Aplicam-se integralmente as regras existentes de idade, precisão, ordem, velocidade, frequência, autorização e viagem ativa. Uma leitura já recebida offline não entra em fila de publicação. Uma reentrega do mesmo timestamp passa pela verificação de ordem. A estratégia latest-wins e o publicador permanecem intactos.

Os testes exercitam idade de 4.999 e 5.000 ms, precisão de 35 e 35,01 m, salto físico e reentrega duplicada de fixes recebidos offline. A bancada mantém a mesma matriz do PR-11 e classifica a entrega tardia válida em `observacoesD04`, preservando o replay em `violacoes`.

## Reprodução e isolamento

No candidato, execute `node scripts/medir-gps-degradado.cjs --comparar docs/gps-degradado/baseline.json`. Use o mesmo manifesto de 92 configurações e 30 sementes da baseline original. A comparação usa mínimo, mediana, p95 e máximo por métrica no relatório completo.

Para auditar os dois canais operacionais, prepare um worktree no commit `8a4d964de254821113c400a2a12ce4090e4e8df9` com as dependências do lockfile instaladas. A partir do candidato:

```sh
node scripts/auditar-operacao-gps.cjs ../gps-pr11 > /tmp/gps-pr11-operacao.json
node scripts/medir-gps-degradado.cjs --comparar docs/gps-degradado/baseline.json > /tmp/gps-pr12.json
```

Compare `sha256Operacional`. As assinaturas incluem ordem, coordenadas e horários dos fixes, publicações e origens Directions, confirmações de desvio, confiança operacional, geometria aplicada e estado da viagem simulada. Identificadores aleatórios da telemetria são excluídos da soma. Os quadros do marcador ficam fora dessa assinatura e são comparados pelas métricas visuais. A auditoria cobre o canal JavaScript com serviços simulados. O comportamento nativo será conferido em dispositivos físicos.

## Resultado comparativo

Foram 2.760 ensaios com o mesmo manifesto. A assinatura operacional é idêntica em todos os ensaios. Os 1.380 ensaios normais e até 65 m mantiveram também os resultados visuais. As dez publicações tardias permitidas pela D04 continuam presentes, com zero replays e zero violações operacionais.

| Precisão nominal | Erro visual p95 antes | Erro visual p95 depois | Salto entre quadros p95 antes e depois |
|---:|---:|---:|---:|
| 60 e 65 m | 28,704 m | 28,704 m | 1,53 m |
| 66, 80 e 100 m | 154,633 m | 35,804 m | 1,53 m |

Acima de 65 m, o maior erro visual individual caiu de 169,426 m para 58,417 m. A distância p95 à rota oficial subiu de 12,179 m para 132,451 m. Com o retorno ou o desvio fora da polilinha, o marcador passa a seguir o deslocamento sintético em vez de ficar preso na rota anterior. A câmera preserva a última âncora física. Em casos de alternância entre precisões, a exigência de dois fixes degradados faz com que a estimativa só apareça quando há uma sequência coerente.

No túnel, o erro visual p95 caiu de 111,023 m para 45,277 m nos níveis de 66 a 100 m. A recuperação visual medida a partir do fim da perda de sinal passou de 12.800 para 12.700 ms no p95, segundo o critério da bancada que também exige o retorno de um fix aceito pelo motor. A [comparação estruturada](resultado-pr12.json) registra as medidas por cenário e o hash operacional.
