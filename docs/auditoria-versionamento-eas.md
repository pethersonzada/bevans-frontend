# Auditoria somente leitura do versionCode remoto Android

Executar manualmente **Auditar versionCode remoto Android no Expo** na branch `main` em GitHub Actions. O job usa `EXPO_TOKEN` já configurado e consulta `eas build:version:get --platform android --profile production --non-interactive`. Não executa `build`, `version:set`, `version:sync` ou `autoIncrement`.

Consultar o resumo da execução para ler o `versionCode`. Confirmar que o valor pertence ao projeto Expo esperado antes de preencher `BEVANS_RELEASE_EAS_REMOTE_CODE`. O resultado do workflow não altera variáveis automaticamente. Se o valor for maior que 5, reavaliar a versão candidata e o ledger; não reutilizar código.

Nenhum workflow de auditoria autoriza compilação, homologação física ou publicação. A distribuição privada na Oracle continua sujeita a aprovação específica e preservação da versão 1.0.4.

## Diagnóstico

A execução inicial de 29/12/2026 falhou na CLI após os testes passarem. O projeto usa `dotenv` no `app.config.js`, portanto a rotina instala as dependências do lockfile antes da consulta. Erros da CLI são classificados em dependências, autenticação, argumentos e rede; a saída original permanece oculta para evitar vazamento de dados de conta. O comando de leitura e a credencial não foram alterados.

## Correção do contexto npm

O repositório contém um `package-lock.json` mínimo na raiz e um lockfile independente em `apps/mobile`. O comando `npm ci` executado na raiz não instala `dotenv` e demais dependências importadas por `apps/mobile/app.config.js`. A auditoria agora instala com `working-directory: apps/mobile`, confirma a resolução de `dotenv` e só depois consulta o EAS. O teste de shell também executa a partir de outra pasta para validar o caminho absoluto do aplicativo.
