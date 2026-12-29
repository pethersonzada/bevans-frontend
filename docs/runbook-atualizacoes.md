# BeVans | Runbook vigente de atualizações privadas — Fase 8

Estado pós-consolidação: código integrado na main em 15/12/2026, sem evidência de publicação privada ou homologação física nesta auditoria. A edição histórica anterior (GitHub Releases, schema 1, gates antigos e evidências cronológicas) está preservada no Git no commit 81398ac9032d958857edebadac406d6fb6238c78. Não seguir suas instruções de distribuição pública. A decisão vigente é [distribuição privada](distribuicao-privada-atualizacoes.md) e o runbook do backend em docs/runbook-atualizacoes.md.

## Canais
- Android: API HTTPS autenticada na VM existente, canais stable/experimental com grants explícitos, schema 2 e URLs relativas. Nenhum fallback a GitHub Releases. Schema 1 preservado apenas para leitura histórica offline; clientes instalados necessitam bootstrap privado autorizado.
- OTA JS/assets: desabilitado. Não contratar EAS Update nem usar OTA para mudança nativa.
- Web: Next.js apps/web, endpoint build-info no-store, banner sem recarregar durante operação. Implantação/rollback Vercel exclusivamente em etapa autorizada; preservar raiz, tracing e pacotes compartilhados.

## Identidade, contrato e transporte
Package com.bevans.app, certificado SHA-256 existente, versionCode crescente global e par ARM64/universal com mesma versão. Manifesto RSA-SHA256 destacado sobre bytes exatos, chave pública RSA SPKI >=2048 pinada no APK. Validar versão, runtimeId, proveniência, ABIs, bytes/hash e assinatura Android. Chave privada do manifesto não entra no APK nem VM. Não reutilizar codes, não downgrade. Android usa noBackupFilesDir, parcial vinculada à conta e hash, Range, reautorização antes de download/instalação, verificação integral e cancelamento. Revogação vale em novas requisições. A API pode recusar versão anterior após troca de current: reconsultar manifesto.

## Build criptografado e publicação privada pela Oracle

A compilação e a assinatura ocorrem exclusivamente no GitHub Actions. A Oracle apenas recebe o bundle criptografado, valida e distribui pelo atualizador privado. Não criar GitHub Releases. Não compilar na VM.

O workflow manual exige os campos comuns na ordem: confirmação PUBLICAR, canal (experimental por padrão), version_name e version_code. Os campos adicionais purpose, approved_sha e publish mantêm a autorização do candidato e do preparo. Escolha homologation para construir e testar; release para preparar o mesmo par já homologado. A opção publish não altera a distribuição na VM.

Preservar todas as aprovações independentes e os certificados existentes. A mudança de canal requer APK próprio e código global crescente. A etapa de promoção da VM permanece separada.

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


## Homologação criptografada pelo GitHub Actions
O workflow manual aceita purpose=homologation, channel=experimental, publish=false. Somente main protegida, SHA e code explicitamente autorizados, certificado instalado conferido, baseline Android ancestral e impacto real, code global superior ao ledger/EAS, LOCAL_ONLY e environment android-release-build com revisão independente e sem bypass. Não exige aprovação física prévia para esse build, não assina manifesto e não acessa chaves privadas do manifesto/transporte/SSH. Os jobs prepare/publish exigem purpose=release. O modo release continua exigindo SAFETY_APPROVED_SHA e backend de reserva aprovado, sem relaxar os três environments. Usar a mesma chave pública do manifesto real e a identidade Android original. Nenhuma variável/secret foi criada ou alterada por este commit.

Variáveis adicionais para homologação (provisionar somente após autorização): BEVANS_HOMOLOGATION_BUILD_ENABLED (default não habilitado), BEVANS_HOMOLOGATION_APPROVED_SHA, BEVANS_HOMOLOGATION_APPROVED_CODE, BEVANS_HOMOLOGATION_INSTALLED_CERT_SHA256, BEVANS_HOMOLOGATION_TRANSFER_PUBLIC_KEY (RSA pública de entrega, distinta da chave do transporte de release e do manifesto). Chave privada correspondente fica exclusivamente com operador, fora de GitHub/VM. Não usar a chave privada do manifesto para transporte. Artifacts homologation-signed-arm64/universal contêm apenas .enc e expiram em um dia. Descriptografar localmente com release-seal.mjs e conferir certificado/apk/hash/metadata e proveniência antes de instalar apenas no aparelho de teste. Não compartilhar APK nem desinstalar versão existente. Registrar o code de homologação no ledger, jamais reutilizar code para binário diferente; release posterior usa code superior. O SHA aprovado para segurança física não comprova identidade binária de rebuild: registrar hashes reais e testar a atualização experimental antes de stable. Não preencher aprovação física ficticiamente. Para a primeira publicação, depois de bootstrap físico, usar mesmo SHA de código aprovado se possível, code superior e baseline por canal ainda não distribuído. Stable só após atualização interna experimental comprovada e aprovação específica.

Mantenedor único: a política atual exige pessoa independente nos environments; o workflow não fabrica essa aprovação. Nomear revisor real e habilitar prevenção de autoaprovação. Se não houver, build local sob custódia da chave original pode ser uma alternativa de homologação após roteiro aprovado; publicação permanece bloqueada. Alternativa de política solo com aprovação humana explícita do próprio operador, main-only, sem bypass e autorização separada de publicação exige decisão expressa e PR próprio; não equivale a revisão independente e não foi aplicada.

Classificação: os workflows exclusivamente Web conhecidos (quality, browser, assistente, smoke, staging e jornadas Web) não contam como impacto Android; qualquer caminho novo/desconhecido continua conservador. Antes de selar qualquer APK real, conferir também recurso bevans_update_public_key dentro do APK, asset bevans-release.json, versão, proveniência e ausência de debug via SDK Android. Testes de política e sintaxe não substituem execução futura desse gate com APK assinado.


## Preparação criptografada do mesmo APK homologado
Modo homologation: main, canal (experimental ou stable) explicitamente aprovado em BEVANS_HOMOLOGATION_APPROVED_CHANNEL, code/SHA/certificado conferidos e publish=false; CI integral e environment build protegido. O mesmo par de APKs assinado é selado duas vezes, com chaves públicas distintas: homologation-signed-* para o operador e promotion-signed-* para o environment manifest. Nenhum APK aberto e nenhum acesso a segredos de manifesto/publicação no build. Ambos expiram em um dia; não promover artefato expirado. Registrar o code reservado e hashes no ledger, não reconstruir outro binário com aquele code. A homologação física do par é registrada pelo operador antes de autorizar promoção. Para o primeiro ciclo, reservar N para bootstrap e N+1 para experimental; manter uma instalação N em outro aparelho de teste (ou ambiente isolado adequado) para demonstrar a atualização interna, sem downgrade do aparelho que testou N+1.
Modo release: não compila nem assina APK novamente; CI e verificações do candidato, source run oficial completo e tentativa exata, artifacts criptografados de promoção existentes; environment manifest revalida certificado/identidade e exige os hashes dos APKs efetivamente homologados antes de assinar manifesto. Registrar BEVANS_RELEASE_APPROVED_ARTIFACTS como JSON {sha,channel,versionCode (número),versionName,runId (string),runAttempt (string),arm64Sha256,universalSha256}; os hashes são dos APKs em claro verificados localmente, não dos envelopes .enc. A aprovação final em BEVANS_RELEASE_PUBLISH_APPROVED_ARTIFACTS deve vincular o mesmo par, além das autorizações de SHA e ambiente já existentes. Verificar novamente no estágio privado da VM; nenhum fallback para rebuild. O versionCode de promoção é o do par exato reservado, superior ao highwater anterior de distribuição e EAS; não contar o próprio candidato reservado como uma versão anterior diferente. Qualquer outro binário requer novo code. O canal faz parte da identidade APK: stable precisa de par próprio homologado e code superior; não republicar um APK experimental como stable. Política de revisor independente, sem bypass, inalterada. Se main avançar ou o artifact expirar, não contornar a verificação de SHA/validade. Nenhuma variável, secret ou environment alterado nesta implementação.

## Recuperação do fluxo criptografado (Issue #214)

O workflow manual `bevans-update-release.yml` foi recuperado para **compilar e assinar no GitHub Actions** e gerar somente artefatos `.enc`. O job antigo `publish`, que abria os APKs no runner e os enviava por SSH, foi **removido**. Até a integração do publicador seguro na Oracle, a execução deve parar após o preparo criptografado. Não interpretar a conclusão do workflow como publicação.

O operador da VM pode obter o bundle **ainda criptografado** com o script `.github/scripts/oracle-fetch-encrypted.py`, utilizando um token GitHub com acesso de leitura a Actions. Exemplo, com o token injetado por meio seguro (nunca na linha de comando ou no repositório):

```bash
python3 .github/scripts/oracle-fetch-encrypted.py \
  --run-id RUN_ID_VALIDADO \
  --sha SHA_COMPLETO_APROVADO \
  --attempt TENTATIVA_APROVADA \
  --destination /var/lib/bevans/staging/RELEASE_ID/encrypted
```

O downloader exige workflow manual aprovado na main, SHA, tentativa, digest e conjunto fechado de seis arquivos .enc. Não encaminha o token GitHub para o host de download. Não publica nem modifica ponteiros. Usar diretório de staging privado (0700), fora da raiz HTTP.

A abertura autenticada na Oracle usa Python 3.10 com cryptography e os verificadores já existentes `/usr/local/sbin/bevans-publish-update`, `/usr/bin/apksigner` e `/usr/bin/aapt`. Não depende de Node nem compila APK. A chave privada de transporte e a aprovação exata ficam em arquivos privados, sem conteúdo em logs ou argumentos:

```bash
python3 .github/scripts/oracle-open-encrypted.py PUBLICAR \
  --source ORIGEM_CRIPTOGRAFADA \
  --destination DESTINO_PRIVADO_NOVO \
  --key-file CHAVE_PRIVADA_DE_TRANSPORTE \
  --approval-file JSON_APROVADO
```

O script valida criptografia autenticada, manifesto, proveniência, versão, hashes, pacote, assinatura Android e ABIs em streaming. Abre somente em staging privado e remove arquivos parciais se houver falha. O publicador instalado já possui verificação do bundle, trava, retenção, highwater, promoção e rollback; a etapa futura deve usar esse mecanismo local, nunca criar outro ponteiro sem suas proteções. A chamada ao publicador para ativar uma release exige autorização separada e não é realizada neste PR. A versão 1.0.4 permanece preservada.

A implementação Node `oracle-open-encrypted.mjs` permanece como alternativa de validação fora da VM com SDK compatível. Testes sintéticos Python e Node não substituem homologação do APK assinado real.

### Aprovação solo de homologação (autorizada pelo mantenedor em 29/12/2026)

Somente o job `build` de `purpose=homologation` utiliza `BEVANS_HOMOLOGATION_REVIEW_MODE=owner`. O environment `android-release-build` tem como revisor humano `pethersonzada`, bloqueia bypass administrativo e aceita apenas `main`. A aprovação é manual no GitHub; não configura publicação nem permite compilação na Oracle. O fluxo `purpose=release` continua exigindo revisão **independente** em todos os environments de release, sem reutilizar a aprovação solo. As variáveis de SHA, versão, certificado e habilitação da homologação devem ser conferidas contra o commit exato da main antes de iniciar o workflow; a autorização do modo de revisão não constitui aprovação automática de qualquer APK.
