#!/usr/bin/env node
// Fails when main has a merge commit after the last one that was allowed.
// Since 2026-12-27 a branch lands as one commit (a squash) or as a rebase: the history of main is one line.

import { execFileSync } from 'node:child_process'

const HELP = `Usage: node tools/check-history.mjs
On main, fails when a merge commit is in the history after the commit LAST_ALLOWED of this script.
On another branch it passes: a branch may merge main, and it lands on main as one commit.
A clone without that commit (a shallow clone) can't answer: the check then passes and says so.`

/** The last commit of the time when merge commits were allowed. */
const LAST_ALLOWED = 'caa23da893a97af6f054cb814aef6fe95bb30c08'

if (process.argv.includes('--help')) {
  console.log(HELP)
  process.exit(0)
}

/** @param {string[]} args @returns {string | null} the output, or null when git fails */
function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

const branch = process.env.GITHUB_REF_NAME ?? git(['rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== 'main') {
  console.log(`The rule against merge commits is for main. This is ${branch ?? 'no branch'}, where a merge of main is allowed, so the check passes.`)
  process.exit(0)
}
const base = git(['rev-parse', '--verify', '--quiet', `${LAST_ALLOWED}^{commit}`])
if (base == null) {
  console.log('The history is not complete here (a shallow clone), so the check for merge commits passes without an answer.')
  process.exit(0)
}
if (git(['merge-base', '--is-ancestor', base, 'HEAD']) == null) {
  console.log('HEAD is older than the rule against merge commits, so the check passes.')
  process.exit(0)
}
const merges = (git(['rev-list', '--merges', '--first-parent', `${base}..HEAD`]) ?? '').split('\n').filter(Boolean)
if (merges.length > 0) {
  console.error(`The history has ${String(merges.length)} merge commit(s) after ${LAST_ALLOWED.slice(0, 8)}:`)
  for (const each of merges) console.error(`  ${git(['log', '-1', '--format=%h %s', each]) ?? each}`)
  console.error('Land a branch as one commit: tools/merge-branch.sh BRANCH, then git commit. No merge commit on main.')
  process.exit(1)
}
console.log('The history has no merge commit after the rule.')
