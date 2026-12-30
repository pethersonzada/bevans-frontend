# Verificação da assinatura Android

Antes de homologar a versão 1.0.5, executar manualmente o workflow Verificar assinatura Android sem compilar (android-signing-preflight.yml) na branch principal.

O workflow valida os quatro secrets BEVANS_ANDROID_KEYSTORE_BASE64, BEVANS_ANDROID_KEY_ALIAS, BEVANS_ANDROID_KEYSTORE_PASSWORD e BEVANS_ANDROID_KEY_PASSWORD, e compara o SHA-256 do certificado exportado com BEVANS_HOMOLOGATION_INSTALLED_CERT_SHA256.

A verificação usa keytool -exportcert para conferir o certificado e keytool -certreq para verificar o acesso à chave privada com a senha configurada. Os arquivos temporários são removidos ao terminar. Nenhuma chave, senha, APK ou CSR é publicada como artefato.

Critério de liberação: o workflow deve terminar com sucesso antes de autorizar qualquer compilação Android. Se falhar, corrigir somente o secret indicado ou a identidade da chave, sem substituir a assinatura da versão instalada.

O workflow de homologação também repete a validação antes do npm ci e do Gradle. A verificação isolada não publica nem atualiza a versão 1.0.4 distribuída pela Oracle.

Para a migração de Secrets/Variables, consulte [o procedimento atualizado](credenciais-e-publicacao.md). Manter os valores e escopos originais; os nomes antigos permanecem fallback temporário.
