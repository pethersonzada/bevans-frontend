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

O script verifica se `src/` corresponde à revisão avaliada. O modo completo exporta cada cenário, precisão, variante, modo e semente. `--resumo` preserva os quatro percentis descritivos e as contagens, sem os resultados individuais. `--trace` detalha uma execução com fixes, quadros, operações e horários. O campo `sha256Resultados` cobre os resultados de todas as sementes na ordem do manifesto. A comparação exige o mesmo manifesto e a mesma versão de medição.

## Matriz e interpretação

- Cada configuração usa as sementes 1 a 28, 37 e 83. Os cinco níveis principais são 60, 65, 66, 80 e 100 m, com janela de degradação de 8 a 24 s. O restante da trilha fornece uma referência de aquisição e recuperação. Oscilação e reconexão intercalam fixes de 35 m para testar transições e oferecer fixes publicáveis durante a perda de rede.
- As fronteiras de publicação, orientação, Directions e aceitação física são medidas ao redor de 35, 50, 55 e 65 m. As trilhas de controle de recálculo conservam a precisão, o ruído e as variantes originais.
- A posição visual é comparada à posição física conhecida e à polilinha oficial. A distância à geometria aplicada tem métrica separada. O salto é medido entre quadros consecutivos, a velocidade em m/s e a taxa de rumo numa janela de 300 ms. A frequência de oscilação conta inversões do sinal em passos de pelo menos 0,5°.
- As métricas operacionais relacionam cada publicação e origem de Directions à leitura aceita, incluem ordem e cadência de publicação e distinguem publicações feitas com fixes da janela degradada. O estado da viagem usa o snapshot sintético de uma viagem privada ativa. A bancada observa o lado JavaScript do app. GPS nativo, receptores físicos e comportamento do backend em produção exigem ensaios próprios.
- As faltas de confirmação contam apenas no intervalo em que o veículo está fora da rota física. Para a paralela, perpendicular e retorno em U, esse intervalo vai até o final do ensaio. No retorno à rua original, termina aos 18 s. Uma falta sob precisão insuficiente indica supressão da detecção operacional. A proteção das metas de tempo, mesmo fix e uma chamada por evento é avaliada nos controles com precisão normal.
- A recuperação em túnel usa o fim da perda de sinal como origem do relógio. Mede o primeiro fix aceito e, separadamente, o primeiro quadro posterior a esse fix com erro de posição de até 15 m. Resultados sem observação são `null`, com o número de observações indicado por `n`.
- As distribuições por execução apresentam mínimo, mediana, p95 pelo posto mais próximo e máximo. A consolidação visual usa o p95 de cada execução para erros e velocidade, e o máximo de cada execução para salto entre quadros. As contagens de falsos positivos não entram como variação de posição visual.
