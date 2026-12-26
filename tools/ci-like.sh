#!/bin/sh
# Runs the room tests as the CI does: in Linux, without a graphics card, with two processors. See --help.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
workflow=$root/.github/workflows/ci.yml
parts=$(sed -n 's|.*--shard=${{ matrix.part }}/\([0-9][0-9]*\).*|\1|p' "$workflow")
name=al-ci-like-$$

usage() {
  cat <<TEXT
Usage: tools/ci-like.sh [--part N] [--name NAME]

Runs the room tests as the job "room" of the CI does: in Chromium, in the Linux image of Playwright, without a graphics card,
with two processors. At the end, it prints the failed tests of all parts and removes its container and its volume.
All $parts parts need about two hours. Run it before you push a change of the room.

  --part N     Only this part, from 1 to $parts. The CI job has the same parts. A worktree needs this option.
  --name NAME  The name of the container and of its volume. It starts with "al-".

It checks the free space of Docker first, and it waits until no other heavy run uses the machine, see tools/heavy-run.sh.
Then it takes 2 slots of the budget of test workers, before all other runs that wait, see tools/slots.sh.
Don't change files in web/ during the run: the container reads them. The traces of failed tests and the logs stay in a new
directory in web/node_modules/.scale. SCALE_WORKERS changes the number of tests at the same time. The default is 2.
TEXT
}

part=
while [ $# -gt 0 ]; do
  case $1 in
    --part) part=${2:?"--part needs a number"}; shift 2 ;;
    --name) name=${2:?"--name needs a name"}; shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
[ -n "$parts" ] || { echo "No --shard in $workflow, so the number of the parts is unknown." >&2; exit 1; }
case $part in *[!0-9]*) echo "--part needs a number from 1 to $parts." >&2; exit 2 ;; esac
if [ -n "$part" ] && { [ "$part" -lt 1 ] || [ "$part" -gt "$parts" ]; }; then echo "--part needs a number from 1 to $parts." >&2; exit 2; fi
# As `isMainCheckout` in tools/slots.mjs: in a worktree, `.git` is a file.
if [ -z "$part" ] && [ ! -d "$root/.git" ]; then
  echo "All $parts parts hold the lock of the heavy runs for about two hours, so only the main checkout runs them together." >&2
  echo "In a worktree, name the part that you need: tools/ci-like.sh --part N, from 1 to $parts." >&2
  exit 2
fi
case $name in al-*[!a-z0-9-]* | al-) name= ;; al-*) ;; *) name= ;; esac
[ -n "$name" ] || { echo 'The name is "al-" and then a-z, 0-9, and "-".' >&2; exit 2; }

"$root/tools/docker-space.sh" --check
if [ -z "${HEAVY_RUN:-}" ]; then
  exec "$root/tools/heavy-run.sh" --name "room tests as in the CI" -- "$0" --name "$name" ${part:+--part "$part"}
fi
# After the lock, as in web/scripts/scale.ts. The container has two processors.
if [ -z "${TEST_SLOTS_GRANTED:-}" ]; then
  exec "$root/tools/slots.sh" run --slots 2 --min 2 --name "room tests as in the CI" -- "$0" --name "$name" ${part:+--part "$part"}
fi

# This script removes both at the end, so it never uses ones that exist already.
if docker container inspect "$name" > /dev/null 2>&1 || docker volume inspect "$name" > /dev/null 2>&1; then
  echo "A container or a volume with the name $name exists already. Select another name." >&2
  exit 1
fi

cd "$root/web"
node scripts/kotlinPackage.ts check || pnpm kotlin
# The container can't write into the sources.
node scripts/messages.ts

version() { node -p "const p = require('./package.json'); $1"; }
image=mcr.microsoft.com/playwright:v$(version "p.devDependencies['@playwright/test']")-noble
manager=$(version "p.packageManager.split('+')[0]")
mkdir -p node_modules/.scale
results=$(mktemp -d "$PWD/node_modules/.scale/ci-like-XXXXXX")

finish() {
  code=$?
  trap - EXIT
  trap '' INT TERM HUP
  if docker container inspect "$name" > /dev/null 2>&1; then docker rm --force "$name" > /dev/null || code=1; fi
  if docker volume inspect "$name" > /dev/null 2>&1; then docker volume rm "$name" > /dev/null || code=1; fi
  exit $code
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

echo "Container $name, image $image"
docker volume create "$name" > /dev/null
# The sources are read-only. The packages for Linux and the built app are in the volume.
docker run --detach --name "$name" --init --cpuset-cpus 0-1 --memory 7g --shm-size 2g \
  --env CI=true --env SCALE_WORKERS="${SCALE_WORKERS:-2}" --env TEST_SLOTS_GRANTED="${SCALE_WORKERS:-2}" \
  --volume "$root:/work:ro" --volume "$name:/work/web/node_modules" --workdir /work/web "$image" sleep infinity > /dev/null
docker exec "$name" sh -euc "
  npm install --global $manager > /dev/null 2>&1
  pnpm install --frozen-lockfile --store-dir /work/web/node_modules/.store > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
  node scripts/kotlinPackage.ts record"

status=0
summary=$results/summary.txt
for each in ${part:-$(seq "$parts")}; do
  echo "
Part $each of $parts"
  log=$results/part-$each.log
  { docker exec "$name" pnpm test:scale --project=chromium --shard="$each/$parts" 2>&1 && echo 0 > "$results/status" || echo 1 > "$results/status"; } | tee "$log"
  result=$(cat "$results/status")
  {
    if [ "$result" = 0 ]; then echo "Part $each: passed"; else echo "Part $each: FAILED"; fi
    # The report of the run has the failed tests, each with its first error lines.
    sed -n '/^FAILED  /,/^The slowest tests:/p' "$log" | grep -v '^The slowest tests:' || true
    grep -E '^(Passed|FAILED) after ' "$log" || echo 'The run stopped before its end. Read its log.'
  } >> "$summary"
  if [ "$result" != 0 ]; then
    status=1
    if [ -z "$(docker ps --quiet --filter "name=^$name\$")" ]; then
      echo "The container $name is gone, so the other parts can't run." | tee -a "$summary" >&2
      break
    fi
    docker cp "$name:/work/web/node_modules/.scale/results" "$results/traces-$each" > /dev/null 2>&1 || true
  fi
done

echo "
All parts:"
cat "$summary"
echo "The logs and the traces are in $results."
exit $status
