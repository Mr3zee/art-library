#!/bin/sh
# The budget of test workers of this machine. See --help.
exec node "$(dirname "$0")/slots.mjs" "$@"
