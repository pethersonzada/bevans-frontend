# Login Google Android, issue #193

## Configuração obrigatória

1. No Firebase `bevans-auth`, manter o provedor Google habilitado.
2. No Google Cloud/Firebase, cadastrar SHA-1 e SHA-256 da **chave que assina o APK efetivamente instalado** para o pacote `com.bevans.app`. Não confundir certificado debug, upload e release.
3. Definir `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` como o **OAuth client ID de tipo Web**, associado ao projeto Firebase. É identificador público, não client secret. Injetar no build, não codificar credenciais no repositório.
4. Gerar novo APK nativo: o APK 1.0.0 existente não contém o módulo Google Sign-In. Expo Go não substitui o build nativo.
5. Confirmar que o backend autoriza exclusivamente o UID do Firebase do token autenticado. **Nunca** associar perfis antigos pelo e-mail do Google. Para contas existentes, usar Perfil > Conta > Vincular Google. A operação exige a senha atual e vincula a credencial Google ao mesmo UID Firebase; credenciais vinculadas a outro UID são recusadas.

## Testes antes de liberar

- Conta Google com perfil e UID já associado: entrar, reiniciar aplicativo, restaurar sessão, sair.
- Conta Google sem perfil: impedir acesso e não deixar sessão residual.
- E-mail igual com UID distinto: impedir associação automática.
- Cancelar seletor de contas: permanecer no login sem erro.
- Sem Play Services, sem rede e OAuth não configurado: erro controlado.
- Troca de conta e logout: nenhuma sessão ou dado de usuário anterior.
- Regressão: login por senha, redefinição de senha, perfis motorista e passageiro.

Não fechar #193 até passar os testes num APK assinado e confirmar OAuth com certificado real.

O botão só é exibido no Android quando `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` estiver definido no build. A ausência dessa configuração mantém o login tradicional disponível.

## Pré-validação local do Firebase

Com `GOOGLE_SERVICES_JSON` apontando para o arquivo do projeto `bevans-auth` e `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` configurado, execute `node scripts/validar-google-oauth.cjs`. O comando verifica projeto, pacote Android e correspondência dos clientes OAuth sem imprimir identificadores. Também verifica a presença da dependência nativa e da configuração Expo. A assinatura do APK é verificada somente quando `BEVANS_VERIFY_APK` está definido.

### Verificação de assinatura

Opcionalmente, defina `BEVANS_VERIFY_APK` para executar `apksigner verify --print-certs` e comparar o SHA-1 do certificado assinado com o cliente OAuth Android no `google-services.json`. O APK `BeVans-1.0.0-arm64.apk` existente foi verificado com sucesso em 26/12/2026, mas **não inclui o novo login Google**. Repetir a verificação no APK reconstruído.

Conta Google autenticada sem perfil existente retorna erro controlado; o fluxo não cria perfil automaticamente. Para vincular uma conta existente, entre primeiro com senha e use a opção no perfil.

### Limites da validação

O arquivo `google-services.json` contém o SHA-1 do cliente OAuth Android, mas não comprova o cadastro do SHA-256 no console Firebase. Conferir SHA-256 separadamente no console antes da distribuição. O teste de assinatura do APK existente valida a chave atual, não a presença do módulo Google Sign-In na versão antiga.

O build Android deve receber `GOOGLE_SERVICES_JSON` e `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` no ambiente do processo que executa o prebuild/Gradle/Metro. Não copiar o arquivo Firebase nem inserir chaves privadas no Git.

### Proteção do build de release

Os workflows de release extraem o client ID Web do JSON Firebase e validam a configuração antes do prebuild. A ausência ou ambiguidade do cliente interrompe a compilação.
