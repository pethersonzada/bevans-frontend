# Bancada de GPS degradado

A referência avaliada é o frontend em `e73fbcad3764272deac0460dd3fbde5e8fb63ae0`. A bancada usa a tela de navegação, o filtro físico e o publicador do app dentro do harness. Firebase, geolocalização, conectividade, telemetria e Directions usam respostas locais. As posições são sintéticas e o relógio avança pelos eventos da trilha.

## Reprodução

Na raiz do frontend, com as dependências instaladas, execute:

```sh
node scripts/medir-gps-degradado.cjs --manifesto
node scripts/medir-gps-degradado.cjs --commit e73fbcad3764272deac0460dd3fbde5e8fb63ae0 > /tmp/gps-baseline.json
node scripts/medir-gps-degradado.cjs --cenario tunel --precisao 66 --semente 19 --trace > /tmp/gps-tunel-66-19.json
node scripts/medir-gps-degradado.cjs --comparar /tmp/gps-baseline.json > /tmp/gps-candidato.json
```

O script verifica se `src/` corresponde à revisão avaliada. O modo completo exporta cada cenário, precisão, variante, modo e semente. `--resumo` preserva as quatro estatísticas descritivas e as contagens, sem os resultados individuais. `--trace` detalha uma execução com fixes, quadros, operações e horários. Use Node 24.22.3 para conferir o hash publicado. O campo `sha256Resultados` cobre os resultados de todas as sementes na ordem do manifesto. A comparação exige o mesmo manifesto e a mesma versão de medição.

## Matriz e interpretação

- Cada execução completa tem 2.760 ensaios. São 2.250 na matriz principal, 330 nas fronteiras e 180 nos controles. Cada configuração usa as sementes 1 a 28, 37 e 83. Os cinco níveis principais são 60, 65, 66, 80 e 100 m, com janela de degradação de 8 a 24 s. O restante da trilha fornece uma referência de aquisição e recuperação. Oscilação e reconexão intercalam fixes de 35 m para testar transições e oferecer fixes publicáveis durante a perda de rede.
- As fronteiras de publicação, orientação, Directions e aceitação física são medidas ao redor de 35, 50, 55 e 65 m. As trilhas de controle de recálculo conservam a precisão, o ruído e as variantes originais.
- A posição visual é comparada à posição física conhecida e à polilinha oficial. A distância à geometria aplicada tem métrica separada. O salto é medido entre quadros consecutivos, a velocidade em m/s e a taxa de rumo numa janela de 300 ms. A frequência de oscilação conta inversões do sinal em passos de pelo menos 0,5°.
- As métricas operacionais relacionam cada publicação e origem de Directions à leitura aceita, incluem ordem e cadência de publicação e distinguem publicações feitas com fixes da janela degradada. A auditoria distingue o replay de um fix recebido offline da entrega de um fix observado antes da reconexão e recebido somente depois dela. O estado da viagem usa o snapshot sintético de uma viagem privada ativa. A bancada observa o lado JavaScript do app. GPS nativo, receptores físicos e comportamento do backend em produção exigem ensaios próprios.
- As faltas de confirmação contam apenas no intervalo em que o veículo está fora da rota física. Para a paralela, perpendicular e retorno em U, esse intervalo vai até o final do ensaio. No retorno à rua original, termina aos 18 s. Uma falta sob precisão insuficiente indica supressão da detecção operacional. A proteção das metas de tempo, mesmo fix e uma chamada por evento é avaliada nos controles com precisão normal.
- A recuperação em túnel usa o fim da perda de sinal como origem do relógio. Mede o primeiro fix aceito e, separadamente, o primeiro quadro posterior a esse fix com erro de posição de até 15 m. Resultados sem observação são `null`, com o número de observações indicado por `n`.
- As distribuições por execução apresentam mínimo, mediana, p95 pelo posto mais próximo e máximo. A consolidação visual usa o p95 de cada execução para erros e velocidade, e o máximo de cada execução para salto entre quadros. As contagens de falsos positivos não entram como variação de posição visual.

## O que a baseline mostra

| Precisão nominal | Erro visual p95 | Distância à rota oficial p95 | Direções com fix da janela |
|---:|---:|---:|---:|
| 60 m | 28,704 m | 134,270 m | 0 |
| 65 m | 28,704 m | 134,270 m | 0 |
| 66 m | 154,633 m | 12,179 m | 0 |
| 80 m | 154,633 m | 12,179 m | 0 |
| 100 m | 154,633 m | 12,179 m | 0 |

Acima de 65 m, a posição visual perde até 169,426 m de aderência ao trajeto físico no retorno em U, semente 3. Nesse mesmo intervalo, a distância menor à rota oficial é compatível com um marcador preso ao caminho anterior. Use o erro contra a posição física para avaliar continuidade. No túnel, o p95 de recuperação operacional vai de 493 ms a 9.401 ms na passagem de 65 para 66 m. A recuperação visual dentro de 15 m vai de 1.367 a 12.800 ms.

O salto falso em 60 e 65 m chega a 67,821 m de erro visual, semente 6, com publicação e Directions do fix degradado bloqueados. O retorno à rua original durante a fase degradada pode passar sem recálculo. Nas trilhas normais, os controles em ambas as geometrias obtiveram p95 de 3.281 ms na perpendicular e no retorno em U e 5.232 ms na paralela. As 180 solicitações de recálculo saíram no mesmo fix e houve uma por desvio. A suíte preserva as verificações de single-flight, Retry-After e reposição de fichas em `tests/recalculo-imediato.cjs`, e de cadência da telemetria em `tests/telemetria-atraso.cjs`.

### Fronteira operacional da D04

As sementes 17 e 22 da reconexão repetem o mesmo caso nos cinco níveis. Um fix intercalado de 35 m foi observado aos 15.600 ms durante a perda de rede. O callback chegou depois da reconexão aos 15.800 ms, e o app publicou aos 15.836 ou 15.840 ms. São dez ocorrências na matriz e zero replays de fixes já recebidos offline. A publicação corresponde à origem aceita e a leitura tem menos de 250 ms. A D04 permite publicar esse fix quando o aplicativo o recebe pela primeira vez após reconectar e todos os critérios de idade, precisão, ordem temporal, velocidade, frequência, autorização e estado da viagem forem atendidos. A estratégia latest-wins continua descartando leituras recebidas offline para fins de publicação. A auditoria registra o callback tardio permitido separadamente da tentativa de replay. As dez ocorrências da baseline preservam a classificação usada antes dessa decisão.

```sh
node scripts/medir-gps-degradado.cjs --cenario reconexao --precisao 80 --semente 17 --trace
node scripts/medir-gps-degradado.cjs --cenario retorno --precisao 66 --semente 3 --trace
```

O arquivo [baseline.json](baseline.json) vincula o manifesto, as duas execuções e as métricas agregadas ao commit avaliado. Use `--resumo` para exportar todos os indicadores por configuração e `--comparar docs/gps-degradado/baseline.json` para comparar as métricas de referência com um candidato.
