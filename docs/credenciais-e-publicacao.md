# Credenciais, assinatura e publicação

Distribuição privada Oracle; nenhuma GitHub Release. Homologação e autorização do proprietário, versão crescente, manifesto, transporte, instalação e assinatura existentes.

## Padrão de nomes

Use `BEVANS_<FINALIDADE>` em GitHub Actions, maiúsculas e sublinhados. Segredos de autenticação, keystore privado, senhas e chaves privadas ficam em Secrets. Certificados públicos SHA-256 e configurações não sensíveis ficam em Variables quando o contrato do workflow permitir. O nome da variável interna de processo (por exemplo, EXPO_PUBLIC_API_URL ou KEYSTORE_B64) não é renomeado por conveniência.

## Migração aditiva

| Referência legada | Referência canônica |
| --- | --- |
| `secrets.BEVANS_RELEASE_ANDROID_KEYSTORE_BASE64` | `secrets.BEVANS_ANDROID_KEYSTORE_BASE64` |
| `secrets.BEVANS_RELEASE_ANDROID_STORE_PASSWORD` | `secrets.BEVANS_ANDROID_KEYSTORE_PASSWORD` |
| `secrets.BEVANS_RELEASE_ANDROID_KEY_ALIAS` | `secrets.BEVANS_ANDROID_KEY_ALIAS` |
| `secrets.BEVANS_RELEASE_ANDROID_KEY_PASSWORD` | `secrets.BEVANS_ANDROID_KEY_PASSWORD` |
| `secrets.GOOGLE_SERVICES_JSON` | `secrets.BEVANS_FIREBASE_GOOGLE_SERVICES_JSON` |
| `secrets.EXPO_PUBLIC_API_URL` | `secrets.BEVANS_API_URL` |
| `secrets.EXPO_PUBLIC_FIREBASE_API_KEY` | `secrets.BEVANS_FIREBASE_API_KEY` |
| `secrets.EXPO_PUBLIC_FIREBASE_APP_ID` | `secrets.BEVANS_FIREBASE_APP_ID` |
| `secrets.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | `secrets.BEVANS_FIREBASE_AUTH_DOMAIN` |
| `secrets.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | `secrets.BEVANS_FIREBASE_MESSAGING_SENDER_ID` |
| `secrets.EXPO_PUBLIC_FIREBASE_PROJECT_ID` | `secrets.BEVANS_FIREBASE_PROJECT_ID` |
| `secrets.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` | `secrets.BEVANS_FIREBASE_STORAGE_BUCKET` |
| `secrets.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` | `secrets.BEVANS_MAPBOX_ACCESS_TOKEN` |
| `secrets.RNMAPBOX_MAPS_DOWNLOAD_TOKEN` | `secrets.BEVANS_MAPBOX_DOWNLOAD_TOKEN` |
| `secrets.EXPO_TOKEN` | `secrets.BEVANS_EXPO_TOKEN` |

Durante a transição, o workflow seleciona a referência canônica não vazia e usa a legada como fallback. Cadastre os novos nomes no mesmo escopo da origem (repositório ou environment protegido); não mova secrets para um escopo mais amplo. Não remova nem revogue o nome antigo enquanto não houver backup testado e validação do fluxo novo. Nenhuma mudança no material criptográfico é necessária para renomear.

Referências ativas mantidas: `vars.BEVANS_RELEASE_VERSION_NAME`, `vars.BEVANS_RELEASE_VERSION_CODE`, `vars.BEVANS_UPDATE_PUBLIC_KEY_DER_BASE64`, `vars.BEVANS_HOMOLOGATION_APPROVED_SHA`, `vars.BEVANS_HOMOLOGATION_TRANSFER_PUBLIC_KEY`, `vars.BEVANS_RELEASE_TRANSFER_PUBLIC_KEY`, `vars.BEVANS_HOMOLOGATION_INSTALLED_CERT_SHA256`, `vars.BEVANS_HOMOLOGATION_REVIEW_MODE`, `vars.BEVANS_HOMOLOGATION_BUILD_ENABLED`, `vars.BEVANS_HOMOLOGATION_APPROVED_CODE`, `vars.BEVANS_HOMOLOGATION_APPROVED_CHANNEL`, `vars.BEVANS_RELEASE_APPROVED_ARTIFACTS`, `vars.BEVANS_RELEASE_APPROVED_SHA`, `vars.BEVANS_RELEASE_ENABLED`, `vars.BEVANS_RELEASE_LAST_STABLE_SHA`, `vars.BEVANS_RELEASE_LAST_EXPERIMENTAL_SHA`, `vars.BEVANS_RELEASE_BASELINE_CODE`, `vars.BEVANS_RELEASE_EAS_REMOTE_CODE`, `vars.BEVANS_RELEASE_LOCAL_ONLY`, `vars.BEVANS_INSTALL_SAFETY_APPROVED_SHA`, `vars.BEVANS_BACKEND_RESERVA_APPROVED_SHA`, `secrets.BEVANS_RELEASE_TRANSFER_PRIVATE_KEY`, `secrets.BEVANS_RELEASE_MANIFEST_PRIVATE_KEY`, `vars.BEVANS_RELEASE_NOTES`. Esta relação é a leitura do código revisado, não um inventário administrativo dos valores.

Nome do certificado público no cofre: `BEVANS_ANDROID_CERT_SHA256`. A variável BEVANS_HOMOLOGATION_INSTALLED_CERT_SHA256 continua obrigatória onde já era exigida. O novo pin público é complementar, não substitui o gate do aparelho.

## Backup e recuperação

Cofre local do proprietário: `Documents/Assinaturas/BeVans/bevans-frontend/`. Preservar o keystore original e seu alias, senha, certificado público, checksum e metadados de origem/escopo. Cifrar credenciais com o certificado de recuperação do proprietário; guardar a chave privada de recuperação e a senha separadamente. Não versionar ou imprimir valores; não executar exportação genérica de secrets; obter credenciais no provedor original ou cadastrar substitutas com menor privilégio quando não houver valor recuperável. Verificar a decifragem em ambiente independente antes de aposentar a credencial anterior. GitHub não disponibiliza valor plaintext das Actions secrets por API. Um inventário de nomes não é um backup dos valores.

## Publicação

Seguir o README, workflows ativos e gates do repositório. Não criar workflow de publicação alternativo sem justificativa, não usar artefato debug ou chave descartável como release, não contornar CI, pin, checksum, versionCode, aprovação ou restrição de canal. Registrar SHA aprovado, versão, código, certificado público, artefato, checks e destino. Nenhum token no histórico, no changelog, em issues ou logs.
