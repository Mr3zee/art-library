#!/usr/bin/env bash
# Brings the changes of a branch into the index as one change (a squash), without a commit, repairs the debt list,
# and checks the IDs. The coordinator commits afterward: one commit for the branch, and no merge commit, so the
# history of main stays one line (tools/check-history.mjs fails on a merge commit).
#
# The debt list merges with `merge=union`. When one side changed a row, the union keeps the changed row and the
# old row. This script removes the old one: the row that both sides had at their common ancestor.
set -euo pipefail

if [ "$#" -ne 1 ] || [ "$1" = "--help" ]; then
  echo "Usage: tools/merge-branch.sh BRANCH"
  echo "Squashes BRANCH into the index without a commit, removes the old row of each debt row that BRANCH changed, and checks the IDs."
  exit 2
fi

branch="$1"
root="$(git rev-parse --show-toplevel)"
cd "$root"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "The working tree has changes. Commit them first." >&2
  exit 1
fi

if ! git merge --squash "$branch" >/dev/null 2>&1; then
  if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
    echo "Conflicts:" >&2
    git diff --name-only --diff-filter=U >&2
    echo "Resolve them and add them, or take the squash back: git restore --staged --worktree :/ (this discards the squash)" >&2
    exit 1
  fi
fi

if git diff --cached --quiet; then
  echo "Nothing to merge: $branch is in the current branch already."
  exit 0
fi

debt="docs/tech-debt.md"
if [ -f "$debt" ]; then
  python3 - "$debt" "$branch" <<'EOF'
import re
import subprocess
import sys

path = sys.argv[1]
base = subprocess.run(["git", "merge-base", "HEAD", sys.argv[2]], capture_output=True, text=True).stdout.strip()
before = set(subprocess.run(["git", "show", f"{base}:{path}"], capture_output=True, text=True).stdout.split("\n"))
lines = open(path).read().split("\n")
row = re.compile(r"^\| (D-[A-Z0-9]+-\d+|D-\d+) \|")
places = {}
for number, line in enumerate(lines):
    found = row.match(line)
    if found:
        places.setdefault(found.group(1), []).append(number)
drop = []
for name, numbers in places.items():
    if len(numbers) < 2:
        continue
    old = [number for number in numbers if lines[number] in before]
    if len(old) == len(numbers) - 1:
        drop += old
        print(f"{name}: removed the row of the common ancestor.")
    else:
        print(f"{name}: {len(numbers)} rows, and the script can't tell which is old: both sides changed the row, or added it. Repair it by hand.")
for number in sorted(drop, reverse=True):
    del lines[number]
if drop:
    open(path, "w").write("\n".join(lines))
EOF
  git add "$debt"
fi

node tools/check-ids.mjs
echo "Squashed $branch into the index without a commit. Commit it now: one commit, no merge commit."
