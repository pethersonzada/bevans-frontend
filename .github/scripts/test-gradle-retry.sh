#!/usr/bin/env bash
set -euo pipefail
script="$(git rev-parse --show-toplevel)/.github/scripts/gradle-bevans-retry.sh"
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
cd "$d"
cat > gradlew <<'EOF'
#!/usr/bin/env bash
n=$(cat calls 2>/dev/null || echo 0);n=$((n+1));echo "$n" > calls
if [ "$MODE" = kotlin ]; then echo 'Kotlin compilation failed';exit 7;fi
if [ "$MODE" = always ] || [ "$n" -eq 1 ]; then
 echo "Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', version: '1.0.0'] was not found"
 exit 9
fi
printf '%s\n' "$*" | grep -q -- --refresh-dependencies
EOF
chmod +x gradlew
mkdir bin
printf '#!/bin/sh\nexit 0\n' > bin/curl;cp bin/curl bin/sleep;chmod +x bin/*
export PATH="$d/bin:$PATH"
export MODE=transient
bash "$script" :bevans-updates:compileDebugKotlin
test "$(cat calls)" = 2
rm calls
export MODE=kotlin
if bash "$script" :bevans-updates:compileDebugKotlin; then exit 1; else test "$?" = 7; fi
test "$(cat calls)" = 1
rm calls
export MODE=always
if bash "$script" :bevans-updates:compileDebugKotlin; then exit 1; else test "$?" = 9; fi
test "$(cat calls)" = 3
echo 'Retries preserve the exact Gradle task and fail on persistent/compilation errors.'
