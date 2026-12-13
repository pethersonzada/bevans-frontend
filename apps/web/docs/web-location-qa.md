# Validação de permissões de localização

Em homologação HTTPS isolada, com contas e itinerários fictícios:

- Negue a permissão de localização e confira se a interface comunica a indisponibilidade.
- Conceda a permissão e verifique a viagem autorizada com duas contas de teste.
- Oculte a aba e confirme a interrupção do envio; retorne à aba e observe a retomada.
- Encerre a viagem e confirme que o acompanhamento não permanece disponível indevidamente.

O GPS web depende da aba visível e não equivale ao funcionamento em segundo plano do aplicativo. Não registre coordenadas reais no relatório. Anote navegador, SHA e resultado de cada caso; marque casos não executados como pendentes.

[Limitações e configuração](../README.md)
