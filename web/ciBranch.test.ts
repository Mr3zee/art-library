import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../tools/ci-branch.sh', import.meta.url))

/** Stands in for SSH: it runs the server side of Git on this machine, so nothing reaches a network. It keeps its arguments. */
const SSH = `#!/bin/sh
echo "$*" >> "$TRY/ssh.log"
for last; do :; done
exec sh -c "$last"
`
/** Stands in for GitHub: each push has started one more run. It keeps whether it got the command with the key. */
const GH = `#!/bin/sh
[ -z "\${GIT_SSH_COMMAND:-}" ] || echo leaked >> "$TRY/leaks.log"
[ ! -f "$TRY/ssh.log" ] || echo "$(wc -l < "$TRY/ssh.log" | tr -d ' ') https://example.invalid/run"
`

/**
 * A repository, and a bare one as its `origin`, which has the branches `main` and `other` and the tag `v1`. The Git configuration asks for
 * more than the script may push. The files stay in the temporary directory of the machine: they are small, and no test deletes a tree.
 */
function place() {
  const directory = mkdtempSync(join(tmpdir(), 'ci-branch-test-'))
  const [bin, repository, remote, key] = ['bin', 'repository', 'remote.git', 'key'].map((name) => join(directory, name)) as [string, string, string, string]
  mkdirSync(bin)
  for (const [name, text] of [['ssh', SSH], ['gh', GH]] as const) {
    writeFileSync(join(bin, name), text)
    chmodSync(join(bin, name), 0o755)
  }
  writeFileSync(key, 'no key')
  const env = {
    PATH: `${bin}:${process.env['PATH'] ?? ''}`, HOME: directory, TRY: directory, CI_BRANCH_KEY: key, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  }
  const git = (cwd: string, ...args: string[]) => {
    const { status, stdout, stderr } = spawnSync('git', args, { cwd, env, encoding: 'utf8' })
    assert.equal(status, 0, `git ${args.join(' ')}: ${stderr}`)
    return stdout.trim()
  }
  git(directory, 'init', '--quiet', '--bare', '--template=', remote)
  git(directory, 'init', '--quiet', '--template=', '--initial-branch=main', repository)
  mkdirSync(join(repository, 'tools'))
  copyFileSync(script, join(repository, 'tools/ci-branch.sh'))
  git(repository, 'add', '.')
  git(repository, 'commit', '--quiet', '-m', 'one')
  for (const name of ['main', 'other']) git(repository, 'push', '--quiet', remote, `main:refs/heads/${name}`)
  git(repository, 'tag', '-a', '-m', 'one', 'v1')
  git(repository, 'push', '--quiet', remote, 'v1')
  git(repository, 'branch', 'old')

  mkdirSync(join(repository, '.github/workflows'), { recursive: true })
  writeFileSync(join(repository, '.github/workflows/branch.yml'), 'name: Branch\n')
  git(repository, 'add', '.')
  git(repository, 'commit', '--quiet', '-m', 'two')
  git(repository, 'tag', '-a', '-m', 'two', 'v2')
  git(repository, 'branch', 'agent/feature')
  git(repository, 'remote', 'add', 'origin', `ssh://git@example.invalid${remote}`)
  git(repository, 'config', 'push.followTags', 'true')
  git(repository, 'config', 'push.default', 'matching')
  git(repository, 'config', 'remote.origin.push', 'refs/heads/*:refs/heads/*')

  return {
    commit: git(repository, 'rev-parse', 'HEAD'),
    git: (...args: string[]) => git(repository, ...args),
    refs: () => git(remote, 'for-each-ref', '--format=%(refname) %(objectname)').split('\n'),
    /** What the script gave to SSH, one line for each connection. */
    connections: () => (existsSync(join(directory, 'ssh.log')) ? readFileSync(join(directory, 'ssh.log'), 'utf8').trim().split('\n') : []),
    hasLeak: () => existsSync(join(directory, 'leaks.log')),
    key,
    run: (args: string[], more: Record<string, string> = {}) => {
      const { status, stdout, stderr } = spawnSync(join(repository, 'tools/ci-branch.sh'), args, { cwd: directory, env: { ...env, ...more }, encoding: 'utf8', timeout: 60_000 })
      return { status, stdout, stderr }
    },
  }
}

void test('tools/ci-branch.sh refuses each target outside ci/* before it connects', () => {
  const { commit, git, run, refs, connections } = place()
  const before = refs()
  const names = [
    'main', 'MAIN', 'main--rooms', 'master', 'HEAD', '..', 'a..b', '../main', 'ci/../main', '-main', '--force', '--all', '--mirror', '--tags', ':', ':main', 'a:main', 'a:refs/heads/main',
    'a b', ' main', 'main ', 'a\nmain', 'refs/', 'refs/heads/main', 'refs/tags/v1', 'refs/heads/ci/a', 'a/b', '/main', '.main', '+main', '*', 'a*', 'a?', 'a[b', 'a~1', 'a^', 'a@{1}', 'a\\b', 'a.lock', 'a.', 'é', '$(id)', "a'b", 'a"b',
  ]
  const cases = [
    ...names.map((name) => [commit, '--name', name]),
    ...[...names, 'ci/', 'ci/main', 'ci/ci/a', 'ci/refs/heads/main'].map((name) => ['--delete', name]),
    // Where a branch or a commit stands.
    ...['main', '--all', '--mirror', '--tags', '-f', ':main', ':refs/heads/main', '+main:main', 'main:main', 'HEAD:refs/heads/main', `${commit}:refs/heads/main`, 'refs/heads/main', 'refs/tags/v1', 'main other', 'main..other', 'none', ''].map((what) => [what]),
    ['main', '--rooms'], ['agent/feature', 'main'], ['agent/feature', 'agent/feature:main'], ['--delete', 'a', 'main'], ['--delete', 'a', '--name', 'b'], ['--delete'], ['--name'], ['--name', 'a'], [],
    ['agent/feature', '--', 'main'], ['agent/feature', '--name', ''], ['--delete', ''],
    // Without the workflow, no run starts.
    ['old'],
  ]
  for (const args of cases) {
    const { status, stdout, stderr } = run(args)
    assert.ok(status === 1 || status === 2, `${JSON.stringify(args)} ended with ${String(status)}`)
    assert.notEqual(stderr, '', JSON.stringify(args))
    assert.doesNotMatch(stdout, /Refspec/, JSON.stringify(args))
  }

  const lost = run(['agent/feature'], { CI_BRANCH_KEY: '/nowhere/key' })
  assert.equal(lost.status, 1)
  assert.match(lost.stderr, /The deploy key is missing: \/nowhere\/key/)
  git('remote', 'set-url', 'origin', 'https://example.invalid/x.git')
  assert.match(run(['agent/feature']).stderr, /doesn't use SSH/)

  assert.deepEqual(connections(), [])
  assert.deepEqual(refs(), before)
})

void test('tools/ci-branch.sh pushes and deletes one branch below ci/, and no tag and no other branch', () => {
  const { commit, run, refs, connections, hasLeak, key } = place()
  const before = refs()
  const pushed = run(['agent/feature'])
  assert.equal(pushed.status, 0, pushed.stderr)
  assert.ok(pushed.stdout.startsWith(`Refspec: ${commit}:refs/heads/ci/agent-feature\n`), pushed.stdout)
  assert.match(pushed.stdout, /https:\/\/example\.invalid\/run\n$/)
  assert.deepEqual(refs(), [`refs/heads/ci/agent-feature ${commit}`, ...before])

  assert.equal(run([commit, '--name', 'mainly', '--rooms']).status, 0)
  assert.deepEqual(refs(), [`refs/heads/ci/agent-feature ${commit}`, `refs/heads/ci/mainly--rooms ${commit}`, ...before])

  const deleted = run(['--delete', 'ci/agent-feature'])
  assert.equal(deleted.status, 0, deleted.stderr)
  assert.ok(deleted.stdout.startsWith('Refspec: :refs/heads/ci/agent-feature\n'), deleted.stdout)
  assert.equal(run(['--delete', 'mainly--rooms']).status, 0)
  assert.deepEqual(refs(), before)

  // Only the key of the script, and only for its own call of Git.
  for (const line of connections()) assert.ok(line.startsWith(`-F /dev/null -i ${key} -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes `), line)
  assert.equal(connections().length, 4)
  assert.equal(hasLeak(), false)
})
