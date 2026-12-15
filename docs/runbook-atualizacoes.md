# BeVans | Runbook vigente de atualizações privadas — Fase 8

Estado pós-consolidação: código integrado na main em 15/12/2026, sem evidência de publicação privada ou homologação física nesta auditoria. A edição histórica anterior (GitHub Releases, schema 1, gates antigos e evidências cronológicas) está preservada no Git no commit 81398ac9032d958857edebadac406d6fb6238c78. Não seguir suas instruções de distribuição pública. A decisão vigente é [distribuição privada](distribuicao-privada-atualizacoes.md) e o runbook do backend em docs/runbook-atualizacoes.md.

## Canais
- Android: API HTTPS autenticada na VM existente, canais stable/experimental com grants explícitos, schema 2 e URLs relativas. Nenhum fallback a GitHub Releases. Schema 1 preservado apenas para leitura histórica offline; clientes instalados necessitam bootstrap privado autorizado.
- OTA JS/assets: desabilitado. Não contratar EAS Update nem usar OTA para mudança nativa.
- Web: Next.js apps/web, endpoint build-info no-store, banner sem recarregar durante operação. Implantação/rollback Vercel exclusivamente em etapa autorizada; preservar raiz, tracing e pacotes compartilhados.

## Identidade, contrato e transporte
Package com.bevans.app, certificado SHA-256 existente, versionCode crescente global e par ARM64/universal com mesma versão. Manifesto RSA-SHA256 destacado sobre bytes exatos, chave pública RSA SPKI >=2048 pinada no APK. Validar versão, runtimeId, proveniência, ABIs, bytes/hash e assinatura Android. Chave privada do manifesto não entra no APK nem VM. Não reutilizar codes, não downgrade. Android usa noBackupFilesDir, parcial vinculada à conta e hash, Range, reautorização antes de download/instalação, verificação integral e cancelamento. Revogação vale em novas requisições. A API pode recusar versão anterior após troca de current: reconsultar manifesto.

## Build e publicação futura (não executar agora)
- Conferir baselines e SHA autorizado, todos os checks cumulativos, ambientes protegidos com aprovação independente, sem bypass/autoaprovação; se metadados não disponíveis, falhar fechado. stable somente main; experimental somente branch de integração prevista e aprovada nos environments. Não reutilizar uma branch antiga sem verificar ancestralidade e proteção.
- Registrar BEVANS_RELEASE_LAST_ANDROID_SHA a partir do ledger da última versão efetivamente entregue, com SHA completo ancestral do candidato. O pipeline recusa diff exclusivamente Web/documentação e valida o SHA de reserva contra a revisão fixada no contrato CI. Não inferir baseline a partir de HEAD Web. Para bootstrap sem proveniência comprovada, interromper e preparar homologação explícita; não inventar SHA.
- Conferir maior versionCode existente incluindo EAS, histórico e VM; não alterar EAS remoto. Local authority BEVANS_RELEASE_LOCAL_ONLY=true somente na etapa autorizada, impedir publicação concorrente de EAS. Não criar tags/releases como distribuição.
- BEVANS_RELEASE_ENABLED e BEVANS_RELEASE_PUBLISH_ENABLED false. Variáveis de SHA aprovado, segurança da instalação, backend reserva, code baseline/EAS, chave pública manifesto, chave pública transporte e host HTTPS dependem de aprovação. Ambientes android-release-build, android-release-manifest e android-release-publish; segredos separados para keystore Android, manifesto, transporte e SSH. Não provisionar/modificar agora.
- Workflow bevans-update-release.yml manual, publish=false por padrão. Compila par com Gradle local e identidade embutida antes da assinatura; valida apksigner/aapt, ABI, biblioteca, SHA, runtime e run/attempt. Artifacts intermediários AES-256-GCM e RSA-OAEP SHA256; nunca APK aberto. Prepare verifica novamente o par, assina manifesto, verifica bundle; publish exige nova aprovação e envia tar pelo SSH restrito com host key verificada. VM valida assinatura/hash, quota, versão e ponteiros. Smoke autenticado com token descartável sem log.
- Prévia android-preview.yml e android-release-pair.yml: apenas evidências de build sem APK aberto, não são canal de entrega. Para homologação física futura usar canal privado autorizado. Não reativar upload aberto.

## Segurança de instalação
Reserva backend com UUID idempotente, TTL 15 min do PostgreSQL, transações/advisory locks por conta; app falha fechado sem contrato. Barreira local de mutações e revalidação de operação, GPS, PiP, foreground, perfil e sessão antes de preparar/confirmar. PackageInstaller usa nonce/sessionId, consentimento explícito e prazo monotônico; perda de sessão/execução exige reconciliação e cancelamento comprovado ou expiração. Não encerrar operação, desligar GPS, forçar logout ou reiniciar app para permitir atualização.
Limite: AlarmManager e UI Android não garantem atomicidade com expiração/revogação do servidor após última autorização. Terceiros podem iniciar operações próprias. Homologação física deve provar comportamento em aparelho real antes de liberar. Fixture Android e testes PostgreSQL/contratos são evidências isoladas, não substituem homologação.

## Homologação física e bootstrap
- Somente após autorização: confirmar configuração da VM, grants, espaço e tráfego OCI; instalar versão de teste pela origem privada, com assinatura original e code maior.
- Verificar ARM64/universal, versão, ausência de downgrade, atualização por cima preservando sessão e dados, consentimento/recusa, retorno de Wi-Fi, falta de espaço, pausa/retomada, adulteração, revogação, troca de conta, operação ativa, expiração, morte de processo e recuperação.
- Clientes schema 1: entregar manualmente APK schema 2 por canal privado confiável, validar certificado/hash e identidade; não oferecer URL pública.
- Rollback: suspender distribuição, manter anterior no servidor, não reduzir highwater; cliente que instalou versão defeituosa precisa de correção com code maior e mesma assinatura. Web rollback só ao deployment aprovado.

## Evidência e restrições
Consultar docs/checkpoint-fase8.md do backend para SHAs e workflows atuais; evidências antigas permanecem no histórico e não validam código novo. Testes de Kotlin/fixture, reserva PostgreSQL, shared/Android/Web, dry-run, segurança e integridade no CI. Não executar release, APK real, deploy, migrations, serviços, VM, credenciais ou mudanças de visibilidade nesta fase. Nenhuma contratação.

## Bloqueios de ativação pós-cutover
A aprovação física do SHA é exigida antes do build de release. Caso não exista APK do SHA aprovado para teste, preparar por autorização separada um build de homologação com identidade original, transferência criptografada e sem publicação, em vez de preencher a aprovação ficticiamente. Os ambientes exigem revisor independente, sem autoaprovação/bypass. Confirmar segundo revisor real e permissão do plano. CI de reserva valida código e não comprova implantação da migration 039/flag na VM. Nenhuma flag deve ser alterada nesta auditoria.
