# Bancada de GPS da rota privada

Referência medida: frontend 68ac598, com React e Mapbox substituídos pelo harness de testes. A tela mapa.tsx, o motor de navegação, o movimento visual e a decisão de consultar Directions são os da revisão acima. Não houve mudança em código de produção.

A main medida tem cooldown de 15 s em economiaDirecoes.ts e o corpo de Directions leva revisão, índices e tentativa. A versão descrita na fila, com 12 s, origem, rumo e requestId, precisa de uma nova rodada na revisão correspondente. A bancada usa o gateway simulado e não valida o bucket do servidor.

## Reprodução

```sh
npm ci
node tests/helpers/medir-trilhas-gps.cjs
node --test tests/gps-trilhas.cjs
```

A bancada roda os dez cenários nas sementes 19, 37 e 83. Os fixes têm intervalo nominal de 650 ms, atraso de 45 a 254 ms, 6% de probabilidade de perda e ruído com sigma de 3 a 6 m por eixo. O túnel tem uma lacuna programada de oito segundos. A amostra espúria recebe um deslocamento adicional de 80 m. O semáforo acrescenta deriva lenta ao ruído normal.

O relógio simula callbacks de animação a 60 Hz. A posição e o rumo são lidos a 30 Hz do GeoJSON que a tela entrega ao Mapbox. O primeiro segundo é excluído das métricas de quadro. Buraco é um par consecutivo com deslocamento visual de até 1 cm enquanto o veículo no simulador tem velocidade de pelo menos 1 m/s. Inclui o túnel, em que o veículo real do cenário continua em movimento. A deriva é a maior distância à parada verdadeira durante os 30 s de imobilidade. Uma inversão lenta é uma mudança superior a 15° entre dois quadros com rumo definido, quando a velocidade verdadeira é inferior a 2 m/s.

O primeiro pedido abre a rota e fica fora da contagem do evento. Nas mudanças de rua e no retorno, o evento começa quando a trilha deixa a rota. Nos demais cenários a janela começa na perturbação programada ou no oitavo segundo. A confirmação usa o primeiro evento de diagnóstico de desvio. O pedido é observado no gateway simulado. O tempo zero significa que os dois eventos ocorreram no mesmo instante do relógio da simulação.

## Antes das correções

A tabela usa o maior salto observado e o avanço esperado no mesmo par de quadros. Buracos e latências estão em faixas quando variam por semente. As duas colunas de rumo dão os máximos sobre todos os quadros e sobre trechos em que o rumo verdadeiro ficou constante por ±0,5 s. O retorno ao rumo pode aparecer fora da curva, já em trecho reto.

| Cenário | Salto real / esperado (m) | Buracos | Rumo geral / em reta (°/s) | Inversões abaixo de 2 m/s | Deriva parado (m) | Entrada → confirmação (s) | Confirmação → Directions (s) | Pedidos no evento |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Reta a 10 m/s | 18,69 / 0,33 | 569–571 | 329 / 329 | 0 | — | — | — | 0 |
| Curva prevista de 90° | 15,96 / 0,33 | 610–623 | 2.865 / 2.865 | 0 | — | — | — | 0 |
| Rua paralela a 20 m | 27,86 / 0,33 | 847–874 | 3.101 / 3.101 | 0 | — | Sem confirmação | — | 0 |
| Rua perpendicular | 30,21 / 0,33 | 770–797 | 2.865 / 2.865 | 0 | — | 5,18–5,87 | 1,81–2,54 | 1 |
| Retorno em U | 20,85 / 0,33 | 764–804 | 4.221 / 2.249 | 0 | — | 14,19–15,60 | 0 | 1 |
| Semáforo por 30 s | 18,41 / 0,33 | 332–376 | 5.360 / 3.722 | 11–19 | 9,30–16,89 | — | — | 0 |
| Túnel por 8 s | 85,10 / 0,33 | 689–735 | 2.164 / 2.164 | 0 | — | — | — | 0 |
| Salto falso de 80 m | 82,93 / 0,33 | 592–615 | 4.909 / 4.909 | 0 | — | — | — | 0 |
| Velocidade de 25 m/s | 39,59 / 0,83 | 661–693 | 231 / 231 | 0 | — | — | — | 0 |
| Precisão de 60 a 100 m | 61,74 / 0,33 | 803–828 | 409 / 409 | 0 | — | — | — | 0 |

Na perpendicular, o aviso Atualizando trajeto apareceu 3 a 26 ms depois da confirmação. No retorno, o motor confirmou como fora do trajeto nas três sementes, e o aviso não chegou a um quadro observado com o gateway simulado. O túnel mudou para o aviso de perda de sinal aos 5 s após o último fix aceito. Na retomada, concentrou a recuperação da posição em um salto de até 85,10 m. O salto espúrio foi rejeitado em uma das três sementes e chegou ao marcador nas outras duas. As três rodadas de baixa precisão exibiram aviso e não pediram Directions depois da consulta inicial.

## Metas propostas para aprovação

| Métrica | Meta |
|---|---|
| Fluidez | Cada par de quadros dentro de velocidade × intervalo + 1,5 m. Nunca desenhar salto falso acima de 50 m. Reportar os buracos enquanto houver movimento e posição utilizável. |
| Veículo parado e rumo | Abaixo de 1 m/s, deriva de até 2 m e rumo congelado. Em reta, até 120°/s. Abaixo de 2 m/s, zero inversões falsas acima de 15°. |
| Confirmação de rua nova | Até 2 s ou 30 m desde a entrada, o primeiro limite que chegar, para eventos distinguíveis com dois fixes válidos de precisão até 55 m. Se a precisão ou a geometria deixarem duas ruas paralelas indistinguíveis, propor estado de incerteza até surgir evidência suficiente. Isso evita converter ruído em recálculo. |
| Resposta visual e Directions | Mostrar Recalculando em até 300 ms da confirmação. Enviar Directions em até 1,5 s com fix fresco e rumo quando houver cota. Propor um requestId novo por evento e contabilizar à parte as continuações de EmCurso com o mesmo ID e Retry-After exato. O limite proposto continua sendo três de rajada e uma recarga a cada 12 s. A UI reage mesmo quando a cota exige espera. |
| Túnel e baixa precisão | Estimar por até 3,2 s desde o último fix válido. Depois, mostrar Sem sinal de GPS e manter a última posição sem extrapolar. |

A confirmação das metas libera mudanças no motor, na câmera ou no recálculo. O aparelho real ainda precisa confirmar cadência do fix e do mapa nativo, variação térmica, sinais aproximados, túneis, retomada e operação em segundo plano.
