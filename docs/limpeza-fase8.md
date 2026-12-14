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
