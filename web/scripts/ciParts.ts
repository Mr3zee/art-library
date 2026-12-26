import type { Suite } from './report.ts'

/** Seconds of each test on a runner of usual speed. The name of a test is its file and its titles, as in a test list of Playwright. */
export type Times = ReadonlyMap<string, number>

export interface Part {
  tests: string[]
  seconds: number
}

/** The CI runs this number of tests at the same time on one runner. */
const WORKERS = 2
/** The slowest runner of the first 30 jobs with a measurement needed this many times the time of a usual one. */
export const SLOWEST_RUNNER = 1.65
/** The runner prepares the packages and the browser before the tests, and it starts the server. */
const PREPARATION_MINUTES = 3

const SEPARATOR = ' › '
const average = (values: readonly number[]) => values.reduce((sum, each) => sum + each, 0) / values.length
const fileOf = (test: string) => test.slice(0, test.indexOf(SEPARATOR))

/** The names of all tests of a list. */
export function namesOf(suite: Suite, titles: readonly string[] = []): string[] {
  return [
    ...(suite.specs ?? []).map(({ title }) => [...titles, title].join(SEPARATOR)),
    ...(suite.suites ?? []).flatMap((each) => namesOf(each, [...titles, each.title ?? ''])),
  ]
}

/** A test without a time gets the average of its file, or of all tests when its file is new. */
export function estimate(tests: readonly string[], times: Times): Map<string, number> {
  const known = tests.filter((test) => times.has(test))
  const averageOf = (some: readonly string[]) => (some.length > 0 ? average(some.map((test) => times.get(test) ?? 0)) : null)
  const all = averageOf(known) ?? 1
  const files = new Map([...new Set(tests.map(fileOf))].map((file) => [file, averageOf(known.filter((test) => fileOf(test) === file)) ?? all]))
  return new Map(tests.map((test) => [test, times.get(test) ?? files.get(fileOf(test)) ?? all]))
}

/** Splits the tests into parts that need about the same time: the longest test comes first, and each one goes to the shortest part. */
export function split(tests: readonly string[], times: Times, count: number): Part[] {
  const parts = Array.from({ length: count }, (): Part => ({ tests: [], seconds: 0 }))
  // Each runner makes the split for itself, so the order must not depend on the language of the machine.
  const sorted = [...estimate(tests, times)].sort(([a, first], [b, second]) => second - first || (a < b ? -1 : 1))
  for (const [test, seconds] of sorted) {
    const shortest = parts.reduce((best, part) => (part.seconds < best.seconds ? part : best))
    shortest.tests.push(test)
    shortest.seconds += seconds
  }
  return parts
}

/** The minutes that the job of a part needs. */
export const minutesOf = (seconds: number, runner = 1) => PREPARATION_MINUTES + (seconds * runner) / WORKERS / 60

/** The lines of a file for `--test-list`. */
export function toTestList(tests: readonly string[], project: string): string {
  const wrong = tests.find((test) => test.split(SEPARATOR).some((each) => each.trim() !== each || each.includes('›')))
  if (wrong) throw new Error(`The CI can't select this test, because a title has the character "›" or a space at its end: ${wrong}`)
  return tests.map((test) => `[${project}]${SEPARATOR}${test}\n`).join('')
}

/** The times of the passed tests in the output of `gh run view <run> --log`, for each runner. */
export function readLog(log: string): Map<string, Times> {
  const jobs = new Map<string, Map<string, number>>()
  for (const line of log.split('\n')) {
    const { job, test, time, unit } = /^(?<job>room \(\d+\))\t.*✓ +\d+ \[\w+\] › scale\/(?<test>.+) \((?<time>[\d.]+)(?<unit>ms|s|m)\)\s*$/.exec(line)?.groups ?? {}
    if (!job || !test) continue
    const times = jobs.get(job) ?? new Map<string, number>()
    jobs.set(job, times)
    times.set(test.replace(/:\d+:\d+(?= › )/, ''), Number(time) * (unit === 'm' ? 60 : unit === 's' ? 1 : 0.001))
  }
  return jobs
}

/**
 * Adds the times of new runs. The runners aren't equally fast. So the times of each one are first divided by its speed: the median of the quotients of
 * its times and the known ones.
 *
 * @param tests all tests of the CI. The result has no other ones.
 */
export function learn(old: Times, jobs: Iterable<Times>, tests: readonly string[]): Times {
  const found = new Map<string, number[]>()
  for (const times of jobs) {
    const quotients = [...times].flatMap(([test, seconds]) => (old.has(test) ? [seconds / (old.get(test) ?? 1)] : [])).sort((a, b) => a - b)
    const speed = quotients.at(Math.floor(quotients.length / 2)) ?? 1
    for (const [test, seconds] of times) found.set(test, [...(found.get(test) ?? []), seconds / speed])
  }
  return new Map([...tests].sort().flatMap((test): [string, number][] => {
    const known = old.get(test)
    const values = [...(known === undefined ? [] : [known]), ...(found.get(test) ?? [])]
    return values.length > 0 ? [[test, Math.max(0.1, Math.round(average(values) * 10) / 10)]] : []
  }))
}
