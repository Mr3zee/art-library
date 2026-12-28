#!/bin/sh
# Runs the slow tests of a commit on GitHub: pushes it to a branch ci/NAME, which starts .github/workflows/branch.yml. See --help.
#
# This script is the only guard of the other branches and of the tags: don't count on a limit of the key. So it builds the target
# itself, and it pushes exactly one refspec, <commit>:refs/heads/ci/<name>. web/ciBranch.test.ts tries all refusals on a local repository.
set -eu
# The ranges of letters below mean ASCII only.
LC_ALL=C
export LC_ALL

root=$(cd "$(dirname "$0")/.." && pwd)
# The key is in the main checkout, also when this script runs in a worktree.
main=$(dirname "$(git -C "$root" rev-parse --path-format=absolute --git-common-dir)")
# The deploy key for the branches ci/*. Git ignores its directory. Use it only through this script. Never print, copy, or commit it.
key=${CI_BRANCH_KEY:-$main/.claude/coordinator/keys/ci_ed25519}

usage() {
  cat <<TEXT
Usage: tools/ci-branch.sh BRANCH|COMMIT [--rooms] [--name NAME] [--watch]
       tools/ci-branch.sh --delete NAME

Pushes a commit to the branch ci/NAME of the repository on GitHub, and prints the address of the run that this starts. GitHub's runners
then run the Kotlin tests, the checks of the web app, the user stories, and the checks of the site. An older commit on ci/NAME is
replaced, and its run stops. Only the coordinator uses this script.

  --rooms        Also the room tests, on 24 runners. The name of the branch then ends with "--rooms".
  --name NAME    The name after ci/. The default is the name of the branch with "-" for each "/", or the first 12 characters of the commit.
  --watch        Waits for the end of the run, and prints the result of each job and the failed tests. The code is 0 only when all passed.
                 The same command again continues to wait for the same run.
  --delete NAME  Deletes the branch ci/NAME on GitHub. The run and its reports stay.
  --help         This text.

A name has letters, numbers, ".", "_", and "-", and it isn't "main". The script prints what it pushes: one commit and one branch ci/NAME.
It never pushes to another branch, and it never pushes a tag.

It needs the deploy key for ci/*, and gh with a login. CI_BRANCH_KEY changes the path of the key.
TEXT
}

fail() {
  echo "$1" >&2
  exit "${2:-1}"
}

what='' name='' rooms='' watch='' delete=''
while [ $# -gt 0 ]; do
  case $1 in
    --rooms) rooms=1; shift ;;
    --watch) watch=1; shift ;;
    --name) name=${2:?"--name needs a name"}; shift 2 ;;
    --delete) delete=${2:?"--delete needs a name"}; shift 2 ;;
    --help | -h) usage; exit 0 ;;
    -*) usage >&2; exit 2 ;;
    *) [ -z "$what" ] || fail 'Name one branch or one commit.' 2; what=$1; shift ;;
  esac
done
if [ -n "$delete" ]; then
  [ -z "$what$name$rooms$watch" ] || fail '--delete takes only the name of the branch.' 2
elif [ -z "$what" ]; then
  usage >&2
  exit 2
fi
# A branch or a commit, and no refspec, option, or full name of a reference.
case $what in
  -* | refs/* | *..* | *[!A-Za-z0-9._/-]*) fail "\"$what\" is no name of a branch or a commit." 2 ;;
esac

cd "$root"
if [ -n "$delete" ]; then
  name=${delete#ci/}
else
  commit=$(git rev-parse --verify --quiet --end-of-options "$what^{commit}") || fail "There is no branch or commit \"$what\" here."
  if [ -z "$name" ]; then
    if git show-ref --verify --quiet "refs/heads/$what"; then name=$(echo "$what" | tr / -)
    else name=$(echo "$commit" | cut -c 1-12); fi
  fi
  if [ -n "$rooms" ]; then name=${name%--rooms}--rooms; fi
fi

# The name has no "/", so the branch is always directly below ci/.
case $name in
  '' | [!A-Za-z0-9]* | *[!A-Za-z0-9._-]*) fail "\"$name\" is no name for a branch below ci/. It has a-z, A-Z, 0-9, \".\", \"_\", and \"-\", and it starts with a letter or a number." 2 ;;
esac
case $(echo "${name%--rooms}" | tr A-Z a-z) in
  main | master | head) fail "\"$name\" is too near to the name of the main branch. Select another one with --name." 2 ;;
esac
branch=ci/$name
ref=refs/heads/$branch
git check-ref-format "$ref" || fail "Git doesn't allow the name $branch." 2

case $ref in
  refs/heads/ci/?*) ;;
  *) fail "This script pushes only to branches ci/*, and not to $ref." 2 ;;
esac
[ -f "$key" ] || fail "The deploy key is missing: $key"
address=$(git remote get-url --push origin)
case $address in
  git@* | ssh://*) ;;
  *) fail "The address of origin doesn't use SSH, so the deploy key can't work." ;;
esac

# Without a commit, the refspec deletes the branch.
commit=${commit:-}
case $commit in
  *[!0-9a-f]*) fail "Git gave no commit ID: $commit" ;;
esac
if [ -z "$delete" ] && [ ${#commit} -lt 40 ]; then fail "Git gave no complete commit ID: $commit"; fi
refspec=$commit:$ref

# The only place that pushes. The refspec is explicit, and the options switch off what a Git configuration can add: tags and submodules.
push() {
  # Only this key: not the agent of the owner, and not the keys or the open connections of the owner's SSH configuration.
  GIT_SSH_COMMAND="ssh -F /dev/null -i '$key' -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes" \
    git push --porcelain --no-follow-tags --recurse-submodules=no --force origin "$refspec"
}

if [ -n "$delete" ]; then
  echo "Refspec: $refspec"
  push || fail "GitHub refused to delete $branch. Its reason is above."
  echo "Deleted $branch."
  exit 0
fi

git cat-file -e "$commit:.github/workflows/branch.yml" 2> /dev/null \
  || fail "The commit has no .github/workflows/branch.yml, so GitHub would run nothing. Merge main into the branch first."

# The newest run of this commit on the branch: its ID and its address.
newest_run() {
  gh run list --branch "$branch" --commit "$commit" --limit 1 --json databaseId,url --jq '.[] | "\(.databaseId) \(.url)"'
}

# A failure is normal here: before the first run, GitHub doesn't know the workflow.
before=$(newest_run 2> /dev/null) || before=''
echo "Refspec: $refspec"
result=$(push) || {
  echo "$result" >&2
  fail "GitHub refused the push to $branch, or it didn't answer. Its reason is above."
}
short=$(echo "$commit" | cut -c 1-12)
tab=$(printf '\t')
case $result in
  *"=$tab"*)
    echo "$branch has the commit $short already, so no new run starts."
    run=$before
    ;;
  *)
    echo "Pushed $short to $branch."
    run='' tries=0
    while [ $tries -lt 20 ]; do
      sleep 3
      run=$(newest_run 2> /dev/null) || run=''
      if [ -n "$run" ] && [ "$run" != "$before" ]; then break; fi
      run='' tries=$((tries + 1))
    done
    ;;
esac
[ -n "$run" ] || fail "No run for $branch is known to gh. Look with: gh run list --branch $branch"
id=${run%% *}
echo "${run#* }"
[ -n "$watch" ] || exit 0

# The longest jobs have 60 minutes, and the jobs can wait for free runners.
end=$(($(date +%s) + 4 * 3600))
status=''
while [ "$status" != completed ]; do
  [ "$(date +%s)" -lt $end ] || fail 'The run has no end after 4 hours. The same command waits again.' 75
  # One request that fails is no reason to stop.
  status=$(gh run view "$id" --json status --jq .status) || status=''
  [ "$status" = completed ] || sleep 30
done

echo
gh run view "$id" --json jobs --jq '.jobs[] | "\(.conclusion)\t\(.name)"'
echo
# Each line of a log starts with the job, the step, and the time.
log_of() {
  gh run view --job "$1" --log | sed "s/^[^$tab]*$tab[^$tab]*$tab[^ ]* //"
}
summary=$(gh run view "$id" --json jobs --jq '.jobs[] | select(.name == "summary" and .conclusion == "success") | .databaseId') || summary=''
if [ -n "$summary" ]; then
  log_of "$summary" | sed -n '/^=== The result of each part/,/^=== The end of the result/p' || true
fi
for job in $(gh run view "$id" --json jobs --jq '.jobs[] | select((.name | startswith("room (")) and .conclusion == "failure") | .databaseId'); do
  log_of "$job" | grep '^FAILED  ' || true
done

conclusion=$(gh run view "$id" --json conclusion --jq .conclusion)
echo "The run ended: $conclusion. The reports of failed tests: gh run download $id"
[ "$conclusion" = success ]
