# Auditoria do frontend BeVans

Base analisada `f1bb601`. O [contrato verificado do backend](https://github.com/pethersonzada/bevans-backend/blob/75a74705f54e59a136e6da52ee2f2fc060aa7516/docs/auditoria-backend.md) pertence ao PR #79. O destino obrigatório da VOLTA faz parte do snapshot.

## Busca de endereços

O aplicativo enviava duas consultas por termo quando ambas as chaves estavam disponíveis. Mapbox forward usava `autocomplete=true&permanent=true`. A outra chamada usava chave Geoapify pública para estabelecimentos. Agora `enderecoSearch.ts` usa somente a camada Firebase/HTTP do BeVans com `POST /geocoding/search`. O token Firebase é suficiente para a busca e o cliente dispensa consulta de perfil. No cadastro de conta atual, o Firebase é criado antes do perfil e a seleção de endereço ocorre na etapa autenticada de endereço.

`SUGGESTIONS` envia texto e, se disponível, proximidade arredondada. `NUMBER` envia consulta e base estruturada com rua, número e cidade. A resposta valida coordenadas e precisão e rejeita candidatos numerados incompatíveis. Nenhum resultado de busca altera o endereço cadastrado até revisão e confirmação do pin. `EnderecoSearchInput` mostra atribuição clicável Geoapify e OpenStreetMap, mantém debounce de 450 ms e cancela pesquisas antigas. Pedidos simultâneos iguais da mesma sessão compartilham transporte. O cliente respeita `Retry-After` e mantém os resultados em memória apenas na interação corrente, conforme `no-store`.

`EnderecoMapaPicker` abre mesmo sem GPS nem busca. O centro inicial serve só à câmera. Toque no mapa, descrição e confirmação permitem cadastrar manualmente. Turmas, rotas, excursões e cadastros usam o mesmo seletor. Geocodificação reversa de excursões continua nativa via Expo e preenche apenas texto para o pin selecionado. A busca textual não invalida dados operacionais do aplicativo.

O workflow Android Preview APK deixou de exigir `EXPO_PUBLIC_GEOAPIFY_API_KEY`. A chave `APP_GEOAPIFY_API_KEY` pertence ao backend. `EXPO_PUBLIC_API_URL`, Firebase e Mapbox continuam com a configuração atual. Endereços existentes seguem com suas coordenadas.
