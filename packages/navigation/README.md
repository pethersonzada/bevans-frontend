# Navigation

Núcleo TypeScript independente de UI e plataformas.

- `index.ts`: motor GPS, projeção em janela oficial, desvio, recuperação e watchdog.
- `roteiro.ts`: validação do roteiro e do snapshot operacional.
- `direcoes.ts`: contrato de pedido, cliente do gateway, interpretação de resultado, seleção de manobra e estimativa de tempo.
- `economia.ts`: sessão, orçamento, reserva e finalização de consulta.

Android usa reexports dos módulos originais. Web usa adaptadores de GPS e transporte autenticado, valida o snapshot antes e após consultar o gateway e limita progresso à primeira perna pendente. A origem de Directions no Web depende da telemetria reconhecida pelo servidor. Não há confirmação de parada nem recálculo automático no Web; excursões conservam o fluxo separado. Backend mantém autoridade operacional. Nenhum destes módulos depende de UI nativa ou DOM.
