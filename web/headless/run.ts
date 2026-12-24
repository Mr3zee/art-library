import { seedsFrom } from '../scale/stress.ts'
import { playRounds } from './play.ts'

/** `node headless/run.ts <books> <seeds> <rounds> [haste]`: plays long runs, for example `node headless/run.ts 2000 1-20 12`. */
const [books = '2000', seeds = '1', rounds = '12', haste] = process.argv.slice(2)
for (const seed of seedsFrom(seeds, [])) {
  const { problems, longest } = await playRounds({ books: Number(books), seed, rounds: Number(rounds), ...(haste !== undefined && { haste: Number(haste) }) })
  console.log(`library ${books}, seed ${String(seed)}: ${problems.length === 0 ? 'clean' : `${String(problems.length)} problems`}, the longest way to the rest ${longest.toFixed(1)} s`)
  for (const problem of problems) console.log(`  ${problem}`)
}
process.exit(0)
