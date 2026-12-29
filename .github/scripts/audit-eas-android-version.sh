#!/usr/bin/env bash
set -euo pipefail
: "${EXPO_TOKEN:?EXPO_TOKEN não configurado}"
cd apps/mobile
output="$(CI=1 NO_COLOR=1 npx --yes eas-cli@latest build:version:get --platform android --profile production --non-interactive 2>&1)" || { echo 'Falha na consulta autenticada ao Expo EAS. Verifique o token e o projeto.' >&2; exit 1; }
# Não exibir a saída integral da CLI, que pode conter informações de conta.
codes="$(printf '%s\n' "$output" | sed -nE 's/.*(versionCode|Version code|version code)[^0-9]*([0-9]+).*/\2/p' | sort -u)"
code="$codes"
if [[ ! "$code" =~ ^[1-9][0-9]*$ ]]; then
  echo 'Não foi possível identificar o versionCode remoto com segurança. Nenhum valor foi presumido.' >&2
  exit 1
fi
printf 'EAS Android remote versionCode: %s\n' "$code"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then printf 'Expo EAS Android remoto: **versionCode %s**\n' "$code" >> "$GITHUB_STEP_SUMMARY"; fi
