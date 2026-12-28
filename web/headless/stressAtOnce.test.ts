import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIBRARIES, playSeeds } from './stressSeeds.ts'

// No action waits for the one before it. So each order of the starts and the ends comes up, and a circle of waits shows
// as a room that never comes to rest.
for (const [name, room] of LIBRARIES) {
  void test(`the actions come at once, in any order, and each motion ends: ${name}`, async () => {
    assert.deepEqual(await playSeeds(room, 0), [])
  })
}
