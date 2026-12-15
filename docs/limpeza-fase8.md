# Limpeza técnica da Fase 8 — frontend

Candidato baseado em a4404980a84724ea77900cbe5d05db6c9e13b1bb (PR #169). Integração somente após a dependência e CI.

Remoções:
- `apps/mobile/.github/workflows/android-preview.yml`
- `apps/mobile/.github/workflows/frontend.yml`
- `apps/web/.github/workflows/assistente-publico.yml`
- `apps/web/.github/workflows/browser-smoke.yml`
- `apps/web/.github/workflows/deploy-http-smoke.yml`
- `apps/web/.github/workflows/jornadas-reais-staging.yml`
- `apps/web/.github/workflows/quality.yml`
- `apps/web/.github/workflows/staging-readonly.yml`
- `apps/mobile/assets/images/seta-navegacao.png.bak`

Os oito workflows internos são cópias legadas dos workflows canônicos em .github/workflows na raiz; GitHub Actions não descobre workflows internos. Os equivalentes web-browser/web-quality substituem browser-smoke/quality. O teste ci-config.cjs que lia a cópia Android passa a verificar o arquivo real; teste adicional verifica os canônicos. A imagem .bak é cópia de edição, não referência de runtime conhecida. Os dois console.info de diagnóstico de planejamento de excursão foram removidos, preservando validação e transporte. Documentação de CI ajustada.

Validação anterior: CI 49398740877 success no candidato #169. Validação posterior obrigatória: arquitetura, tipos, unitários, browser smoke, build, contratos e auditoria npm. Preservados identificadores legados, portal por credencial, schema 1 até bootstrap, evidências históricas, migrations (backend), chaves públicas/certificado e lockfiles. Não declarar limpeza integral sem auditoria de referências e dependências restantes.

## Revisão de símbolos e dependências — 49402922535
- 712 arquivos rastreados, 631 textos examinados, sem duplicatas exatas. TypeScript noUnusedLocals/noUnusedParameters apontou 8 imports em 6 arquivos, removidos sem alteração de lógica. Arquivos: coleta-privada.tsx, contato-comercial.tsx, editar-excursao.tsx, PedidosRota.tsx, PreferenciaPush.tsx, PlanejarRotaPublica.tsx.
- Dependências removidas após ausência de referências literais inclusive configs/plugins e ausência de consumidores no grafo lock (dependencies/optional/peer/dev): @react-native-picker/picker, expo-image-picker, expo-linear-gradient, expo-local-authentication, lucide-react-native, react-native-shadow-2. Lock v3: removidas entradas diretas e duas folhas órfãs expo-image-loader, colord; override colord específico de shadow removido. Não atualizar versões remanescentes. Validar npm ci, bundle, EAS archive, prebuild Kotlin e fixture instalador antes da integração.
- Preservados Expo Router e seus peers, React DOM/web, CLI ngrok e outras dependências cuja ausência de import não prova inutilidade. AuthContext mantém @bevans:migracao:vanbora:v1 e @vanbora: para migração dos dados de instalações antigas; nome anterior não é identidade pública. Não apagar sem garantia de compatibilidade.

## Revisão semântica final — 49408831224
A triagem de todos os assets e módulos não encontrou módulos de runtime sem referência nominal; 38 controllers inventariados, nenhum endpoint eliminado apenas por ausência de chamadas literais (consumidores externos/instalações antigas). A busca de assets dinâmicos não encontrou carregadores na aplicação, apenas o próprio scanner. Removidos 18 assets locais mobile sem nenhuma referência textual em código, config, testes ou documentação, incluindo versões de marca descontinuadas, fontes nunca registradas e ícones substituídos pelo logo-app da configuração Expo. Histórico permanece acessível no Git. Total removido: 3328367 bytes rastreados.

- `apps/mobile/assets/fonts/DMSans-Bold.ttf` (56268 bytes)
- `apps/mobile/assets/fonts/Lato-Regular.ttf` (75152 bytes)
- `apps/mobile/assets/fonts/SpaceMono-Regular.ttf` (93252 bytes)
- `apps/mobile/assets/images/android-icon-foreground.png` (78796 bytes)
- `apps/mobile/assets/images/favicon.png` (1129 bytes)
- `apps/mobile/assets/images/old/facebook-icon.png` (16039 bytes)
- `apps/mobile/assets/images/old/google-icon.png` (20865 bytes)
- `apps/mobile/assets/images/old/logo-app-sem-fundo-sem-titulo-old.png` (6245 bytes)
- `apps/mobile/assets/images/old/logo-app-sem-fundo-sem-titulo.old.png` (713585 bytes)
- `apps/mobile/assets/images/old/logo-app-sem-fundo-sem-titulo_old1.png` (789813 bytes)
- `apps/mobile/assets/images/old/logo-app-sem-title-v4.jpeg` (75257 bytes)
- `apps/mobile/assets/images/old/logo-app-teste-v1.png` (206678 bytes)
- `apps/mobile/assets/images/old/logo-app_v1.png` (9447 bytes)
- `apps/mobile/assets/images/old/logo-app_v2.png` (1077123 bytes)
- `apps/mobile/assets/images/old/logo-app_v4.jpeg` (99119 bytes)
- `apps/mobile/assets/images/old/vetor-com-nome-tema-escuro-old.png` (6259 bytes)
- `apps/mobile/assets/images/old/vetor-tema-claro-old.png` (1863 bytes)
- `apps/mobile/assets/images/old/vetor-tema-escuro-old.png` (1477 bytes)

Preservados: imagens atuais e referências visuais de design, arquivos Web sob public/images/old (URLs históricas públicas sem telemetria de consumidores externos; não quebrar compatibilidade), módulos com referências nominais, exports/contratos externos e peers/auto-configuração. Nenhum workflow vigente adicional foi removido; registros históricos ausentes da árvore não são arquivos mortos da integração. Teste de referência antes/depois, Android, EAS archive, build e web obrigatórios. Não apagar histórico.
