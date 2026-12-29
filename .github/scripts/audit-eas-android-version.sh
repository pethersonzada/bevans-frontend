#!/usr/bin/env bash
set -euo pipefail
: "${EXPO_TOKEN:?EXPO_TOKEN não configurado}"
cd "$(dirname "$0")/../../apps/mobile"
output="$(CI=1 NO_COLOR=1 npx --yes eas-cli@latest build:version:get --platform android --profile production --non-interactive 2>&1)" || {
  if grep -Eqi 'Cannot find package|Cannot find module|ERR_MODULE_NOT_FOUND' <<< "$output"; then
    echo 'Erro: dependências da configuração Expo ausentes.' >&2
  elif grep -Eqi 'unauthorized|authentication|not authorized|invalid token|forbidden' <<< "$output"; then
    echo 'Erro: autenticação ou autorização do EXPO_TOKEN.' >&2
  elif grep -Eqi 'unknown flag|nonexistent flag|unknown option|Unexpected argument' <<< "$output"; then
    echo 'Erro: argumentos incompatíveis com a versão da CLI EAS.' >&2
  elif grep -Eqi 'network|timeout|ETIMEDOUT|ENOTFOUND|ECONN' <<< "$output"; then
    echo 'Erro: comunicação com o serviço Expo.' >&2
  else
    echo 'Erro: consulta EAS falhou; resposta integral mantida oculta.' >&2
  fi
  exit 1
}
# Não exibir a saída integral da CLI, que pode conter informações de conta.
codes="$(printf '%s\n' "$output" | sed -nE 's/.*(versionCode|Version code|version code)[^0-9]*([0-9]+).*/\2/p' | sort -u)"
code="$codes"
if [[ ! "$code" =~ ^[1-9][0-9]*$ ]]; then
  echo 'Não foi possível identificar o versionCode remoto com segurança. Nenhum valor foi presumido.' >&2
  exit 1
fi
printf 'EAS Android remote versionCode: %s\n' "$code"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then printf 'Expo EAS Android remoto: **versionCode %s**\n' "$code" >> "$GITHUB_STEP_SUMMARY"; fi
