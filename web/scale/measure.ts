import { availableParallelism, loadavg } from 'node:os'
import { expect } from '@playwright/test'
import { test } from './room.ts'

/** The start of the reason of a skipped test. `scripts/scale.ts` and `tools/verify.sh` count these tests. */
export const NOT_MEASURED = 'Not measured'
/** One browser needs about 4 processors, so a higher load comes from other work. */
const MAX_LOAD = Number(process.env['SCALE_MAX_LOAD'] ?? availableParallelism() / 2)

/**
 * Checks a measured time. A good value is good at each load. A bad value counts only on a quiet machine. On a busy one, the test ends as
 * "not measured", because a failure from the load teaches nobody anything.
 *
 * Call it after all other checks of the test, because it can end the test.
 */
export function expectFaster(what: string, milliseconds: number, limit: number) {
  const [load = 0] = loadavg()
  const isBusy = load > MAX_LOAD
  test.skip(milliseconds >= limit && isBusy, `${NOT_MEASURED}: ${what} is ${milliseconds.toFixed(0)} ms, the limit is ${String(limit)} ms, and the load of the machine is ${load.toFixed(1)}.`)
  expect(milliseconds, what).toBeLessThan(limit)
}
