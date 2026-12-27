#!/usr/bin/env bash
# Gets a clone ready to work: `test` up to date, commits in Matias's name, dependencies of app/ and venta/ installed side by side.
# It leaves a clone with uncommitted changes on its branch. Usage: bash herramientas/prepare-clone.sh CLONE_FOLDER
set -euo pipefail; cd "${1:?folder of the clone}"
git remote get-url origin | grep -qi 'routero-app/routero' || { echo "not the Routero repo"; exit 1; }
git config user.name "Matias Velasquez"; git config user.email "352661053+VBonsai7@users.noreply.github.com"
if [ -z "$(git status --porcelain --untracked-files=no)" ]; then
  git config --get-all remote.origin.fetch | grep -q 'heads/\(\*\|test\):' || git config --add remote.origin.fetch '+refs/heads/test:refs/remotes/origin/test'
  git fetch -q origin +refs/heads/test:refs/remotes/origin/test
  git show-ref -q --verify refs/heads/test && git checkout -q test || git checkout -q -b test --track origin/test
  git merge -q --ff-only origin/test || echo "! local test has commits origin lacks: look before pulling"
else echo "! uncommitted changes: branch left as it is"; fi
npm ci --prefix app --workspaces=false >/tmp/routero-app-ci.log 2>&1 & a=$!
npm ci --prefix venta --workspaces=false >/tmp/routero-venta-ci.log 2>&1 & b=$!
wait $a || { tail -n 20 /tmp/routero-app-ci.log; exit 1; }; wait $b || { tail -n 20 /tmp/routero-venta-ci.log; exit 1; }
echo "ready: $(git rev-parse --abbrev-ref HEAD) $(git log -1 --format='%h %s')"; grep -n '^## ' docs/STATUS.md
