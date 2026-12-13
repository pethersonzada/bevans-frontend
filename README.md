# BeVans frontend | consolidação experimental

Branch isolada: `integracao/monorepo-frontend`. Não publicar nem promover antes da homologação.

## Baselines imutáveis

- Android: `f2c9d002bfa05d1e08924a89c67c11fc8f1152da`
- WebApp: `7e3f97e8ccd4baef817a6fd186a0e3838ccb0149`
- API: `69ecc7d7acf7f79beaa1e398d31a5d3325171c58` (inalterada)

A migração por árvore Git preserva os dois históricos como ancestrais do merge e os snapshots integrais em apps/mobile e apps/web. Os workflows históricos permanecem também dentro dos snapshots como referência. Os workflows ativos estão na raiz.

## Instalação e execução

Node 22; npm com lockfiles separados. React 19.2.3 no Expo e 19.2.8 no Next. Não hoist até comprovar compatibilidade do Metro, Firebase e módulos nativos; pnpm e Turborepo não são necessários. Instalar com npm run ci:mobile e npm run ci:web. Executar os comandos originais no diretório de cada app. O root package.json apenas orquestra.

## Contratos e extrações

API móvel: apps/mobile/src/config/api.ts e src/services; web: apps/web/app/lib/bevans-api.mjs e módulos operacionais. Mapear tipos DTO com backend, identidade e erros (401, 403, cancelamento, timeout); depois extrair regras puras de presença, embarque, catálogo, notificações e tokens. Persistência Firebase, GPS, Mapbox e interfaces ficam específicos de plataforma. packages contém somente contratos comprovados, sem stubs de produção. Não alterar API nem política de autorização.

## Homologação e rollback

Validar snapshots e históricos; instalar dependências pelos locks; rodar testes mobile, arquitetura, TS, bundle, testes web, lint, build e smoke com mocks. Antes de assinar/publicar, comparar certificado SHA-256 com APK anterior, confirmar versionCode compatível e testar atualização sobre com.bevans.app instalado. Testar GPS físico com tela bloqueada, PiP, perda de sinal, recuperação offline e troca de conta; testar navegador desktop e celular. Jornadas reais exclusivamente com contas e dados descartáveis em staging.

Vercel: preservar projeto bevans-webapp, domínios e variáveis. Após autorização, vincular repositório consolidado e ajustar rootDirectory apps/web, npm ci e npm run build. Registrar o deployment anterior e validar rollback para ele. Não alterar Railway ou banco. Manter repositório web antigo e issues ativos. Backend possui workflow navigation-cross-repository que assume frontend na raiz: ajustar em mudança posterior autorizada antes do cutover.

Rollback pré-merge: abandonar branch, sem efeito em main. Pós-merge: manter release web anterior e reverter merge no frontend, sem reverter dados. APK: não desinstalar para contornar incompatibilidade; publicar correção assinada pelo mesmo certificado com versionCode maior, após homologação.

## Evidências e variantes

O merge inicial `50a23f16edd55252eaec507d6ec6b9e5eb4b48b9` contém as árvores originais byte a byte. A execução inicial é https://github.com/pethersonzada/bevans-frontend/actions/runs/49158752286. O APK anterior foi produzido com versionCode 1 e certificado SHA-256 `5d048d46ef4d3c205e94fbde64656192307f70f655f36bb704a8f602142006f8`. A validação da assinatura não equivale a instalar sobre um APK existente. A variante ARM64 reutiliza o verificador da branch melhorias/apk-arm64; o workflow permite universal e ARM64 e verifica pacote, ABIs e certificado. Não há upload para loja. As evidências Playwright usam dados fictícios em 1440x900 e 390x844. O smoke HTTP do deployment permanece manual até cutover; staging continua exigindo configuração e confirmação de dados descartáveis. Não copiar valores de segredos entre repositórios.
