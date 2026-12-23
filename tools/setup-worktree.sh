#!/bin/sh
# Prepares a new worktree for work on the web app and the services. See --help.
set -eu

case ${1:-} in
  '') ;;
  --help | -h)
    cat <<'TEXT'
Usage: tools/setup-worktree.sh

Prepares a new worktree, or an old one after a merge:
  1. Builds the Kotlin package for the web app. Gradle takes most of it from the build cache that all worktrees share.
  2. Installs the npm packages with the versions of the lockfile.
  3. Downloads the browsers for the tests, if this machine doesn't have them.
  4. Checks the package and the types of the web app.

You need JDK 21, Node.js 26, and pnpm 12.
TEXT
    exit 0
    ;;
  *) echo 'Usage: tools/setup-worktree.sh [--help]' >&2; exit 2 ;;
esac

root=$(cd "$(dirname "$0")/.." && pwd)
for tool in java node pnpm; do
  command -v "$tool" > /dev/null || { echo "$tool is missing. This project needs JDK 21, Node.js 26, and pnpm 12." >&2; exit 1; }
done

cd "$root"
./gradlew --quiet :shared:client:jsBrowserProductionLibraryDistribution
cd web
pnpm install --frozen-lockfile
node scripts/forgetViteCache.ts
node scripts/kotlinPackage.ts record
node scripts/kotlinPackage.ts check
pnpm exec playwright install firefox webkit chromium
pnpm typecheck
echo 'The worktree is ready. Next: pnpm dev, or pnpm test:quick, in web/.'
