import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIBRARIES, playSeeds } from './stressSeeds.ts'

/**
 * Random actions of a user in the whole room, without a browser: nothing passes through another thing, and the room rests in time.
 * The result is the same on each machine. A long run: `STRESS_SEEDS=1-20 STRESS_ROUNDS=12 pnpm test`. To play one seed again,
 * use `headless/run.ts`. `stressAtOnce.test.ts` has the same actions without pauses, in a file of its own, so both run at the same time.
 */
for (const [name, books] of LIBRARIES) {
  void test(`random actions never bring two things into each other, and the room rests in time: ${name}`, async () => {
    assert.deepEqual(await playSeeds(books), [])
  })
}
