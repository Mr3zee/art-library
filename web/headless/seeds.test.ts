import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playRounds } from './play.ts'
import { KNOWN_ROUNDS } from './seeds.ts'

/** The normal run leaves out the long ones. `STRESS_SEEDS` with any value plays all of them. */
const MOST_ROUNDS = process.env['STRESS_SEEDS'] === undefined ? 5 : Infinity

for (const { rule, ...options } of KNOWN_ROUNDS) {
  if (options.rounds > MOST_ROUNDS) continue
  void test(rule, async () => {
    assert.deepEqual((await playRounds(options)).problems, [])
  })
}
