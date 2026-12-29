#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/npx" <<'MOCK'
#!/usr/bin/env bash
if [[ "${MOCK_EAS_EXIT:-0}" != 0 ]]; then printf '%s\n' "${MOCK_EAS_RESPONSE:-Erro remoto}" >&2; exit "$MOCK_EAS_EXIT"; fi
printf '%s\n' "${MOCK_EAS_RESPONSE:-Android versionCode: 5}"
MOCK
chmod +x "$tmp/npx"
result="$(cd "$root" && PATH="$tmp:$PATH" EXPO_TOKEN=fake-for-test MOCK_EAS_RESPONSE='Android versionCode: 5' bash .github/scripts/audit-eas-android-version.sh)"
[[ "$result" == 'EAS Android remote versionCode: 5' ]]
if (cd "$root" && PATH="$tmp:$PATH" EXPO_TOKEN=fake-for-test MOCK_EAS_RESPONSE='No version available' bash .github/scripts/audit-eas-android-version.sh >/dev/null 2>&1); then
  echo 'Consulta sem versão foi aceita indevidamente' >&2; exit 1
fi
if (cd "$root" && PATH="$tmp:$PATH" EXPO_TOKEN=fake-for-test MOCK_EAS_RESPONSE=$'versionCode: 5\nversionCode: 6' bash .github/scripts/audit-eas-android-version.sh >/dev/null 2>&1); then
  echo 'Consulta com versões conflitantes foi aceita indevidamente' >&2; exit 1
fi
for pattern in 'Cannot find package dotenv' 'Unauthorized access' 'unknown flag: --profile' 'ETIMEDOUT'; do
  if (cd "$root" && PATH="$tmp:$PATH" EXPO_TOKEN=fake-for-test MOCK_EAS_EXIT=1 MOCK_EAS_RESPONSE="$pattern" bash .github/scripts/audit-eas-android-version.sh >/dev/null 2>&1); then
    echo 'Falha de CLI aceita indevidamente' >&2; exit 1
  fi
done
echo 'Auditoria EAS: casos de sucesso e ausência de versão validados.'
