#!/bin/sh
# Removes the containers, networks, volumes, and locally built images of ONE Compose project. See --help.
set -eu

usage() {
  cat <<'TEXT'
Usage: tools/compose-remove.sh PROJECT

Removes one test instance of this repository: its containers, its network, its volumes with all data, and the images that
Compose built for it. It touches nothing else.

The name of a test instance starts with "al-", for example al-f11. The script refuses all other names, so it can't
remove the project "art-library", which has the data of a real instance. It also refuses a project of another directory
than deploy/ of this repository or of one of its worktrees.
TEXT
}

case ${1:-} in
  --help | -h) usage; exit 0 ;;
esac
[ $# -eq 1 ] || { usage >&2; exit 2; }
project=$1
case $project in
  *[!a-z0-9-]* | al- | al--*) valid= ;;
  al-*) valid=1 ;;
  *) valid= ;;
esac
if [ -z "$valid" ]; then
  echo "\"$project\" isn't the name of a test instance. Such a name is \"al-\" and then a-z, 0-9, and \"-\"." >&2
  exit 2
fi

root=$(cd "$(dirname "$0")/.." && pwd)
# The main checkout, also when this script is in a worktree.
main=$(dirname "$(cd "$root" && cd "$(git rev-parse --git-common-dir)" && pwd)")
# A project can have several files, with commas between them.
files=$(docker ps --all --filter "label=com.docker.compose.project=$project" \
  --format '{{.Label "com.docker.compose.project.config_files"}}' | tr ',' '\n' | sort -u)
for file in $files; do
  case $file in
    *..*) known= ;;
    "$main"/deploy/*.yaml | "$main"/.worktrees/*/deploy/*.yaml | "$root"/deploy/*.yaml) known=1 ;;
    *) known= ;;
  esac
  [ -n "$known" ] || { echo "The project $project belongs to $file, not to this repository." >&2; exit 1; }
done

# Without a file, Compose finds all parts of the project by their labels. The files for a server need variables.
unset COMPOSE_FILE COMPOSE_PROFILES
cd "$root"
docker compose --project-name "$project" down --volumes --rmi local --remove-orphans
echo "The project $project is removed."
