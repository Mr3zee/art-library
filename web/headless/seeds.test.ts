import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playRounds } from './play.ts'
import { KNOWN_ROUNDS } from './seeds.ts'

for (const { rule, ...options } of KNOWN_ROUNDS) {
  void test(rule, async () => {
    assert.deepEqual((await playRounds(options)).problems, [])
  })
}
