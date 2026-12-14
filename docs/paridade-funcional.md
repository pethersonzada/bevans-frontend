# Paridade funcional — Fase 4 (inventário e primeira entrega)
Baseline: 54168a3cc815a1efee282a7f74dd876c47dcb66d. Branch feat/nucleo-navegacao-compartilhado, PR incremental #152 para integracao/monorepo-frontend. PR #151 continua estrutural, sem merge. Fonte: árvores Git e inspeção direta dos módulos prioritários, não teste físico. Inventário estrutural integral de telas/serviços/hooks/contextos/componentes/testes por diretório ao final; comparação semântica detalhada de navegação/API inicial. Funcionalidades restantes classificadas preliminarmente pelo código e nomes; não presumir paridade integral ou cobertura de cada cenário. Sem infraestrutura paga.
## Implementação desta entrega
- packages/maps/index.ts: geometria anterior (distância Haversine, projeção, medidas, heading interpolado, recorte, GeoJSON) + validação de coordenadas físicas. Android reexporta, Web mapa e validação de roteiro importam coordenadaValida diretamente.
- packages/navigation/index.ts: motor anterior (777 linhas na baseline), sem React/Expo/DOM; importa maps; conserva constantes, amostra temporal, precisão, salto, rumo, projeção, desvio, contramão, detector, watchdog, recuperação, confirmação e episódio. Android usa o reexport real em SessaoNavegacaoMotor e GPS background. Web chama criarMotorNavegacao em orientacao-web.mjs a partir de watchPosition de ViagensWeb, estado local com expiração e reset no contexto.
- Projeção web visual somente quando viagem ativa, motorista, selo atual e exatamente origem/destino; não usa geometria multiparada como janela operacional. Não altera ordem, chegada ou confirmações. Sem ETA/manobras automáticas nem recálculo web; mantém instruções manuais.
- Metro observa packages; Next turbopack e tracing root explícitos; lockfiles e versões React separados. Testes VM preservam reexports reais com allowlist de imports puros. Pipeline sem secrets: Android architecture/TS/test/bundle, Web test/lint/build, Chromium mocks, PostgreSQL descartável, contratos e verificador APK. Não há APK novo; EAS empacotamento nativo ainda não comprovado.
## Matriz de paridade e próximos passos
| Área | Android | Web | Divergência / referência mais completa | Compartilhamento / testes / trabalho |
| --- | --- | --- | --- | --- |
| Mapas | @rnmapbox/maps, mapa.tsx, SessaoNavegacaoMotor, mapaExcursao, cameraNavegacao | MapaWeb GL JS, mapa-web, editor e ViagensWeb | Nativo: câmera, van 3D, rotas e histórico; Web: editor e visualização browser | Geometria compartilhada agora; portas de renderer, câmera, markers e eventos pendentes; mapa-web, van-navegacao, navegacao-3d-gateway |
| GPS | navigationLocation, location, gpsSegundoPlano, amostrasSegundoPlano, telemetria | watchPosition, visibilitychange, polling em ViagensWeb, gpsRecente | Android recuperação nativa/serviço foreground; web para ao ocultar aba | Motor e validação física compartilhados em runtime; política de publicação e leitura remota ainda diferentes (web 30 s e envio 5,5 s, mobile precisão/idade mais conservadoras); gps-navegacao, gps-segundo-plano, orientacao-web |
| Navegação | motorNavegacao, direcoesNavegacao, economiaDirecoes, roteiroNavegacao, projecaoGpsDegradado, movimentoVisual | percurso-segmentado, mapa-web, roteiro-operacional-web, instruções manuais em ViagensWeb | Android motor completo; Web consulta todos trechos até 250 pontos, mas não confirma progresso | Núcleo motor compartilhado; web janela única visual, sem avanço oficial, ETA/manobras e recálculo pendentes; replay, soak, watchdog, percurso-segmentado, equivalência GPS |
| Roteiro oficial | snapshot transacional + ordemRevisao + paradasConcluidas; conclusão oficial | duas leituras /roteiro e /operacoes; selo de conta/turma/viagem/sentido | Android contrato mais robusto; Web valida ordem, IDs e pessoas, mas sem revisão transacional | Compartilhar validador snapshot e chaves, depois gateway; não alterar ordem; roteiro-navegacao, roteiro-operacional-web, integração PostgreSQL |
| Directions | gateway POST /viagens/{id}/directions, RAIO/PADRAO, UUID idempotente, revisão, orçamento e cooldown; janela máx 24 destinos | GET api.mapbox.com em percurso-segmentado, chunks de 25 incluindo fronteira | Android gateway mais seguro; Web permite preview segmentado inclusive excursão | Próxima entrega: extrair direcoesNavegacao/roteiro/economia com injeção HTTP Response e abort. Ver plano abaixo; consistencia-gps-directions, percurso-segmentado |
| Sessão/conta | AuthContext, session, conta, SecureStore/Firebase RN, push e cancelamento na troca de UID | AuthEntry, bevans-auth, sessao-web, conta-web; Firebase Web | Android API session com refresh single-flight, cleanup nativo; Web identidade browser e fluxos de conta | Compartilhar contrato de sessão/DTO; manter armazenamento e auth adapters; sessao-firebase, conta-web, tests mobile conta/session |
| API | config/api.ts 358 linhas: ApiError, session, authenticatedResponse, refresh e abort, dataRevision | bevans-api.mjs 106 linhas: idSeguro, rotaPermitida, timeout, erro mutação desconhecida, ep | Android refresh e eventos; Web status esperado explícito e validação path | Transporte injetável, erros/DTOs e cancelamento; não repetir mutações; bevans-api e testes de sessão mobile |
| Turmas e passageiros | home-motorista, home-passageiro, cadastro/editar/configurar, turmas, cadastroTurma, edicaoTurma, permissoesHome | OperacoesWeb, ViagensWeb, painel-menu, ep.turmas* | Ambos gerem vínculos; campos e ações precisam comparação por endpoint | DTOs, validações e autorização; testes de turma e Playwright |
| Endereços e coleta privada | cadastro/editar/gerenciar endereço, coleta-privada, enderecoSearch, coletaPrivada | EnderecosWeb, ColetaPrivadaWeb, coleta-web | Ambos têm coleta; geocodificação/renderização específicas | Compartilhar DTO, validação e regras, não expor endereços de terceiros; coleta-web, teste de endereços mobile |
| Rotas públicas e privadas | abas rotas, detalhe/editar/selecionar, rotasPublicas, catalogo, ordemRoteiro, pedidoPublico | RotasEditorWeb, catalogo-rotas, OperacoesWeb, EmbarquePublicoWeb | Web editor desktop; mobile catálogo/preferências e fluxos nativos; superioridade não determinada integralmente | Contrato e ordenação comum sem mudar ordem oficial; catalogo-rotas, embarque-web, Playwright |
| Presença, solicitações e embarques | presencaPassageiro, alteracaoViagem, solicitacoes, embarques, conclusaoParada, operacoes | ViagensWeb, PlanejamentoEmbarquesWeb, EmbarquePublicoWeb, embarque-web, operacao-web | Android conclusão transacional por parada; Web controles de operação e planejamento | Estados, validações e comandos idempotentes; autorizações no backend; operacao-web, embarque-web, testes de mapa/presença |
| Viagens/histórico | viagens, motoristaHome, passageiroHome, controle-viagem | ViagensWeb, OperacoesWeb, ep.estadoTurma | Paridade de histórico/paginação não comprovada, #149 não integrado | Confirmar endpoints e paginação antes de adicionar; integração PostgreSQL |
| Excursões | (tabs)/excursoes, editar-excursao, excursoes, excursaoFormulario/Validacao, mapaExcursao, inicioExcursao | GestaoExcursaoWeb, ColetaExcursaoWeb, ViagensWeb | Fluxos distintos; gateway de viagem não serve automaticamente excursão | Contratos próprios e adapters; não mapear excursão para viagem; testes excursão e browser |
| Notificações | push, notificacoes, lembretesLocais, aberturaPush, preferencias, configuração, useNotificacoesRevision | notificacoes-web, OperacoesWeb/ConfiguracoesWeb | Android push e lembretes locais; Web central HTTP, push browser não comprovado | DTOs, preferências e paginação; adapter web condicionado a suporte real; notificacoes-web e mobile push |
| Offline/armazenamento | AsyncStorage, SecureStore, cache roteiro, fila e NetInfo; GPS nativo | sessão Firebase web, preferências web, AbortController; offline completo não comprovado | Android mais completo para continuidade nativa; não presumir sincronização em browser | Portas armazenamento, rede e capabilities; sem persistir tokens privados ou dados pessoais no core |
| Permissões/ciclo de vida | Expo Location, AppState, PiP, permissions, sessão nativa | navegador HTTPS, visibilitychange, menus por perfil | Background/PiP nativo sem equivalente garantido no browser | Contratos de capabilities; manter UI separada e autorização no backend |
| Design | theme.ts, themedStyles, ThemeContext, componentes RN | CSS, painel-menu, componentes Next, temas/contraste | Web landing e assistente, Android app operacional; sem redesign | Tokens TS e semântica futura, renderer nativo e DOM separados; contraste-dark, design-system, testes mobile tema |
## Contrato gateway: trabalho independente
Backend autoridade: POST /viagens/{viagemId}/directions. Android pedidoGateway exige inteiro positivo, revisão >=0, sequência contígua de índices >=1, até 24 destinos, origem física com accuracy <=55, timestamp, heading/speed limitados, requestId UUID imutável. buscarDirecoes trata Retry-After, erros LOCAL, orçamento, revisão e valida legs/waypoints/geometria. Web apiRequest retorna JSON e perde Response/headers; não adaptar falsificando status. Necessário: transportar Response autenticado mantendo AbortSignal/timeout e sessão, snapshot atômico /operacoes/VIAGEM/{id}/snapshot, validar ordemRevisao e paradasConcluidas, escolher somente janela oficial, origem recente do GPS motorista, sem publicar ou confirmar por aproximação, usar mesmo bucket/política de retentativas e descartar resposta de outra conta/revisão. Migrar viagem em PR próprio com mock gateway e contrato backend; não usar endpoint de viagem em excursão; contrato de excursão a estudar separadamente. Na entrega anterior, direto Mapbox web permanecia. A branch incremental de gateway agora migra viagens para snapshot transacional e cliente Directions compartilhado: uma consulta manual, janela pendente oficial até 24 destinos, origem selecionada pelo servidor, sem fallback direto. Confere snapshot antes/depois e mantém chamadas de excursão separadas. A projeção web usa apenas a primeira perna confirmada, sem concluir parada, recálculo automático, ETA ou manobras automáticas. CI novo necessário; não declarar aprovado antes do resultado. 
## Pacotes planejados (não criar stubs vazios)
core/types: contratos de identidade/capacidades, DTOs; api/auth: transporte, validação e sessão injetáveis; tracking: filtros e publicação; operations: snapshot, presença, estado operacional; notifications: contratos e preferências; design-system: tokens; utils: data/id e funções puras. Maps e navigation são os únicos pacotes de runtime criados agora. Workspaces só após teste de instalação, Metro e arquivo EAS; Next root/tracing explícitos, futura migração Vercel precisa incluir arquivos externos à raiz apps/web. Nenhum serviço/infra criado. 
## Evidências CI
Revisão 06f6a699: [run 49196186269](https://github.com/pethersonzada/bevans-frontend/actions/runs/49196186269), 775 Android, 163 web, 45 Playwright, 6 contratos, 17 verificador APK, 1 PostgreSQL; TypeScript, Metro Android bundle, ESLint e Next aprovados. Revisões posteriores precisam de checks próprios. Novo cenário browser de GPS sintético e matriz UTC/Recife incluídos; não tratar como aprovado antes da conclusão.

## Segurança e validação
BEV-AUD-001 / backend #103 permanece independente; isolamento de homologação não confirmado. Não usar tokens/contas reais. Tests sintéticos não provam comportamento de GPS físico, PiP, notificação ou consumo real. Não fazer merge nem publicar. PR #139 deve permanecer compatível; pipeline frontend usa harness real e backend fixado. 
## Inventário estrutural da baseline
### Telas Android

- `(auth)/_layout.tsx`
- `(auth)/cadastro.tsx`
- `(auth)/login.tsx`
- `(tabs)/_layout.tsx`
- `(tabs)/excursoes.tsx`
- `(tabs)/home.tsx`
- `(tabs)/perfil.tsx`
- `(tabs)/rotas.tsx`
- `_layout.tsx`
- `cadastro-endereco.tsx`
- `cadastro-turma.tsx`
- `coleta-privada.tsx`
- `configuracoes-notificacoes.tsx`
- `configuracoes-turma.tsx`
- `contato-comercial.tsx`
- `controle-viagem.tsx`
- `detalhe-rota.tsx`
- `editar-endereco.tsx`
- `editar-excursao.tsx`
- `editar-rota-publica.tsx`
- `editar-turma.tsx`
- `entrar-turma.tsx`
- `gerenciar-enderecos.tsx`
- `home-motorista.tsx`
- `home-passageiro.tsx`
- `index.tsx`
- `mapa.tsx`
- `notificacoes.tsx`
- `rotas-publicas.tsx`
- `selecionar-rota-mapa.tsx`
- `solicitacoes.tsx`

### Serviços Android

- `aberturaPush.ts`
- `alteracaoViagem.ts`
- `amostrasSegundoPlano.ts`
- `aparencia.ts`
- `asyncOperation.ts`
- `buscaCatalogo.ts`
- `cadastroTurma.ts`
- `cameraNavegacao.ts`
- `catalogo.ts`
- `coletaPrivada.ts`
- `conclusaoParada.ts`
- `conta.ts`
- `contatoMotorista.ts`
- `convitePassageiro.ts`
- `convitesCompartilhamento.ts`
- `dataOperacao.ts`
- `deslizeConfirmacao.ts`
- `diagnosticoNavegacao.ts`
- `direcoesNavegacao.ts`
- `economiaDirecoes.ts`
- `edicaoRotaPublica.ts`
- `edicaoTurma.ts`
- `embarques.ts`
- `enderecoReversoExcursao.ts`
- `enderecoSearch.ts`
- `excursaoFormulario.ts`
- `excursaoValidacao.ts`
- `excursoes.ts`
- `geometriaNavegacao.ts`
- `gpsSegundoPlano.ts`
- `inicioExcursao.ts`
- `inicioRotaPublica.ts`
- `itinerarioRotaPublica.ts`
- `lembretesLocais.ts`
- `location.ts`
- `mapaExcursao.ts`
- `motorNavegacao.ts`
- `motoristaHome.ts`
- `movimentoVisual.ts`
- `navegacaoCompacta.ts`
- `navigationLocation.ts`
- `notificacoes.ts`
- `operacoes.ts`
- `ordemRoteiro.ts`
- `paginaConvite.ts`
- `passageiroHome.ts`
- `pedidoPublico.ts`
- `permissoesHome.ts`
- `pipNativo.ts`
- `planejamentoLembretes.ts`
- `polling.ts`
- `preferenciasCatalogo.ts`
- `presencaPassageiro.ts`
- `projecaoGpsDegradado.ts`
- `push.ts`
- `radarEventos.ts`
- `radarVisual.ts`
- `rastreamento.ts`
- `refreshTask.ts`
- `rotasPublicas.ts`
- `roteiroNavegacao.ts`
- `roteiroOperacional.ts`
- `sessaoNavegacao.ts`
- `session.ts`
- `solicitacoes.ts`
- `telemetria.ts`
- `turmaSearch.ts`
- `turmas.ts`
- `viagens.ts`

### Contextos Android

- `AppAlertContext.tsx`
- `AuthContext.tsx`
- `SessaoNavegacaoContext.tsx`
- `SessaoNavegacaoMotor.tsx`
- `ThemeContext.tsx`

### Hooks Android

- `useCompartilhamentoGps.ts`
- `useFocusedPolling.ts`
- `useHomeRefresh.ts`
- `useNotificacoesRevision.ts`
- `useRemoteResource.ts`
- `useThemeRevision.ts`

### Tipos Android

- `presenca.ts`
- `rotaPublica.ts`
- `turma.ts`

### Componentes Android

- `AberturaPush.tsx`
- `AppModal.tsx`
- `AsyncState.tsx`
- `AtalhoNotificacoes.tsx`
- `AtalhosTurma.tsx`
- `CatalogoRotas.tsx`
- `ContatoProtegido.tsx`
- `EditorOrdemRoteiro.tsx`
- `EnderecoMapaPicker.tsx`
- `EnderecoSearchInput.tsx`
- `ExcursaoActionContext.ts`
- `FormFeedback.tsx`
- `FormLogin.tsx`
- `GestaoExcursao.tsx`
- `HeaderHome.tsx`
- `LembretesHome.tsx`
- `LogoutConfirmation.tsx`
- `MapMarker.tsx`
- `MapaPreviaPublica.tsx`
- `OnboardingPermissoes.tsx`
- `PedidosNaCentral.tsx`
- `PedidosRota.tsx`
- `PontoFormulario.tsx`
- `PreferenciaAparencia.tsx`
- `PreferenciaPush.tsx`
- `RastreamentoViagem.tsx`
- `SeletorDataHora.tsx`
- `SeletorDataOperacao.tsx`
- `banners/BannerRotaAtiva.tsx`
- `cards/CardTurmaPassageiro.tsx`
- `cards/CardsTurmasMotorista.tsx`
- `cards/CardsTurmasPassageiro.tsx`
- `excursoes/AcaoExcursao.tsx`
- `excursoes/AcessoPassageiro.tsx`
- `excursoes/ConvitesViagem.tsx`
- `excursoes/DataViagem.tsx`
- `excursoes/OperacaoExcursao.tsx`
- `excursoes/Planejamento.ts`
- `excursoes/PlanejarExcursao.tsx`
- `excursoes/RoteiroExecucaoExcursao.tsx`
- `excursoes/ViagemUI.tsx`
- `excursoes/VisaoGeralViagem.tsx`
- `excursoes/useNomesExcursao.ts`
- `mapa/CabecalhoMapa.tsx`
- `mapa/ControlesViagem.tsx`
- `mapa/DeslizarConfirmacao.tsx`
- `mapa/NavegacaoCompactaFlutuante.tsx`
- `mapa/PainelManobra.tsx`
- `motorista/AlteracoesViagemMotorista.tsx`
- `motorista/BotoesAcaoMotorista.tsx`
- `motorista/ConfirmadosAvatares.tsx`
- `motorista/HeaderMotorista.tsx`
- `motorista/ListaPassageirosAprovados.tsx`
- `motorista/PainelTurmaSelecionada.tsx`
- `passageiro/AlteracaoViagemAtiva.tsx`
- `passageiro/MapaRadarPassageiro.tsx`
- `passageiro/PresencaTurma.tsx`
- `passageiro/SeletorPresenca.tsx`
- `rotasPublicas/HoraRota.tsx`
- `rotasPublicas/MapaItinerario.tsx`
- `rotasPublicas/OperacaoRotaPublica.tsx`
- `rotasPublicas/PlanejarRotaPublica.tsx`
- `turmas/CadastroTurma.tsx`
- `turmas/EditarTurma.tsx`
- `ui/Primitives.tsx`

### Serviços Web

- `acesso-autenticado.mjs`
- `assistente-nativo.mjs`
- `assistente-verificacao.mjs`
- `bevans-api.mjs`
- `bevans-auth.mjs`
- `catalogo-rotas.mjs`
- `coleta-web.mjs`
- `conhecimento-bevans.mjs`
- `conta-web.mjs`
- `contact.mjs`
- `corpo-json.mjs`
- `deploy-readonly-web.mjs`
- `embarque-web.mjs`
- `evidencias-staging.mjs`
- `mapa-web.mjs`
- `notificacoes-web.mjs`
- `operacao-web.mjs`
- `painel-menu.mjs`
- `percurso-segmentado.mjs`
- `release-info.mjs`
- `roteiro-operacional-web.mjs`
- `seo-visibility.mjs`
- `sessao-web.mjs`
- `staging-url.mjs`

### Painel Web

- `AuthEntry.jsx`
- `ColetaExcursaoWeb.jsx`
- `ColetaPrivadaWeb.jsx`
- `ConfiguracoesWeb.jsx`
- `ContaWeb.jsx`
- `EmbarquePublicoWeb.jsx`
- `EnderecosWeb.jsx`
- `GestaoExcursaoWeb.jsx`
- `MapaWeb.jsx`
- `OperacoesWeb.jsx`
- `PainelNavegacao.jsx`
- `PlanejamentoEmbarquesWeb.jsx`
- `RotasEditorWeb.jsx`
- `ViagensWeb.jsx`
- `page.js`
- `painel.css`

### Componentes Web

- `AccessRoutes.js`
- `AssistenteFlutuante.jsx`
- `AuthShell.js`
- `ContactForm.js`
- `Experience.js`
- `Faq.js`
- `Features.js`
- `Footer.js`
- `Hero.js`
- `Navbar.js`
- `Pricing.js`
- `PrivacySection.js`
- `ProjectSection.js`
- `ThemeToggle.jsx`
- `assistente-flutuante.css`

### Testes Android

- `aderencia-visual-viaria.cjs`
- `alteracao-viagem.cjs`
- `alteracoes-presenca.cjs`
- `aparencia.cjs`
- `autenticacao-resiliente.cjs`
- `busca-catalogo.cjs`
- `cadastro-turma.cjs`
- `catalogo-cursor.cjs`
- `catalogo-passageiro.cjs`
- `ci-config.cjs`
- `coleta-privada-ui.cjs`
- `conclusao-paradas.cjs`
- `consistencia-gps-directions.cjs`
- `convite-passageiro.cjs`
- `convites-compartilhamento.cjs`
- `cooldown-bucket.cjs`
- `dependencias-fase3.cjs`
- `deslize-confirmacao.cjs`
- `directions-bearing-conservador.cjs`
- `directions-origem-requestid.cjs`
- `economia-mapbox.cjs`
- `edicao-turma.cjs`
- `episodio-recuperacao-integrada.cjs`
- `evolucao-navegacao.cjs`
- `excursao-enderecos.cjs`
- `excursao-planejamento.cjs`
- `excursao-usabilidade.cjs`
- `excursoes-mvp.cjs`
- `excursoes-operacao.cjs`
- `filtro-gps-privado.cjs`
- `frontend-regressions.cjs`
- `garagem-nao-conta.cjs`
- `gps-degradado.cjs`
- `gps-navegacao.cjs`
- `gps-segundo-plano.cjs`
- `gps-trilhas.cjs`
- `header-home.cjs`
- `helpers/assinatura-operacao-gps.cjs`
- `helpers/bancada-gps-degradado.cjs`
- `helpers/catalogo.cjs`
- `helpers/excursoes.cjs`
- `helpers/mapa.cjs`
- `helpers/medir-limite-recalculo.cjs`
- `helpers/medir-trilhas-gps.cjs`
- `helpers/rotasPublicas.cjs`
- `helpers/roteiro.cjs`
- `helpers/trilhas-gps.cjs`
- `helpers/ui.cjs`
- `inicio-excursao-mvp.cjs`
- `integracao-modulos.cjs`
- `layout-paisagem-visual.cjs`
- `mapa-excursao.cjs`
- `mapa-roteiro-operacional.cjs`
- `metadados-imagens.cjs`
- `movimento-visual-continuo.cjs`
- `navegacao-3d-gateway.cjs`
- `navegacao-compacta.cjs`
- `navegacao-soak.cjs`
- `notificacoes-mvp.cjs`
- `operacao-consulta.cjs`
- `operacao-encerrada.cjs`
- `orientacao-navegacao.cjs`
- `pedido-publico-recuperacao.cjs`
- `persistencia-segura.cjs`
- `preferencias-catalogo.cjs`
- `presenca-passageiro.cjs`
- `projecao-gps-degradado.cjs`
- `push-notificacoes.cjs`
- `radar-lembretes.cjs`
- `recalculo-imediato.cjs`
- `recuperacao-multiplas-falhas.cjs`
- `recuperacao-origem-retentativas.cjs`
- `recuperacao-resposta-gps.cjs`
- `recuperacao-transito-lento.cjs`
- `recursos-terminais.cjs`
- `resource-freshness.cjs`
- `rota-publica-planejamento.cjs`
- `rotas-publicas-mvp.cjs`
- `roteiro-navegacao.cjs`
- `rumo-visual-estavel.cjs`
- `seguranca-seletores-css.cjs`
- `separacao-modalidade.cjs`
- `sessao-navegacao.cjs`
- `telemetria-atraso.cjs`
- `troca-viagem.cjs`
- `usabilidade.cjs`
- `ux-navegacao.cjs`
- `van-navegacao.cjs`
- `watchdog-navegacao.cjs`

### Testes Web

- `assistente-flutuante.test.mjs`
- `assistente-nativo.test.mjs`
- `assistente-verificacao.test.mjs`
- `assistente.test.mjs`
- `bevans-api.test.mjs`
- `catalogo-rotas.test.mjs`
- `coleta-web.test.mjs`
- `conta-web.test.mjs`
- `contact.test.mjs`
- `contraste-dark.test.mjs`
- `convite-layout.test.mjs`
- `corpo-json.test.mjs`
- `deploy-readonly-web.test.mjs`
- `design-system.test.mjs`
- `embarque-web.test.mjs`
- `evidencias-staging.test.mjs`
- `home-produto.test.mjs`
- `mapa-web.test.mjs`
- `navigation.test.mjs`
- `notificacoes-web.test.mjs`
- `operacao-web.test.mjs`
- `painel-menu.test.mjs`
- `percurso-segmentado.test.mjs`
- `redesign-produto.test.mjs`
- `release-info.test.mjs`
- `roteiro-operacional-web.test.mjs`
- `security-dependencies.test.mjs`
- `seo-private-pages.test.mjs`
- `seo-visibility.test.mjs`
- `sessao-firebase.test.mjs`
- `staging-url.test.mjs`
- `status-e-identidade.test.mjs`
- `styles.test.mjs`
- `tema-global.test.mjs`
- `tipografia.test.mjs`
- `web-access.test.mjs`

### E2E Web

- `playwright.config.mjs`
- `smoke.spec.mjs`

### E2E real Web (não executado)

- `isolamento-api.spec.mjs`
- `jornadas.spec.mjs`
- `playwright.config.mjs`

## Incremento do gateway de viagens (PR #153)

- Compartilhados: roteiro, validação do snapshot, pedido e interpretação de Directions, economia de consultas, seleção de manobra e estimativa para a próxima parada.
- Web lê snapshot transacional, confere revisão e prefixo de conclusões, consulta somente o gateway autenticado para VIAGEM, revalida antes e depois da consulta, descarta resultados obsoletos e usa a primeira perna oficial. A origem vem da telemetria reconhecida pelo servidor; não há reenvio de coordenadas privadas nem fallback direto para Mapbox no modo VIAGEM. Excursões mantêm contrato separado.
- Recálculo recomendado pelo detector, sem disparo automático. Sem confirmação de parada, avanço autônomo da janela ou homologação física. A assinatura específica da UI Web permanece separada; API geral, autenticação, rastreamento, operações e design tokens ainda exigem paridade incremental.
- CORS: o transporte usa cache:no-store sem enviar cabeçalho Cache-Control fora da allowlist, preservando o Retry-After exposto pelo backend.
- Os carregadores VM legados passam a resolver imports TypeScript explícitos e os reexports reais. Nenhum teste removido ou convertido em mock da lógica compartilhada.
- PR #152 é o primeiro incremento. PR #153 é empilhado sobre #152 para revisar apenas o gateway, sem mudança na branch consolidada ou produção.

## Fase 5.1: seleção compartilhada da janela operacional (incremento experimental)

- Baseline: PR #153 HEAD `958e271e5e31df0cf14e4eecfa99fc2f633a11d5`, sobre #152 `fcdbac5372cc4cff4d37c20c0c69742c65dc0750`. CI anterior: [#152](https://github.com/pethersonzada/bevans-frontend/actions/runs/49196893990) e [#153](https://github.com/pethersonzada/bevans-frontend/actions/runs/49197769358), seis jobs success em cada; revisões formais ainda ausentes. Nenhum merge autorizado por esta evidência isolada.
- `packages/navigation/roteiro.ts`: seletor puro de até 24 destinos, sem mutar a fila nem deduplicar coordenadas. Consumidores reais: Android `SessaoNavegacaoMotor.tsx` via reexport e WebApp `gateway-web.mjs`. O Web deixa de rejeitar roteiros extensos e informa quantos destinos ainda aguardam conclusões oficiais; a próxima consulta manual usa o prefixo do snapshot atualizado.
- Testes sintéticos: 1, 24, 25, 50 e 125 destinos, coincidências no seletor, prefixo de conclusões, falha por revisão na janela seguinte e roteiro encerrado. Nenhum dado real. Execuções do novo HEAD devem ser consultadas antes de aprovar.
- Limite desta entrega: não existe ainda um orquestrador de sessão comum, transição automática da Web, confirmação operacional Web, recálculo automático, tracking/API/auth comuns, nem validação do arquivo EAS. Não confundir as janelas testadas com homologação física. Sem mudança de backend ou produção e sem atribuir o SHA deste incremento a APKs anteriores.

## Fase 5.2: integração e progressão operacional contínua (14/12/2026)

- Integração autorizada, somente em `integracao/monorepo-frontend`: [#152](https://github.com/pethersonzada/bevans-frontend/pull/152) merge commit `54c646dcd0572695537c436aec0619abf9e3594e`; [#153](https://github.com/pethersonzada/bevans-frontend/pull/153) `4b29e71c7af28b346994b0da150a8a6c91e4f25d`; [#154](https://github.com/pethersonzada/bevans-frontend/pull/154) `ca7ce623cdeb8dbe7c9ee673d203c363ae8fdc2d`. HEAD consolidado sem diferenças de arquivos em relação ao HEAD auditado do #154; ancestralidade preservada. Bases redirecionadas e diffs de 22/8 arquivos conferidos. PR #151 continua draft contra main `f2c9d002bfa05d1e08924a89c67c11fc8f1152da`.
- Evidências anteriores: [CI #152](https://github.com/pethersonzada/bevans-frontend/actions/runs/49196893990), [CI #153](https://github.com/pethersonzada/bevans-frontend/actions/runs/49197769358), [CI #154](https://github.com/pethersonzada/bevans-frontend/actions/runs/49206004197), seis jobs aprovados em cada. BEV-AUD-005 informou 775 Android, 172 Web, 47 Playwright, 14 contratos, 34 verificações APK e 1 PostgreSQL (1043 execuções). Revisão técnica por inspeção de diffs e código, sem registrar aprovação humana independente. GitHub aceitou os merges, sem bloqueio administrativo. Backend #139/#103 não alterados.
- Núcleo operacional incremental: `reconciliarFilaDirecoes` e `seloConsultaOperacional` em `packages/navigation/roteiro.ts`, `fixRoteavel` em `packages/navigation/index.ts`. Consumidores reais Android (`SessaoNavegacaoMotor.tsx`, reexports originais) e Web (`gateway-web.mjs`, `orientacao-web.mjs`, `ViagensWeb.jsx`). Seletor de janela anterior preservado. O motor Android mantém o ciclo nativo, watchdog, política de recuperação e publicação existentes.
- Web: com compartilhamento GPS na aba visível, lê status e snapshot a cada 5s, reaproveita a geometria se sufixo oficial e perna forem compatíveis, avança manobra/ETA e consulta nova janela de até 24 somente se necessária. Desvio e recuperação usam os detectores do núcleo, fix validado pelo motor e publicação recente reconhecida pela API. Revalida snapshot, execução e origem física antes de publicar a resposta. Consultas serializadas, cooldown/orçamento compartilhados, requestId imutável na retentativa de rede, cancelamento de consulta na perda de fix/visibilidade/contexto. Não confirma paradas por GPS, não usa fallback direto para VIAGEM e não executa em background.
- Testes acrescentados: sufixo, identidade, GPS, reuso de geometria, retentativa, resposta tardia, perna seguinte, e2e sintéticos com relógio virtual para 25/50/125 destinos, desvio, perda de GPS, revisão, orçamento e encerramento. Resultados dependem do CI do novo HEAD; não atribuir aprovação dos workflows anteriores ao incremento.
- Empacotamento: novo job isolado usa `eas-cli@24.8.0` e o gerador local real `makeProjectTarballAsync` com GitClient e configuração do monorepo, sem autenticação/upload/compilação. Compara bytes dos arquivos versionados necessários e exclui arquivos sensíveis, descarta o tarball. API interna fixada na versão; falha explícita se indisponível. O resultado não comprova Gradle, instalação ou assinatura. `build:inspect` oficial exige login; não utilizar credenciais de produção. Nenhum APK novo atribuído ao SHA. Referência: https://docs.expo.dev/build-reference/easignore/.
- Limites: esta extração centraliza reconciliação, selo e validade física, mas ainda não substitui integralmente os estados de sessão do hook nativo e do adaptador React Web por uma única máquina de estados. Confirmação manual de parada/embarque Web, migração integral da política de recuperação/watchdog/episódios, ensaios e2e de troca de conta e resposta concorrente durante confirmação, homologação física e compilação nativa seguem pendentes. Tracking/API/auth e excursões ficam fora deste incremento, conforme prioridade. Sem deployment, alteração da main ou credenciais.

### Fechamento técnico do #155 (BEV-IMP-006)
- Workflow 49283623879: sete jobs aprovados no HEAD `c418a839e7633e6a46eece2f50aba5c4dad05b5d`; 1.055 execuções segundo BEV-AUD-006. Revisão encontrou divergência de CLI EAS (24.8.0 vs 27.11.0), falta de revalidação do status no traçado manual, reinício da política de recálculo ao recriar o efeito e sobreposição potencial na leitura de localização. Correções no próprio #155; novo HEAD exige CI próprio.
- Android usa polling de operação a cada 10s com intervalo após término; Web mantém ciclo operacional de 5s serializado pelo AbortController e consulta de localização de 10s agora sem sobreposição, com cancelamento. Mantido 5s para latência de conclusão em primeiro plano; não confundir com frequência de Directions, limitada pelo bucket e cooldown. Política de recálculo permanece por escopo em memória; leitura, envio GPS e resposta Directions são canceláveis. Traçado manual revalida status antes/depois. Testes browser adicionais: conclusão, encerramento e troca de conta durante Directions em trânsito. EAS alinhado à CLI real 27.11.0, sem login/build remoto.
- A aprovação do novo HEAD e o merge dependem dos checks. Nenhuma aprovação independente registrada. Não usar dados reais, alterar main, credenciais ou versionCode.

## BEV-IMP-006: serviços compartilhados

- #155 integrado por merge commit `3056e1603a2176f20ef46cf7bafc4c5f54e09020`, após aprovação de sete jobs do [workflow 49287458618](https://github.com/pethersonzada/bevans-frontend/actions/runs/49287458618) no HEAD `6c4e5dfd2af82ddc72f182a68d354d5a571902c9`. Playwright: 54 aprovados, inclusive conclusão oficial, encerramento e troca de conta durante resposta Directions. EAS CLI 27.11.0, idêntica ao build preview: 11 arquivos e 24.198.225 bytes no tarball local; sem autenticação, upload ou Gradle. Sem aprovação humana fictícia; GitHub aceitou o merge autorizado. #151 permanece draft contra main `f2c9d002bfa05d1e08924a89c67c11fc8f1152da`.
- Base backend auditada `69ecc7d7acf7f79beaa1e398d31a5d3325171c58`; #139 e #103 preservados. DTOs e enums consultados: PerfilUsuarioDTO, PaginaDTO, PosicaoRequest/DTO/ExcursaoDTO, OperacaoDTO, EmbarqueDTO, ExcursaoDTO, ExecucaoExcursaoDTO, RotaPublicaDTO, PassageiroRotaDTO, TipoOperacao, EstadoOperacional, StatusEmbarque, EstadoExcursao, EstadoExecucaoExcursao, ModoColetaExcursao, modelos Usuario/Turma e controllers Rota/Posicao. Nenhum endpoint novo.
- `packages/types`: tipos estáticos separados de guardas runtime; consumidores Android catálogo, turma, presença, operações e viagens; Web API, operações e viagens. Identificadores seguros, paginação, estado da viagem e base do registro operacional compartilhados. Adaptadores mantêm validação específica de contexto e projeções legadas; perfil completo e DTOs de rota/excursão ainda exigem migração integral.
- `packages/api`: construção de URL sem traversal ou redirecionamento, Authorization por Headers, classificação de erro, materialização de Response e cancelamento/timeout com primeira causa e descarte de sucesso tardio. Android config/api e Web bevans-api/directions-transport consomem o transporte real; Fetcher injetável. Sem retry de mutação desconhecida. Política Android de geocoding read-only preservada; gateway conserva Retry-After. Adaptação de endpoint e decodificação JSON específicas permanecem onde necessárias.
- `packages/auth`: renovação single-flight, versão de token, classificação de 401 e limpeza do estado sensível extraídos do Android. Web acesso-autenticado/sessao-web consome o mesmo motor, com AbortController por geração, bloqueio de reabertura durante logout e descarte de resposta tardia. Firebase, SecureStore, revogação push e limpeza nativa permanecem nos adaptadores. Expiração definitiva/timeout e autorização dependem do backend. Não persistir tokens no pacote.
- `packages/tracking`: sender compartilhado, caminhos de localização, formato PosicaoRequest, validade temporal, precisão física, intervalo após resposta, duplicação e cancelamento por usuário/viagem. Android telemetria, rastreamento, viagens; Web mapa-web e ViagensWeb. Reutiliza o motor de navegação para rejeitar saltos e fixes inválidos; Web publica somente fix físico e jamais projeção. Sem fila offline ou promessa de background web. Task Expo nativa e SSE permanecem específicos; unificação integral das políticas de publicação nativa/background não comprovada.
- Testes compartilhados adicionais em packages/tests/services-shared.test.mjs, bancadas legadas carregam código TS real sem redução de cobertura. Gate EAS estendido aos quatro pacotes, versão 27.11.0. CI do novo incremento é requisito de aceitação; nenhum merge novo autorizado além do #155. Sem main, deploy, dados reais, credenciais, versionCode remoto, workspaces ou alterações de lockfile. Compilação nativa e homologação física não comprovadas.

### Revisões de CI do incremento #156

- [49289790864](https://github.com/pethersonzada/bevans-frontend/actions/runs/49289790864): falhas iniciais de inferência TS Android e teste estático que exigia duplicação literal; corrigidas sem suprimir checks.
- [49290077961](https://github.com/pethersonzada/bevans-frontend/actions/runs/49290077961): TS e pacotes compartilhados passaram; suíte Android identificou carregadores VM remanescentes, regressão de mensagem HTTP textual e cooldown fictício após cancelamento de observação GPS. Corrigidos carregadores para executar módulos reais, preservada mensagem textual curta e segura e retomada a semântica anterior de cancelamento. Novos testes cobrem reconexão sem reenvio de duplicatas, HTML e credenciais em erros. A aprovação exige workflow do HEAD final; resultados anteriores não o substituem.

## Fase 7: revisão de fechamento do #156
- Baseline BEV-AUD-007: HEAD 89d8f21266115dfefec9edd6b1a457ea51e64c32; [49290825155](https://github.com/pethersonzada/bevans-frontend/actions/runs/49290825155) sete jobs success, 1.070 execuções informadas pela auditoria. Backend main 69ecc7d7acf7f79beaa1e398d31a5d3325171c58, #139 e #103 preservados.
- BEV-API-001: revogação de push durante logout agora usa transporte comum, token previamente obtido, uma única tentativa, prazo 5s e geração original; não permite reabrir a sessão ou repetir DELETE. REST e SSE Android usam Expo fetch explícito, redirect:error e credentials:omit; resposta redirecionada também recusada. Inspeção do código Expo SDK 57 NativeRequest.kt confirmou desativação de followRedirects/followSslRedirects antes do newCall; teste confere a dependência instalada. Sem execução em aparelho/emulador, portanto não atribuir prova física ao teste de código e mocks.
- BEV-API-002: mesmo filtro de mensagens para texto/JSON; preserva mensagens úteis curtas e símbolos de protocolo, descarta HTML, padrões de credencial, JWT, e-mail, telefone, CPF, URL e campos privados explícitos. Não é garantia de anonimização de texto arbitrário. Não apresenta corpo, caminho ou outros campos brutos da resposta de erro. Testes sintéticos de regressão.
- BEV-AUTH-001: Response 401 Directions não acionava a renovação baseada em exceção. Adaptador autenticado agora detecta 401, classifica código, renova single-flight sem repetir POST, entrega o status original ao gateway se sessão vigente; invalidação/cancelamento descarta resposta. Testes do transporte com Response real sintética, incluindo troca de conta.
- BEV-TRACK-001: sender e serializadores REST de viagem/excursão exigem coordenadas físicas, precisão >0 e <=35m, timestamp com idade <5s e tolerância futura 1s, id de amostra válido. Mantidos motor de navegação, origem física, frequência, adaptadores Expo e browser, sem projeções ou fila offline. Velocidade opcional inválida omitida. Leitura remota continua com janela própria de 30s. Bancadas antigas fornecem metadados físicos em vez de simular publicação sem timestamp.
- [49296072030](https://github.com/pethersonzada/bevans-frontend/actions/runs/49296072030): seis jobs aprovados, Android encontrou regressão no carregador de mocks Expo SSE; preservada precedência do mock específico, e handshake SSE passou a usar a proteção HTTP comum sem materializar o stream. Novo HEAD deve ter CI completo antes do merge.


## Fase 7: primeiro incremento operacional após #156

Base consolidada: `5689518fb2b771598b6f2bf6e075a55d3d7be3dc`. Revisão #156: `af93720bea2c2490151ef8af7a90c35eb58fd067`, workflow [49297025820](https://github.com/pethersonzada/bevans-frontend/actions/runs/49297025820), sete jobs aprovados; merge restrito à branch de integração.

### Matriz semântica (inspeção de código, não homologação física)
| Domínio | Classificação | Evidência / diferença |
|---|---|---|
| Identidade, HTTP, sessão e GPS | Compartilhado em runtime | packages/types, api, auth, tracking; Expo e browser mantêm adaptadores. GPS background nativo e permissões não são equivalentes no browser. |
| Turmas: consultas, capacidade, convite e pontos | Compartilhado em runtime neste incremento | packages/operations/turmas; Android services/turmas.ts e Web AuthEntry/EnderecosWeb. Web ganha gestão de vagas, edição de dados e regeneração. Assistente Android de cadastro/edição completa com revisão e rascunho não equivale ao formulário web simples. |
| Passageiros: entrada, vínculo, aprovação/rejeição e remoção | Compartilhado em runtime neste incremento | packages/operations/passageiros; Android motoristaHome, solicitacoes e entrar-turma; Web gestão e solicitações. Backend mantém escopo por turma/conta. |
| Endereços: CRUD e coordenadas | Compartilhado em runtime neste incremento | packages/operations/enderecos; telas Android e EnderecosWeb. Busca e seletor de mapa específicos; favoritos por conta/turma ainda pendentes. |
| Coleta privada, rotas públicas e paradas | Parcialmente equivalente | Android coleta/rotas e Web ColetaPrivadaWeb, RotasEditorWeb, catálogo; não migrados para operations neste incremento. |
| Viagem, direção e presença | Parcialmente equivalente | Navegação e contratos já comuns; Android AlteracaoViagemAtiva e serviços de presença têm ações não expostas integralmente na Web. Encerramento web ainda precisa vincular a execução esperada. |
| Embarque, desembarque e operação | Parcialmente equivalente | Estados/versionamento em packages/types e contratos testados; telas e comandos ainda separados, sem nova migração. |
| Histórico de viagens concluídas | Não incorporado integralmente | Backend GET /turmas/{id}/historico?antes=; PR #149 contém implementação Android; falta migração compartilhada/UI. |
| Excursões | Parcialmente equivalente | Android e Web têm jornadas e gateway; não alterados neste incremento. |
| Notificações, GPS background, offline | Limitado pela plataforma | Expo/nativo e browser diferem; não simular equivalência. |

### PRs antigos (diferenças verificadas; mantidos abertos)
- #150: favoritos de presença armazenados por conta/turma no Android; útil, ainda não presente no fluxo atual. Não confundir favorito com confirmação de presença.
- #149: histórico paginado por cursor com 50 itens e 404 indistinguível para ausência de acesso/dados; backend já oferece endpoint, implementação compartilhada pendente.
- #80: UX direta da alteração de presença ativa; serviços Android atuais já cobrem operações, mas não toda a interface proposta nem o fluxo Web. Reaproveitar seletivamente.
- #48: encerramento na home com execução esperada; Android atual tem cancelamento conferido e fluxo de encerramento, Web ainda precisa conferir viagemId. Não encerrar PR sem comprovar equivalência semântica.

### Escopo e limites
Os factories recebem request/write do cliente autenticado existente; não criam tokens, não contornam autorização e não repetem mutações. Validações locais não substituem bloqueios/concorrência do servidor. A edição de dados verifica a leitura anterior e posterior; não há CAS de versão de turma no contrato atual. UI Web não replica ainda o rascunho persistido do cadastro Android. Nenhum endpoint novo, mudança de backend, main, credencial, infraestrutura, deployment ou APK. Testes adicionais em packages/tests/operations.test.mjs, executados pelo workflow sem credenciais em dois fusos. O incremento permanece em PR separado até revisão e autorização.


## Fase 7.2: rotas públicas e coleta privada (incremento independente)
Base consolidada: `5689518fb2b771598b6f2bf6e075a55d3d7be3dc`. Não depende do PR de turmas.

- Rotas públicas: `packages/operations/rotas` passa a servir Android `rotasPublicas.ts` e Web `RotasEditorWeb.jsx`. Tipos, filtragem de payload, leitura de rota autorizada, validação de coordenadas, ordem de paradas, publicação, disponibilidade, pontos excepcionais e prévia oficial. O Web mantém interface existente; o Android mantém assistente de planejamento e reconciliação após resposta incerta. Catálogo/pesquisa/favoritos e início público completo ainda não migrados; não confundir equivalência dos serviços com equivalência de todas as jornadas.
- Coleta privada: `packages/operations/coleta` unifica configuração IDA/VOLTA, versão, paradas confirmadas, escolha e planejamento. Consumidores: Android `services/coletaPrivada.ts` e Web `ColetaPrivadaWeb.jsx`/`coleta-web.mjs`. `ColetaPrivadaController.java` no backend 69ecc7d7 exige `versao` na remoção da escolha; Web anteriormente enviava DELETE sem esse parâmetro. Corrigido. Rejeita resposta de turma/sentido incorretos; descarta leitura Web obsoleta, serializa mutações. Atribuição de parada por motorista e remoção da escolha ainda não são oferecidas integralmente nas telas Android.
- O backend continua responsável por impedir alterações durante viagens, validar ownership e bloquear versões antigas. Nenhum novo endpoint nem reordenação de operação ativa por cliente. Planejamento não persiste configuração.
- Testes sintéticos em `packages/tests/rotas-coleta.test.mjs`; contexto EAS ampliado para os arquivos compartilhados. Limites: não há equivalência integral das interfaces de catálogo e assistentes, não há homologação física, e este incremento permanece separado da branch consolidada.


### Fase 7.3: viagens e confirmação de presença

O encerramento Web antes enviava apenas `turmaId`; o Android já exigia o identificador da execução. O serviço comum `packages/operations/viagens` vincula a mutação à viagem esperada, consulta o estado antes e depois, impede concorrência no mesmo serviço e não repete automaticamente o POST. A conclusão da ida privada pelo Web usa o contrato oficial de conclusão, sem fabricar motivo ou posição. O Android conserva a limpeza nativa de GPS após confirmação. `packages/operations/presenca` unifica a validação da confirmação, a escrita e a reconciliação da resposta perdida; ausência somente mediante DTO explícito. Consumidores: serviços Android `viagens`, `passageiroHome`, `presencaPassageiro` e `ViagensWeb`. Ainda faltam a jornada completa de alteração ativa, favoritos, histórico, cancelamento e substituição no Web. PR #48 e #80 não encerrados.

- Revisão: #159 original falhou em 3 testes Android; preservada a identidade de PresencaIndeterminadaError e corrigido o loader de separação de modalidades. Exige novo CI integral.


## Consolidação Fase 7 e atualizações
- #157 integrado via b465e45921968ca79110ef95c67fb6fd99a016f2; #158 reconciliado em 3eb5f5e3a6c4c254e12535c0e00c0b1b8c1e4396, CI 49305962784 7/7, merge 23a67d48b7fd9ea6b28f6ad8b76f950e36981f60; #159 corrigido em fb4a409a5a85290b77df8cc9d27fd727e75975db, CI 49306699598 7/7, merge b39d8c0056f1c811386b159ee93220aaa2f5edba. HEAD integrado: seis workflows 49307581861, 49307581860, 49307581879, 49307581763, 49307581911, 49307581863 concluídos com sucesso. EAS contexto verificado no HEAD equivalente de #159; sem compilação física. #151 permanece draft.
- Atualizações: núcleo packages/updates e controlador consumido no Android; aviso Web sem recarregar. Preparação de APK e assinatura de manifesto sem publicação. Limitações e procedimentos em docs/runbook-atualizacoes.md. Instalação nativa e OTA não habilitadas, preservando segurança durante viagens. Não confundir download verificado com instalação.


## BEV-AUD-008: continuidade independente
- #160 atualizador Android agora usa contrato de reserva operacional em backend #140 (não implantado), com verificação de navegação, GPS, PiP, sessão e mutações. Não confundir fixture Android com homologação de aparelho real ou paridade de instalação Web. A Web mantém apenas aviso de versão. Runbook registra limites do instalador Android e os gates de release sem publicação.
- #161: baseline 30468e264bc3f3efee1ea8a8129761da2e82716f, CI 49310903012 7/7, revisão independente confirma consumidores HistoricoTurma/PresencaTurma/SeletorPresenca Android e HistoricoWeb/FavoritosWeb em ViagensWeb. Escopo Web reforçado em 474c417ae868f7b93c4d782b47b0daa9389a0414. Favoritos locais por conta/turma, sem sincronização ou confirmação automática; histórico paginado apenas concluído. Preparar integração somente na branch experimental após aprovação e CI; preservar ambos os diffs de documentação e cobertura EAS na ordem de merge autorizada. #149/#150 permanecem abertos. #151 draft, nenhuma alteração em main.


### Histórico e favoritos (incremento posterior à consolidação)
Base b39d8c0056f1c811386b159ee93220aaa2f5edba. #149 e #150 reavaliados; não mesclados. Histórico GET /turmas/{id}/historico?antes=, backend 69ecc7d7, limite 50 em ordem de viagemId decrescente, 404 deliberadamente indistinguível. packages/operations/historico filtra projeção, paginação e erros, consumidores nas homes Android e em ViagensWeb. Favoritos packages/operations/enderecos/favoritos.ts com armazenamento injetado (AsyncStorage Android/localStorage Web), isolados por conta e turma; só IDs, descarta endereço não pertencente à lista atual e modo por paradas, não confirma presença automaticamente. Preferências locais não sincronizam entre dispositivos: não há contrato backend para isso. #149/#150 permanecem abertos até revisão e integração do substituto. Testes em packages/tests/history-favorites.test.mjs. Demais pendências: catálogo, alteração ativa, embarques e cancelamento/substituição; este incremento não promete paridade integral.


### Revisão de integração independente (#161)
- Base auditada b39d8c0056f1c811386b159ee93220aaa2f5edba; CI 49310903012 aprovado (7/7) no HEAD 30468e264bc3f3efee1ea8a8129761da2e82716f. Consumidores confirmados: HistoricoTurma nas homes motorista/passageiro, PresencaTurma/SeletorPresenca e HistoricoWeb/FavoritosWeb em ViagensWeb. Favoritos por conta/turma são locais; apenas selecionam endereço disponível, não confirmam presença. Histórico validado, paginado por cursor e sem exposição de outros dados. Chaves Web incluem UID, perfil, papel e turma para remontar estado na mudança de escopo.
- Manter #161 separado de #160. Preparar integração apenas em integracao/monorepo-frontend, mediante autorização, CI no HEAD e revisão dos diffs. Se #160 for integrado primeiro, reconciliar a união dos arquivos compartilhados exigidos por check-eas-archive.cjs e preservar ambas as entradas deste documento. Não fechar #149/#150 até integração e revisão funcional. Não integrar main (#151 draft).


## BEV-IMP-008.1: integração experimental
- #161 integrado via 1ca7e6a27e4d5e80fdbc360c977add6b01760a2b após CI 49341363954 8/8 no HEAD 97681e9de5323bbe79f6d40eae93196644edea7a; regressão Web de troca de turma com resposta histórica atrasada aprovada.
- #160 reconciliado por merge commit com a integração experimental, preservando ambas as coberturas EAS. Exigir CI integral no novo HEAD, incluindo reserva operacional no backend #140 exato. Distribuição real permanece desabilitada.


## Fase 8 — incrementos de paridade (BEV-IMP-008.1)
- #161 integrado via 1ca7e6a27e4d5e80fdbc360c977add6b01760a2b; histórico e favoritos locais compartilhados. #149/#150 ainda abertos.
- #162: notificações, contratos e preferências compartilhados, CI 8/8; draft. Push nativo preservado, destino autorizado e reconexão ainda pendentes.
- #163: excursões, serviços e validações compartilhados; draft. Primeiro CI 7/8; correção de loader e novo CI necessários. Não equivale a todas as jornadas de passageiros e execução.
- Alteração ativa: pacote comum de pedidos e aprovação, Android preserva interface, Web oferece consulta e ações por execução e impede confirmação direta durante viagem ativa. Candidato independente, exigir CI e revisão funcional.
- Pendências: catálogo completo, vagas, embarque/desembarque, ausência operacional, cancelamento/substituição de viagens, assistentes, histórico operacional completo e design system. GPS background/push não são equivalentes ao browser.
- Fase 9: consultar docs/fase9-integracao-definitiva.md. Sem alterações em main, release, deployment ou credenciais.


## Fechamento cumulativo da Fase 8
- #162, #163 e #164 integrados por merge após checks do candidato reconciliado. HEAD funcional: `ff40fb3e38aa220c6da9f2ac2d901514e2d3263d`.
- #160 reconciliado sobre esse HEAD; aprovação depende dos novos checks, não de resultados anteriores.

### Complementos funcionais
- Catálogo: validação dos filtros e mutações de favorito/vínculo compartilhadas; Web mantém paginação por página e Android por cursor. Campus e região expostos na Web; filtros exclusivos de cursor ainda são diferença de plataforma.

- Excursões do passageiro: listagem paginada e vínculo por X-Inscricao em Android/Web usando contrato autenticado existente. Operações individuais continuam no portal autorizado; vínculo não equivale a autorização para rastreamento ou acesso a dados do motorista.

- Cancelamento de viagem e substituição privada: consumidor Web e Android usam a mesma validação da execução, leitura oficial e bloqueio de duplicação; a substituição de rota pública permanece separada. Nenhum embarque automático.

- #160 integrado no experimental por merge `0f7a070a159b521c27f235d7d436f19d0b40d439`, com 12/12 checks no candidato e revalidação no merge. #165 reconciliado com todos os pacotes e gate EAS. Não liberar produção sem validação cumulativa e homologação física.

### BEV-AUD-012: transições de viagem
- A falha do teste de encerramento decorria da simulação de leitura indisponível somente após duas escritas. A bancada distingue falha após encerramento e após partida; assertions preservadas. Trava compartilhada por turma/sessão para encerramento, cancelamento, substituição e ida privada. Revalidação antes da nova partida, GPS somente após confirmação e proteção contra mudança de conta. Backend permanece autoridade para passageiros, concorrência entre dispositivos e modalidade. Gates no novo HEAD obrigatórios.

### BEV-IMP-008.2: fechamento e gateway de excursões
- #165 integrado no experimental em `24f40321ccde75dc32a0936a4bc54e80de7bb2b1`, 17/17 checks no merge (incluindo Kotlin e installer-fixture). Encerramento, cancelamento e substituição compartilham trava por turma/sessão; confirmações de embarque continuam explícitas. Histórico e favoritos consumidos pelas duas plataformas.
- Gateway de excursões backend #141, dependência de implantação autorizada. Consumidores Android e Web consultam somente endpoint de excursão, com selo do snapshot antes e depois, reutilizam parser de geometria/manobras, não recorrem a Directions direto. Janela inicial até 24 destinos, guia manual: progressão operacional e recálculo por excursão ainda não implementados; não equivalem à navegação ativa de viagem regular.
- Pendências de desenvolvimento: operações individuais autenticadas do passageiro vinculado (backend; portal autorizado existente), filtros exclusivos cursor, assistentes de cadastro e tokens visuais ainda divergentes. GPS em background e push nativo são limitações legítimas da plataforma Web. Homologação física, configuração de distribuição, publicação e migrações são gates da Fase 9, não defeitos de implementação. Segurança Maven #103 independente e sem merge.

## Fase 8 — revisão incremental 14/12/2026
- Excursões: #145 backend aprovado e integrado no experimental (7d60657); revisão, prefixo pendente oficial, janela de até 24 destinos e conclusão explícita. APIs de operação/histórico do passageiro vinculado usam o UID autenticado. #166 frontend implementa progresso, orientação, ETA, recálculo e cancelamento por contexto/GPS; CI novo e homologação física necessários.
- Atualização privada: #144 backend e #167 Android/workflow, manifesto assinado schema 2, canal por conta, Range autenticado, arquivos imutáveis, ativação atômica e sem fallback público. Não equivale a instalação real ou configuração da VM.
- Segurança Maven #143 integrada em #142; testes e OSV aprovados no candidato reconciliado c095ad3. Novos merges exigem revalidação. A matriz anterior é histórica; não presume paridade de cada tela, filtro, assistente e ação individual.

### Reconciliação de #166 e #167
As duas entradas anteriores são registros de etapas diferentes. A descrição original de #166 indica guia manual; a revisão posterior menciona progressão e recálculo. Validar consumidores e navegação ativa diretamente no código e nos testes cumulativos antes de considerar o requisito fechado. O merge experimental de #166 é 6209d6e702ae4c8679a2038127217883d736ac47; #167 necessita de CI no HEAD reconciliado.
