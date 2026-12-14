# BeVans | Runbook de atualizações

Estado: implementação de preparação, sem publicação. Baseline operacional consolidada: `b39d8c0056f1c811386b159ee93220aaa2f5edba`. Não modificar main, Vercel, credenciais, EAS remoto ou tags. O repositório frontend é público, sem releases verificadas na consulta inicial. Nenhum novo APK foi compilado.

## Três canais distintos

1. APK Android: GitHub Releases, tag imutável `v<versionName>-<versionCode>`, canal stable somente. ARM64 preferencial quando ABI compatível, universal como alternativa. Mesmo package `com.bevans.app`, certificado SHA256 pinado (baseline do verificador APK), mesmo versionCode e versionName no par.
2. JS/assets OTA: não habilitado. SDK Expo 57, expo-updates não consta das dependências e não há runtimeVersion/updates.url. Free: 1.000 MAU, 100 GiB de banda, 20 GiB de armazenamento, 15 builds Android e 15 iOS/mês. Assinatura ponta a ponta hospedada exige Production/Enterprise. Fontes consultadas 14/12/2026: https://expo.dev/pricing e https://docs.expo.dev/eas-update/code-signing/. Não contratar plano. Uma futura avaliação de OTA exigiria assinatura independente, fingerprint incluindo monorepo, canais isolados e recuperação/rollback. Jamais usar OTA para mudança nativa. GitHub Releases continua principal.
3. Web: Next.js em apps/web com raiz Turbopack/output tracing no monorepo. Não mudar Vercel nesta etapa. Endpoint GET /api/build-info no-store e banner informativo sem recarregar página. A futura configuração Vercel deve usar Root Directory apps/web, incluir arquivos fora da raiz, Preview isolado e produção somente revisão aprovada. VERCEL_GIT_COMMIT_SHA embute SHA no bundle; após implantação autorizada comparar endpoint com commit e executar smoke. Rollback pelo deployment anterior aprovado, sem refresh durante operação.

## Contrato e assinatura

`packages/updates/index.ts`: schema 1, channel, packageName, versionName SemVer, versionCode inteiro positivo crescente, commitSha, releasedAt ISO UTC, runtimeId (SHA256 do fingerprint), minAndroidSdk, minInstalledVersionCode, certificateSha256, notes, artifacts (variant/abis/url/bytes/sha256). URL exata do repositório e tag. O manifesto é autenticado com assinatura RSA-SHA256 destacada `update-manifest.json.sig` (Base64, bytes UTF-8 exatos do arquivo). O APK é autenticado pelo digest do manifesto assinado e pela identidade da assinatura Android. Checksum sozinho não é autenticidade.

Chave pública DER SPKI RSA >=2048 compilada no módulo nativo pela variável **pública** BEVANS_UPDATE_PUBLIC_KEY_DER_BASE64. Chave privada fica fora do repositório, exclusivamente ambiente protegido futuro. Não gerar/substituir chaves de produção nesta fase. Ausência de chave desativa consulta. Não usar token GitHub no app. Rotação da chave exige nova versão confiável; se comprometida, suspender distribuição, corrigir e distribuir APK por canal conhecido. SHA256 do certificado de APK existente consta de .github/scripts/apk-evidence.py; não alterar a assinatura.

## Preparar futura release sem publicar

- Aprovação humana do SHA da main, todos os checks, homologação física do par e autorização explícita. Branch experimental, PR e o workflow android-release-pair (staging) não são fontes estáveis. Não promover artifacts antigos, não atribuir novo SHA.
- EAS appVersionSource remote; produção autoIncrement já existente. Antes de uma release autorizada, consultar versão remota sem mudar, planejar **uma** alocação crescente para ambos os APKs (não deixar a matriz incrementar duas vezes), conferir valor efetivo nos dois APKs. Esta fase não consultou a conta EAS autenticada nem alterou versão remota. VersionName atual no app.config é 1.0.0. Reservar uma futura mudança de versão legível, sem regressão.
- Construção nativa futura exige BEVANS_RELEASE_CHANNEL=stable, EXPO_PUBLIC_APP_ENV=production, BEVANS_BUILD_SHA (checkout exato), BEVANS_RUNTIME_ID (fingerprint calculado e auditado), chave pública. Plugin withReleaseIdentity embute assets/bevans-release.json antes da assinatura. Sem essas condições não se gera identidade estável. As variáveis não são credenciais, exceto a chave privada, que jamais integra o APK.
- Gerar os dois APKs assinados com certificado existente; não reutilizar APK de staging. Com Android SDK build-tools instalado e checkout do SHA aprovado, executar localmente ou em runner protegido:
  `node --experimental-strip-types .github/scripts/prepare-update-release.mjs <dir-apks> <dir-novo> <sha-aprovado> <ultimo-code> <code-remoto-conferido> <notas.md> <chave-privada-fora-do-repo.pem>`
  O script copia para preparação, verifica apksigner/aapt, pacote/certificado/ABIs/Mapbox, code remoto fornecido, metadados embutidos e fingerprint, rejeita debug/preview e code duplicado, assina manifesto, gera checksums e notas. Não envia nada. A proveniência do build deve ser auditada além dos metadados embutidos.
- Uma futura automação de publicação precisará de ambiente GitHub protegido com aprovação e permissão contents:write apenas no job de upload, conferir ausência de tag/release anterior e code monotônico, criar draft, subir as cinco saídas mais a assinatura destacada, comparar assets com hashes, publicar somente após autorização. **Não existe job de publicação habilitado neste PR**; o workflow update-release-dry-run tem contents:read e valida classificação/fixtures. Não executar gh release create nesta fase.

## Android e limites atuais

O serviço nativo Expo `BevansUpdates` lê versão, ABI, certificado instalado, consulta manifesto e assinatura por HTTPS com redirects restritos a GitHub/asset hosts, verifica assinatura com chave pinada, baixa para cache privado com progresso e cancelamento, testa espaço livre, tamanho, SHA256, packageName, versionCode, versionName, certificado e ABIs. O app usa consumidor real em perfil e monitor de foreground. O controlador rejeita resposta de conta anterior. Download manual, sem Wi-Fi automático nesta fase. Um download pronto pode ser descartado; não é instalação.

O gate `canInstall` exige foreground, estado oficial conhecido, nenhuma operação/GPS/escrita pendente, mesma sessão e consentimento. **A instalação permanece bloqueada**: ainda falta a trava transversal das mutações, prova de ausência de viagens/excursões e permissão/fluxo do instalador Android. Não declarar instalação segura ou preservar sessão por hipótese. Não foi adicionada REQUEST_INSTALL_PACKAGES nem instalação silenciosa; teste físico do módulo, APK upgrade com assinatura existente, permissão recusada, falta de espaço, falha de instalação e preservação de dados são gates obrigatórios futuros.

## Rollback

APK: não downgrade. Suspender distribuição defeituosa; produzir correção com versionCode maior, mesma assinatura, testando migração/persistência. Web: retornar ao deployment aprovado anterior via controle Vercel somente com autorização. OTA: desativada; rollback de embedded/atualização anterior é estratégia futura, não resultado testado. Nenhuma atualização reinicia app, navegação ou página nesta revisão.

## Validação e custo

Testes sintéticos do manifesto, chave RSA efêmera, integridade, compatibilidade, classificação, identidade de release e controlador; CI de Android/Metro/Web/Playwright/PostgreSQL e EAS local. O EAS tarball não compila Kotlin nem testa instalação. GitHub Releases admite assets abaixo de 2 GiB (https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). Custo adicional contratado R$ 0; nenhuma quota paga ou recurso novo contratado.
