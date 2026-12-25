/**
 * The slots of this run in the budget of test workers of the machine, see `tools/slots.sh`. A run without slots stops here, because it would
 * take the processors from the runs of all other worktrees.
 */
export function grantedSlots(args: string[] = process.argv, env: NodeJS.ProcessEnv = process.env) {
  const granted = Number(env['TEST_SLOTS_GRANTED'] ?? 0)
  // A list of the tests starts no test and no browser, so it needs no slot.
  if (!(granted > 0) && args.includes('--list')) return 1
  if (!(granted > 0)) throw new Error('Playwright has no test slots. Start it with pnpm test:quick, pnpm test:repeat, pnpm test:e2e, or tools/e2e.sh. They wait for free slots.')
  const asked = /(?:^|\s)(?:--workers|-j)[=\s]?(\S+)/.exec(args.slice(2).join(' '))?.[1]
  // Playwright also takes a share of the processors, for example 50%.
  if (asked && !(Number(asked) <= granted)) throw new Error(`This run has ${String(granted)} test slots, so it can't have ${asked} workers. Set SCALE_WORKERS or E2E_WORKERS before it starts.`)
  return granted
}
