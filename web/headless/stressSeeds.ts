import { seedsFrom } from '../scale/stress.ts'
import { playRounds, type StressOptions } from './play.ts'

const SEEDS = seedsFrom(process.env['STRESS_SEEDS'], [1, 2, 3, 4])
const ROUNDS = Number(process.env['STRESS_ROUNDS'] ?? 4)

/** The libraries of the stress tests, by their names. */
export const LIBRARIES = [['the small library', { books: 0 }], ['2000 books', { books: 2000 }], ['300 films', { books: 300, isOfFilms: true }]] as const

/**
 * Plays all seeds, also after one that fails.
 *
 * @param haste `0` for a user who never waits
 * @returns the problems of all seeds
 */
export async function playSeeds(room: Pick<StressOptions, 'books' | 'isOfFilms'>, haste?: number): Promise<string[]> {
  const problems: string[] = []
  for (const seed of SEEDS) problems.push(...(await playRounds({ ...room, seed, rounds: ROUNDS, ...(haste !== undefined && { haste }) })).problems)
  return problems
}
