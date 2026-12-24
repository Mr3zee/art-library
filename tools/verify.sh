#!/bin/sh
# Checks a merge, or everything. See --help.
exec node "$(dirname "$0")/verify.mjs" "$@"
