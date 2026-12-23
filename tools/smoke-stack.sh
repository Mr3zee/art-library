#!/bin/sh
# Builds the images, starts a new instance, runs deploy/smoke-test.sh, and removes the instance. See --help.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
name=$(basename "$root" | tr 'A-Z_.' 'a-z--')
project=al-$name

usage() {
  cat <<TEXT
Usage: tools/smoke-stack.sh [--project NAME] [--all-in-one] [--keep]

Builds the images, starts a new instance on free ports, checks it with deploy/smoke-test.sh, and removes its containers,
volumes, and images, also after a failure.

  --project NAME  The name of the Compose project. The default for this worktree is $project.
                  Use a name that starts with "al-", so that tools/compose-remove.sh accepts it.
  --all-in-one    One container for all services instead of one for each service.
  --keep          Keeps the instance. Remove it later with: tools/compose-remove.sh NAME

GATEWAY_PORT and POSTGRES_PORT select fixed ports.
TEXT
}

service=gateway keep=
while [ $# -gt 0 ]; do
  case $1 in
    --project | -p) project=${2:?"--project needs a name"}; shift 2 ;;
    --all-in-one) service=all-in-one; shift ;;
    --keep) keep=1; shift ;;
    --help | -h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

# This script removes the project at the end, so it never uses one that exists already.
label=label=com.docker.compose.project=$project
if [ -n "$(docker ps --all --quiet --filter "$label")$(docker volume ls --quiet --filter "$label")" ]; then
  echo "The project $project exists already. Remove it with tools/compose-remove.sh, or select another name." >&2
  exit 1
fi

"$root/tools/docker-space.sh" --check

free_port() {
  node -e 'const s = require("net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })'
}
GATEWAY_PORT=${GATEWAY_PORT:-$(free_port)}
POSTGRES_PORT=${POSTGRES_PORT:-$(free_port)}
export GATEWAY_PORT POSTGRES_PORT

compose() {
  docker compose --project-name "$project" --file "$root/deploy/compose.yaml" "$@"
}

finish() {
  code=$?
  trap - EXIT
  if [ $code -ne 0 ]; then compose --profile all-in-one logs --tail 40 >&2 || true; fi
  if [ -n "$keep" ]; then
    echo "The project $project still runs on http://127.0.0.1:$GATEWAY_PORT."
  else
    compose --profile all-in-one down --volumes --rmi local || code=1
  fi
  exit $code
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Project $project, gateway on port $GATEWAY_PORT"
compose up --build --detach --wait --wait-timeout 180 "$service"
"$root/deploy/smoke-test.sh" "http://127.0.0.1:$GATEWAY_PORT"
