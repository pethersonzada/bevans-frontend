#!/usr/bin/env bash
# Retry only the observed Foojay 1.0.0 resolution failure, never a compilation/test failure.
set -euo pipefail
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
marker='https://plugins.gradle.org/m2/org/gradle/toolchains/foojay-resolver-convention/org.gradle.toolchains.foojay-resolver-convention.gradle.plugin/1.0.0/org.gradle.toolchains.foojay-resolver-convention.gradle.plugin-1.0.0.pom'
for attempt in 1 2 3; do
  extra=()
  if [ "$attempt" -gt 1 ]; then extra+=(--refresh-dependencies); fi
  set +e
  ./gradlew "$@" "${extra[@]}" 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  set -e
  if [ "$rc" -eq 0 ]; then exit 0; fi
  if [ "$attempt" -eq 3 ] || ! grep -q 'org.gradle.toolchains.foojay-resolver-convention' "$log" || ! grep -q '1.0.0' "$log" || ! grep -Eqi 'was not found|could not resolve plugin artifact|could not resolve.*foojay' "$log"; then exit "$rc"; fi
  printf 'Foojay 1.0.0 resolution failed (attempt %s); probing official Plugin Portal, retrying unchanged build.\n' "$attempt"
  curl --proto '=https' --proto-redir '=https' --location --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 2 --retry-all-errors --output /dev/null --write-out 'Plugin marker HTTP %{http_code}\n' "$marker" || true
  sleep $((attempt*5))
done
exit 1
