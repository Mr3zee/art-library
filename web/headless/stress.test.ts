import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seedsFrom } from '../scale/stress.ts'
import { playRounds } from './play.ts'

/**
 * Random actions of a user in the whole room, without a browser: nothing passes through another thing, and each wait ends.
 * The result is the same on each machine. A long run: `STRESS_SEEDS=1-20 STRESS_ROUNDS=12 pnpm test`. To play one seed again,
 * use `headless/run.ts`.
 */
const SEEDS = seedsFrom(process.env['STRESS_SEEDS'], [1, 2])
const ROUNDS = Number(process.env['STRESS_ROUNDS'] ?? 4)

for (const books of [0, 2000]) {
  const name = books > 0 ? `${String(books)} books` : 'the small library'
  void test(`random actions never bring two things into each other: ${name}`, async () => {
    for (const seed of SEEDS) assert.deepEqual((await playRounds({ books, seed, rounds: ROUNDS })).problems, [])
  })

  // No action waits for the one before it. So each order of the starts and the ends comes up, and a circle of waits shows
  // as a room that never comes to rest.
  void test(`the actions come at once, in any order, and each motion ends: ${name}`, async () => {
    for (const seed of SEEDS) assert.deepEqual((await playRounds({ books, seed, rounds: ROUNDS, haste: 0 })).problems, [])
  })
}
