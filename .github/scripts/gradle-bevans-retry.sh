#!/usr/bin/env bash
# Reuse verified dependency caches. Only one retry, using the exact implementation when marker resolution fails.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
diagnose(){
  if [ "${BEVANS_GRADLE_DIAGNOSTICS:-0}" != 1 ]; then return; fi
  java -version
  for name in HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY http_proxy https_proxy all_proxy no_proxy GRADLE_OPTS JAVA_TOOL_OPTIONS; do
    if [ -n "${!name:-}" ]; then printf '%s configured (value redacted)\n' "$name"; fi
  done
  portal='https://plugins.gradle.org/m2'
  central='https://repo.maven.apache.org/maven2'
  marker='org/gradle/toolchains/foojay-resolver-convention/org.gradle.toolchains.foojay-resolver-convention.gradle.plugin/1.0.0/org.gradle.toolchains.foojay-resolver-convention.gradle.plugin-1.0.0.pom'
  impl='org/gradle/toolchains/foojay-resolver/1.0.0/foojay-resolver-1.0.0'
  probe(){ curl --proto '=https' --proto-redir '=https' --location --silent --show-error --connect-timeout 10 --max-time 25 --output /dev/null --write-out "$1 HTTP %{http_code}\n" "$2" || true; }
  probe marker "$portal/$marker"
  probe implementation-pom "$portal/$impl.pom"
  probe implementation-metadata "$portal/$impl.module"
  probe implementation-jar "$portal/$impl.jar"
  probe central-httpclient "$central/org/apache/httpcomponents/httpclient/4.5.14/httpclient-4.5.14.pom"
  probe central-jna "$central/net/java/dev/jna/jna-platform/5.6.0/jna-platform-5.6.0.pom"
}
extra=()
if [ "${BEVANS_GRADLE_DIAGNOSTICS:-0}" = 1 ]; then extra+=(--info --stacktrace); fi
for attempt in 1 2; do
  set +e
  ./gradlew "$@" "${extra[@]}" 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  set -e
  if [ "$rc" -eq 0 ]; then exit 0; fi
  if [ "$attempt" -eq 2 ]; then diagnose; exit "$rc"; fi
  if grep -q 'org.gradle.toolchains.foojay-resolver-convention' "$log" && grep -q '1.0.0' "$log" && grep -Eqi 'was not found|could not resolve plugin artifact|could not resolve.*foojay' "$log"; then
    echo 'Foojay marker resolution failed; preserving plugin and resolving its exact implementation.'
    diagnose
    extra+=(--init-script "$here/gradle-foojay-resolution.init.gradle")
  elif grep -Eqi 'Received status code 429|Too Many Requests' "$log"; then
    echo 'Repository rate limit; one bounded retry with dependency cache intact.'
    diagnose
  else exit "$rc"; fi
  sleep 20
done
exit 1
