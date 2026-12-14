#!/usr/bin/env bash
set -euo pipefail
script="$(git rev-parse --show-toplevel)/.github/scripts/gradle-bevans-retry.sh"
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
cd "$d"
cat > gradlew <<'EOF'
#!/usr/bin/env bash
n=$(cat calls 2>/dev/null || echo 0);n=$((n+1));echo "$n" > calls
printf '%s\n' "$*" >> args
if [ "$MODE" = kotlin ]; then echo 'Kotlin compilation failed';exit 7;fi
if [ "$MODE" = always ] || { [ "$MODE" = marker ] && [ "$n" -eq 1 ]; }; then
 echo "Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', version: '1.0.0'] was not found"
 exit 9
fi
if [ "$MODE" = rate ] && [ "$n" -eq 1 ]; then echo 'Received status code 429';exit 8;fi
if [ "$MODE" = marker ]; then printf '%s\n' "$*" | grep -q -- 'gradle-foojay-resolution.init.gradle';fi
EOF
chmod +x gradlew
mkdir bin
printf '#!/bin/sh\nexit 0\n' > bin/sleep;chmod +x bin/sleep
export PATH="$d/bin:$PATH"
export BEVANS_GRADLE_DIAGNOSTICS=0
export MODE=marker
bash "$script" :bevans-updates:compileDebugKotlin
test "$(cat calls)" = 2
test "$(grep -c ':bevans-updates:compileDebugKotlin' args)" = 2
! grep -q -- --refresh-dependencies args
rm calls args
export MODE=rate
bash "$script" :bevans-updates:compileDebugKotlin
test "$(cat calls)" = 2
! grep -q -- --init-script args
rm calls args
export MODE=kotlin
if bash "$script" :bevans-updates:compileDebugKotlin; then exit 1; else test "$?" = 7; fi
test "$(cat calls)" = 1
rm calls args
export MODE=always
if bash "$script" :bevans-updates:compileDebugKotlin; then exit 1; else test "$?" = 9; fi
test "$(cat calls)" = 2
echo 'Exact task and versions preserved; no forced cache refresh; persistent/compilation failures remain fatal.'
