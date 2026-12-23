#!/bin/sh
# Prints the free space of Docker and what this repository uses, and fails when the space is low. See --help.
set -eu

minimum=${DOCKER_SPACE_MIN_GB:-6}
usage() {
  cat <<TEXT
Usage: tools/docker-space.sh [--check] [--min GB]

Prints the free space on the disk of Docker, and what the test containers, the Compose projects, and the images of this repository
use. It fails with code 1 when less than $minimum GB are free, or when Docker doesn't answer. It never removes anything.

  --check   Only the check of the free space: one line when the space is enough.
  --min GB  The limit. The default is $minimum. DOCKER_SPACE_MIN_GB changes the default.

The names of the Compose projects of this repository start with "al-". Each Postgres container of the tests has the label
art-library.run with its worktree and its Gradle task.
TEXT
}

check=
while [ $# -gt 0 ]; do
  case $1 in
    --check) check=1; shift ;;
    --min) minimum=${2:?"--min needs a number of GB"}; shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
case $minimum in '' | *[!0-9]*) echo 'The limit is a whole number of GB.' >&2; exit 2 ;; esac

# An IDE can start Gradle without these directories.
PATH=$PATH:/usr/local/bin:/opt/homebrew/bin
directory=$(docker info --format '{{.DockerRootDir}}' 2> /dev/null) && [ -n "$directory" ] || {
  echo "Docker doesn't answer. Start it, and run this again." >&2
  exit 1
}

# On Linux, the disk of Docker is a disk of this machine. Docker Desktop has a virtual machine, and only a container sees its disk.
# The tests and the Compose file use this image too. Without --tmpfs, the image makes a volume.
if [ "$(uname)" = Linux ] && [ -d "$directory" ]; then
  disk=$(df -Pk "$directory")
else
  disk=$(docker run --rm --quiet --network none --tmpfs /var/lib/postgresql --entrypoint df postgres:18-alpine -Pk / 2>&1) || {
    case $disk in
      *'o space left'*) disk='Filesystem
none 0 0 0' ;;
      *) echo "The free space of Docker is unknown: $disk" >&2; exit 1 ;;
    esac
  }
fi

if [ -z "$check" ]; then
  # The size of an image is the part that no other image has.
  docker system df -v --format '{{range .Containers}}container|{{.Label "art-library.run"}}|{{.Label "com.docker.compose.project"}}|{{.Label "org.testcontainers"}}|{{.Size}}
{{end}}{{range .Volumes}}volume||{{.Label "com.docker.compose.project"}}|{{.Links}}|{{.Size}}|{{.Name}}
{{end}}{{range .Images}}image||{{.Repository}}||{{.UniqueSize}}
{{end}}{{range .BuildCache}}cache||||{{.Size}}
{{end}}' | awk -F '|' '
    function mb(text) {
      sub(/ .*/, "", text)
      return text * (text ~ /TB$/ ? 1e6 : text ~ /GB$/ ? 1e3 : text ~ /MB$/ ? 1 : text ~ /kB$/ ? 1e-3 : 1e-6)
    }
    function add(group, size) { count[group]++; sum[group] += size }
    function line(text, group) { printf "  %-62s %4d  %8.1f MB\n", text, count[group], sum[group] }
    $1 == "container" && $2 != "" { runs[$2]++; add("tests", mb($5)) }
    $1 == "container" && $2 == "" && $4 == "true" { add("others", mb($5)) }
    $1 != "cache" && $3 ~ /^al-/ { add($1, mb($5)) }
    $1 == "volume" && $4 == 0 && length($6) == 64 && $6 !~ /[^0-9a-f]/ { add("unused", mb($5)) }
    $1 == "cache" { add("cache", mb($5)) }
    END {
      print "This repository, in all worktrees:"
      line("Postgres containers of the tests", "tests")
      for (run in runs) print "    " run
      line("Containers of the Compose projects al-*", "container")
      line("Volumes of the Compose projects al-*", "volume")
      line("Images of the Compose projects al-*", "image")
      print "All projects of this machine:"
      line("Other containers of Testcontainers", "others")
      line("Volumes without a name and without a container", "unused")
      line("Build cache", "cache")
    }'
fi

echo "$disk" | awk -v minimum="$minimum" '
  NR == 2 { free = $4 / 1048576; total = $2 / 1048576 }
  END {
    if (free < minimum) {
      printf "Docker has only %.1f GB of free space, and this run needs %d GB: stop here, and look at tools/docker-space.sh.\n", free, minimum > "/dev/stderr"
      exit 1
    }
    printf "Docker has %.1f GB of free space of %.1f GB. The limit is %d GB.\n", free, total, minimum
  }'
