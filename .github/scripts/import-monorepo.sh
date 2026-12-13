#!/usr/bin/env bash
set -euo pipefail
mobile=f2c9d002bfa05d1e08924a89c67c11fc8f1152da
web=7e3f97e8ccd4baef817a6fd186a0e3838ccb0149
branch=integracao/monorepo-frontend
test "$(git branch --show-current)" = "$branch"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
git fetch --no-tags https://github.com/pethersonzada/bevans-webapp.git "$web"
test "$(git rev-parse FETCH_HEAD)" = "$web"
git merge-base --is-ancestor "$mobile" HEAD
# Preserve exact original trees, including assets, lockfiles, tests and licenses.
while IFS= read -r -d '' entry; do
  case "$entry" in .github|.gitignore|LICENSE|README.md|packages|package.json|package-lock.json) ;; *) git rm -r --cached -- "$entry" ;; esac
done < <(git ls-tree --name-only -z "$mobile")
# Original mobile package files must not remain at root; root has its own orchestrator.
git read-tree --prefix=apps/mobile/ "$mobile"
git read-tree --prefix=apps/web/ "$web"
tree=$(git write-tree)
test "$(git rev-parse "$tree:apps/mobile")" = "$(git rev-parse "$mobile^{tree}")"
test "$(git rev-parse "$tree:apps/web")" = "$(git rev-parse "$web^{tree}")"
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
merge=$(printf '%s\n' 'Consolida snapshots integrais de Android e WebApp com histórico Git' | git commit-tree "$tree" -p "$GITHUB_SHA" -p "$web")
git merge-base --is-ancestor "$mobile" "$merge"
git merge-base --is-ancestor "$web" "$merge"
git push origin "$merge:refs/heads/$branch"
printf 'sha=%s\n' "$merge" >> "$GITHUB_OUTPUT"
