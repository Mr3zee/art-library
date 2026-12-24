#!/bin/sh
# Runs one heavy command at a time on this machine, for all worktrees. See --help.
set -eu

usage() {
  cat <<'TEXT'
Usage: tools/heavy-run.sh [--name TEXT] [--measure] [--no-docker] [--timeout SECONDS] -- COMMAND [ARGUMENT...]
       tools/heavy-run.sh --status

Waits until no other heavy run uses this machine, and then runs the command. The runs start in the order of their requests.
Use it for a full browser suite, a frame measurement, and a full Gradle build with slow tests.
It fails with code 1 and starts nothing when Docker has little free space, see tools/docker-space.sh.

  --name TEXT        A short text that other runs see while they wait.
  --measure          For a measurement of frame times. It fails with code 75 when the load of the machine is high.
                     HEAVY_RUN_MAX_LOAD changes the limit. The default is a third of the processors.
  --no-docker        For a command that doesn't use Docker: no check of its free space.
  --timeout SECONDS  Fails with code 75 when the wait is longer.
  --status           Prints the current run.

The operating system holds the lock, and it releases the lock when the run ends or crashes. A run inside another heavy
run doesn't wait.
TEXT
}

# Only the tests of the scripts set TEST_SLOTS_DIR. tools/slots.mjs reads the info file at the same place.
if [ -n "${TEST_SLOTS_DIR:-}" ]; then temp=$TEST_SLOTS_DIR; elif [ "$(uname)" = Darwin ]; then temp=$(getconf DARWIN_USER_TEMP_DIR); else temp=/tmp; fi
lock=${temp%/}/heavy-run-$(id -u).lock
info=$lock.info
name= measure= docker=1 timeout= inside=

while [ $# -gt 0 ]; do
  case $1 in
    --name) name=${2:?"--name needs a text"}; shift 2 ;;
    --timeout) timeout=${2:?"--timeout needs seconds"}; shift 2 ;;
    --measure) measure=1; shift ;;
    --no-docker) docker=; shift ;;
    --inside) inside=1; shift ;; # Only this script uses it: the lock is held.
    --help | -h) usage; exit 0 ;;
    --status) set -- --status; break ;;
    --) shift; break ;;
    *) usage >&2; exit 2 ;;
  esac
done

# Runs a command with the lock. Usage: with_lock SECONDS COMMAND..., where no seconds mean no limit.
with_lock() {
  seconds=$1
  shift
  if command -v lockf > /dev/null; then
    # With -k, lockf keeps the order of the requests.
    lockf -k -s ${seconds:+-t "$seconds"} "$lock" "$@"
  elif command -v flock > /dev/null; then
    if [ -n "$seconds" ]; then flock --close --conflict-exit-code 75 --timeout "$seconds" "$lock" "$@"; else flock --close "$lock" "$@"; fi
  else
    echo 'This machine has neither lockf nor flock, so the command runs without the lock.' >&2
    "$@"
  fi
}

is_free() { with_lock 0 true; }
holder() { cat "$info" 2> /dev/null || echo 'unknown'; }

[ $# -gt 0 ] || { usage >&2; exit 2; }
if [ "$1" = --status ]; then
  if is_free; then echo 'No heavy run.'; else echo "Heavy run: $(holder)"; fi
  exit 0
fi

check_load() {
  [ -n "$measure" ] || return 0
  processors=$(getconf _NPROCESSORS_ONLN)
  limit=${HEAVY_RUN_MAX_LOAD:-$((processors / 3))}
  load=$(uptime | sed 's/.*averages*: *//; s/[, ].*//')
  if [ "$(echo "$load $limit" | awk '{ print ($1 > $2) }')" = 1 ]; then
    echo "The load of this machine is $load, and a measurement needs $limit or less. Wait, or set HEAVY_RUN_MAX_LOAD." >&2
    exit 75
  fi
}

if [ -n "$inside" ] || [ -n "${HEAVY_RUN:-}" ]; then
  check_load
  # After the wait, because the runs before this one use the space too.
  if [ -n "$docker" ] && docker info > /dev/null 2>&1; then "$(dirname "$0")/docker-space.sh" --check >&2; fi
  if [ -n "$inside" ]; then echo "$name, in $PWD, since $(date +%H:%M:%S), process $$" > "$info"; fi
  # The process ID proves to tools/slots.mjs that this run has the lock.
  HEAVY_RUN=${HEAVY_RUN:-$$}
  export HEAVY_RUN
  exec "$@"
fi

name=${name:-$1}
is_free || echo "Waiting for another heavy run: $(holder)" >&2
code=0
with_lock "$timeout" "$0" --inside --name "$name" ${measure:+--measure} $([ -n "$docker" ] || echo --no-docker) -- "$@" || code=$?
if [ $code = 75 ] && [ -n "$timeout" ]; then echo 'The heavy run did not start or it ended with code 75.' >&2; fi
exit $code
