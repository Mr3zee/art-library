import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findListProblem } from './scale/titles.ts'

const titles = ['the lamp turns off', 'a book comes back']

void test('an entry of a list that is not the start of a title is a problem', () => {
  assert.equal(findListProblem([['engines.ts', ['the lamp ', 'a book comes back']]], titles), null)
  // No title has the first entry. A title has the second one, but in its middle.
  for (const entry of ['the bell rings', 'lamp turns']) {
    assert.equal(findListProblem([['engines.ts', ['the lamp ']], ['notInCi.ts', [entry]]], titles), `scale/notInCi.ts names tests that don't exist: ${entry}. Give it the new titles.`)
  }
})

void test('the lists of this repository name only tests that exist, and the check needs no slots', () => {
  // Without slots, and as in the CI, which leaves the tests of notInCi.ts out of its runs.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('TEST_SLOTS')))
  const script = fileURLToPath(new URL('scripts/scale.ts', import.meta.url))
  const { status, stderr } = spawnSync(process.execPath, [script, 'names'], { env: { ...env, CI: '1' }, encoding: 'utf8', timeout: 120_000 })
  assert.deepEqual({ status, stderr }, { status: 0, stderr: '' })
})
