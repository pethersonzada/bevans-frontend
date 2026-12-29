# Auditoria somente leitura do versionCode remoto Android

Executar manualmente **Auditar versionCode remoto Android no Expo** na branch `main` em GitHub Actions. O job usa `EXPO_TOKEN` já configurado e consulta `eas build:version:get --platform android --profile production --non-interactive`. Não executa `build`, `version:set`, `version:sync` ou `autoIncrement`.

Consultar o resumo da execução para ler o `versionCode`. Confirmar que o valor pertence ao projeto Expo esperado antes de preencher `BEVANS_RELEASE_EAS_REMOTE_CODE`. O resultado do workflow não altera variáveis automaticamente. Se o valor for maior que 5, reavaliar a versão candidata e o ledger; não reutilizar código.

Nenhum workflow de auditoria autoriza compilação, homologação física ou publicação. A distribuição privada na Oracle continua sujeita a aprovação específica e preservação da versão 1.0.4.
