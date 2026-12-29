#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/npx" <<'MOCK'
#!/usr/bin/env bash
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
echo 'Auditoria EAS: casos de sucesso e ausência de versão validados.'
