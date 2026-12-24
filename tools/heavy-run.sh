#!/bin/sh
# Runs one heavy command at a time on this machine, for all worktrees. See --help.
set -eu

usage() {
  cat <<'TEXT'
Usage: tools/heavy-run.sh [--name TEXT] [--measure] [--quiet-window] [--no-docker] [--timeout SECONDS] -- COMMAND [ARGUMENT...]
       tools/heavy-run.sh --status

Waits until no other heavy run uses this machine, and then runs the command. The runs start in the order of their requests.
Use it for a full browser suite, a frame measurement, and a full Gradle build with slow tests.
It fails with code 1 and starts nothing when Docker has little free space, see tools/docker-space.sh.

  --name TEXT        A short text that other runs see while they wait.
  --measure          For a measurement of frame times. It fails with code 75 when the load of the machine is high at its start.
                     HEAVY_RUN_MAX_LOAD changes the limit. The default is a third of the processors. At its end, it prints the
                     highest load during the run, with a note when that was above the limit.
                     When the coordinator opens a quiet window for the name of this run or of its worktree, the run starts in the
                     window, before all other heavy runs. In the window, it waits for a low load and doesn't fail.
  --quiet-window     A measurement that starts only in such a window. It can wait for the window before the coordinator opens it,
                     and it blocks no other run then. It fails with code 75 when the window ends before its start.
  --no-docker        For a command that doesn't use Docker: no check of its free space.
  --timeout SECONDS  Fails with code 75 when the wait is longer.
  --status           Prints the current run and the queue.

While it waits, it prints its place, the run that has the lock, and the runs before it, one time every 30 seconds:
  Waiting for the lock of the heavy runs: 2nd; holder: X, in TREE, since 14:05; ahead: Y, in TREE, since 14:10.
Don't stop it and start it again: then it goes to the end of the queue. During a quiet window for another run, each run keeps its
place.

The operating system holds the lock, and it releases the lock when the run ends or crashes. A run that waits and crashes loses its
place in the queue. A run inside another heavy run doesn't wait. The script needs Node.js 26.
TEXT
}

queue=$(dirname "$0")/heavyQueue.mjs
name= measure= window= docker=1 timeout= entry=

while [ $# -gt 0 ]; do
  case $1 in
    --name) name=${2:?"--name needs a text"}; shift 2 ;;
    --timeout) timeout=${2:?"--timeout needs seconds"}; shift 2 ;;
    --measure) measure=1; shift ;;
    --quiet-window) measure=1; window=1; shift ;;
    --no-docker) docker=; shift ;;
    --inside) entry=${2:?}; shift 2 ;; # Only heavyQueue.mjs uses it: the lock is held.
    --help | -h) usage; exit 0 ;;
    --status) exec node "$queue" status ;;
    --) shift; break ;;
    *) usage >&2; exit 2 ;;
  esac
done
[ $# -gt 0 ] || { usage >&2; exit 2; }

if [ -n "$entry" ] || [ -n "${HEAVY_RUN:-}" ]; then
  # `exec` keeps the process ID, so $$ is the process of the command.
  if [ -n "$entry" ]; then node "$queue" start "$entry" $$; elif [ -n "$measure" ]; then node "$queue" check-load; fi
  # After the wait, because the runs before this one use the space too.
  if [ -n "$docker" ] && docker info > /dev/null 2>&1; then "$(dirname "$0")/docker-space.sh" --check >&2; fi
  # The process ID proves to tools/slots.mjs that this run has the lock.
  HEAVY_RUN=${HEAVY_RUN:-$$}
  export HEAVY_RUN
  exec "$@"
fi

name=${name:-$1}
if [ -n "$docker" ]; then set -- -- "$@"; else set -- --no-docker -- "$@"; fi
exec node "$queue" run "$name" "$measure" "$window" "$timeout" "$@"
