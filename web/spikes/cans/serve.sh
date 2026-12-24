#!/bin/sh
# Builds and serves the two rooms of the spike: the books on port 5444 and the cans on port 5445.
# Usage: spikes/cans/serve.sh DIRECTORY   writes the builds, the logs, and the process IDs to DIRECTORY. Run it in web/.
set -eu
out=${1:?'a directory for the builds'}
mkdir -p "$out"
node scripts/messages.ts
for spike in ${SPIKES:-books cans}; do
  port=5444; [ "$spike" = cans ] && port=5445
  SPIKE=$spike VITE_GATEWAY=demo node_modules/.bin/vite build --config spikes/cans/vite.config.ts --outDir "$out/$spike" --emptyOutDir --logLevel error
  [ -n "${NO_SERVER:-}" ] && continue
  node node_modules/vite/bin/vite.js preview --config spikes/cans/vite.config.ts --outDir "$out/$spike" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock --logLevel error > "$out/$spike.log" 2>&1 &
  echo $! > "$out/$spike.pid"
  echo "$spike: http://127.0.0.1:$port, process $!"
done
