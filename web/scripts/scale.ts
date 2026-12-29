import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { availableParallelism, loadavg } from 'node:os'
import { fileURLToPath } from 'node:url'
import { learn, minutesOf, namesOf, readLog, SLOWEST_RUNNER, split, toTestList, type Times } from './ciParts.ts'
import { report, type Spec, type Suite } from './report.ts'
import { serveRoom } from './serveRoom.ts'
import { COUNTS } from '../scale/counts.ts'
import { ENGINES } from '../scale/engines.ts'
import { NOT_IN_CI } from '../scale/notInCi.ts'
import { printsEachTest } from '../scale/reporters.ts'
import { findListProblem, patternOf } from '../scale/titles.ts'

const HELP = `Runs the browser tests of the room. Each run uses its own free port. The app is built only when its code is new on this machine.

  pnpm test:quick [spec...] [--browser <name>] [options]
      One browser, Firefox by default. Without a spec, it runs the most important tests, the ones without @nightly.
      With specs, it runs all their tests: pnpm test:quick papers editing
  pnpm test:budgets
      The tests that count the draw calls and the triangles of a frame, in WebKit, see scale/counts.ts.
  pnpm test:merge [options]
      All tests in Firefox, and in WebKit and Chromium the ones that depend on the engine, see scale/engines.ts. The page has the fast clock of
      scale/clock.ts, so a busy machine makes this run slower and not red. It leaves out the tests that measure frames.
  pnpm test:scale [options]
      All tests in Firefox, WebKit, and Chromium, with the real clock. It waits until no other heavy run uses the machine.
  pnpm test:names
      Checks that each title in scale/engines.ts, scale/notInCi.ts, and scale/counts.ts is the start of a test, and that each part of the CI job ends before its time
      limit. It only lists the tests: it starts no browser and takes no slot. test:merge checks the titles before its tests.
  pnpm test:times <log...>
      Adds the times of CI runs to scale/ciTimes.json. A log is the output of \`gh run view <run> --log\` in a file.
  pnpm test:repeat <spec> [-g <title>] [--times <n>] [--browser <name>] [--workers <n>]
      Repeats tests, 10 times by default, and prints how often each test passed.

A run prints its failures, one line for each skipped or flaky test, and its counts. REPORTER=list prints one line for each test, as in the CI.
Other options go to Playwright, for example: -g <title>, --project=webkit, --shard=1/3.
Each run takes slots from the budget of this machine, and it waits when none is free, see tools/slots.sh. It runs as many tests at the same time as
it has slots.
Variables: SCALE_PORT (a fixed port), SCALE_URL (a server that runs already), SCALE_WORKERS (the most tests at the same time),
SCALE_FULL=1 (all sizes of the window), SCALE_SPEED (how fast the clock of the page is while the room moves: 4, or 1 for test:scale and in the CI).`

const web = fileURLToPath(new URL('..', import.meta.url))
const heavyRun = fileURLToPath(new URL('../../tools/heavy-run.sh', import.meta.url))
const slots = fileURLToPath(new URL('../../tools/slots.sh', import.meta.url))
const results = `${web}node_modules/.scale/results.json`
const ciTimes = `${web}scale/ciTimes.json`
const readTimes = (): Times => new Map(Object.entries(JSON.parse(readFileSync(ciTimes, 'utf8')) as Record<string, number>))
const isSoftware = Boolean(process.env['CI'])
// Without a graphics card, a browser draws with all processors, and two tests use the time in which the other one waits.
const defaultWorkers = isSoftware ? Math.max(1, Math.floor(availableParallelism() / 2)) : Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)))

const [mode, ...rest] = process.argv.slice(2)
if (!mode || !['quick', 'budgets', 'merge', 'all', 'repeat', 'names', 'times'].includes(mode) || rest.includes('--help') || rest.includes('-h')) {
  console.log(HELP)
  process.exit(mode && rest.length > 0 ? 0 : 2)
}

/** Takes `--name value` or `--name=value` out of the arguments. */
function take(name: string) {
  const index = rest.findIndex((each) => each === name || each.startsWith(`${name}=`))
  if (index < 0) return null
  const [first = ''] = rest.splice(index, 1)
  if (first.includes('=')) return first.slice(name.length + 1)
  return rest.splice(index, 1)[0] ?? null
}

function takeCount(name: string, otherwise: number) {
  const text = take(name)
  const count = text === null ? otherwise : Number(text)
  if (Number.isInteger(count) && count > 0) return count
  console.error(`${name} needs a number above 0.`)
  process.exit(2)
}

const specsOf = (suite: Suite): Spec[] => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specsOf)]

let running: ChildProcess | null = null
let isPlaywright = false
// Without this, a stop of this script leaves the browsers running without slots.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    // A terminal sends its signal to the child too.
    if (running && signal === 'SIGINT' && process.stdin.isTTY) return
    // Playwright closes its browsers only for SIGINT.
    if (running) running.kill(isPlaywright ? 'SIGINT' : signal)
    process.exitCode = 130
    if (!running) process.exit()
  })
}

/** Starts this script again inside a command that waits for the machine, and ends as it ends. */
async function runInside(command: string, args: string[]): Promise<never> {
  const child = spawn(command, [...args, '--', process.execPath, fileURLToPath(import.meta.url), ...process.argv.slice(2)], { cwd: web, stdio: 'inherit' })
  running = child
  const code = await new Promise<number>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (each) => { resolve(each ?? 1) })
  })
  process.exit(code)
}

/** Runs Playwright without a package manager between, because that one doesn't pass each signal on. */
async function playwright(options: string[], env: Record<string, string>, stdio: 'inherit' | 'pipe') {
  const child = spawn(process.execPath, [`${web}node_modules/@playwright/test/cli.js`, 'test', ...options], { cwd: web, env: { ...process.env, ...env }, stdio: ['ignore', stdio, 'inherit'] })
  running = child
  isPlaywright = true
  let output = ''
  child.stdout?.setEncoding('utf8').on('data', (text: string) => { output += text })
  const status = await new Promise<number>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => { resolve(code ?? 1) })
  })
  running = null
  // A signal came during the run.
  if (process.exitCode === 130) process.exit()
  return { status, output }
}

const minutes = (start: number) => `${((performance.now() - start) / 60_000).toFixed(1)} min`

const times = mode === 'repeat' ? takeCount('--times', 10) : 1
const granted = Number(process.env['TEST_SLOTS_GRANTED'] ?? Infinity)
const workers = Math.min(granted, takeCount('--workers', mode === 'repeat' ? 1 : Number(process.env['SCALE_WORKERS'] ?? defaultWorkers)))
const browser = take('--browser')
// An option can leave tests out of the list, and then an entry looks wrong.
if (mode === 'names' && process.argv.length > 3) {
  console.error('pnpm test:names takes no options.')
  process.exit(2)
}
if (mode === 'budgets') rest.push('--project=webkit', '--grep', patternOf(COUNTS).source)
const hasProject = rest.some((each) => each.startsWith('--project'))
// Playwright looks for a filter in the whole path. The name of a worktree can have the same word, so a name becomes a path.
const options = rest.map((each) => (existsSync(`${web}scale/${each}.spec.ts`) ? `/web/scale/${each}\\.spec\\.ts` : each))
if (browser) options.push(`--project=${browser}`)
else if ((mode === 'quick' || mode === 'repeat') && !hasProject) options.push('--project=firefox')
// Without a filter, the quick tier is the subset of the pull requests.
const hasFilter = rest.some((each) => !each.startsWith('--project'))
if (mode === 'quick' && !hasFilter) options.push('--grep-invert=@nightly')
if (mode === 'repeat') {
  if (!hasFilter) {
    console.error('Name a spec or a title: pnpm test:repeat objects -g "the lamp"')
    process.exit(2)
  }
  options.push(`--repeat-each=${String(times)}`)
}

async function listSuite(options: string[], env: Record<string, string>) {
  const list = await playwright([...options, '--list', '--reporter=json'], env, 'pipe')
  if (list.status === 0) return JSON.parse(list.output) as Suite
  const { errors } = JSON.parse(list.output || '{"errors":[]}') as { errors: { message?: string }[] }
  for (const { message } of errors) console.error(message)
  process.exit(list.status)
}
/** The tests of the first or of the second part of a run. */
const listOf = async (part: string, needsTests: boolean) => specsOf(await listSuite([...options, ...(needsTests ? [] : ['--pass-with-no-tests'])], { SCALE_PART: part }))
const CI_PROJECT = 'chromium'
/** The names of all tests of the CI. */
const listCi = async () => namesOf(await listSuite([`--project=${CI_PROJECT}`], { CI: 'true', SCALE_PART: '' }))

/** Ends the run when a part of the CI needs more than the time limit of its job. */
async function checkCiParts() {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const job = workflow.slice(workflow.search(/^ {2}room:$/m))
  const limit = Number(/timeout-minutes: (\d+)/.exec(job)?.[1])
  const count = Number(/--shard=\S*\s*matrix\.part\s*\S*\/(\d+)/.exec(job)?.[1])
  const matrix = /part: \[([\d, ]+)\]/.exec(job)?.[1]
  if (!(limit > 0) || !(count > 0) || matrix !== Array.from({ length: count }, (_, index) => index + 1).join(', ')) {
    console.error('The job "room" in .github/workflows/ci.yml has no time limit, or its list of parts doesn\'t fit its --shard.')
    process.exit(1)
  }
  const tests = await listCi()
  const times = readTimes()
  const seconds = Math.max(...split(tests, times, count).map((part) => part.seconds))
  const slow = Math.round(minutesOf(seconds, SLOWEST_RUNNER))
  const news = tests.filter((test) => !times.has(test)).length
  console.log(`The CI has ${String(tests.length)} tests in ${String(count)} parts. A part needs about ${String(Math.round(minutesOf(seconds)))} min, and ${String(slow)} min on the slowest runner. The limit is ${String(limit)} min.${news > 0 ? ` ${String(news)} tests have no measured time yet, see pnpm test:times.` : ''}`)
  if (slow < limit) return
  console.error(`The CI would stop its longest part. Add parts to the job "room" in .github/workflows/ci.yml: in \`matrix.part\` and in \`--shard\`.`)
  process.exit(1)
}

/** Ends the run when a list of titles names a test that doesn't exist. `found` has all tests. */
function checkLists(found: Spec[]) {
  const problem = findListProblem([['engines.ts', ENGINES], ['notInCi.ts', NOT_IN_CI], ['counts.ts', COUNTS]], found.map(({ title }) => title))
  if (!problem) return
  console.error(problem)
  process.exit(1)
}

// A list starts no test, so it needs no slots. The CI leaves out the tests of notInCi.ts, so the list is not the one of the CI.
if (mode === 'names') {
  process.env['CI'] = ''
  checkLists(await listOf('', true))
  await checkCiParts()
  process.exit(0)
}
if (mode === 'times') {
  const jobs = rest.flatMap((file) => [...readLog(readFileSync(file, 'utf8')).values()])
  if (jobs.length === 0) {
    console.error('Name a file with the output of `gh run view <run> --log`. It has no time of a room test.')
    process.exit(1)
  }
  writeFileSync(ciTimes, `${JSON.stringify(Object.fromEntries(learn(readTimes(), jobs, await listCi())), null, 2)}\n`)
  console.log(`scale/ciTimes.json has the times of ${String(jobs.length)} more runners. Look at it with pnpm test:names.`)
  process.exit(0)
}

if (mode === 'all' && !process.env['CI'] && !process.env['HEAVY_RUN'] && existsSync(heavyRun)) {
  await runInside(heavyRun, ['--no-docker', '--name', `browser tests ${rest.join(' ')}`.trim()])
}
// The lock of the heavy runs comes first and the slots second, in each script. The other order can block two runs for ever.
if (!process.env['TEST_SLOTS_GRANTED']) {
  await runInside(slots, ['run', '--slots', String(workers), '--min', String(Math.ceil(workers / 2)), '--name', `${mode} ${rest.join(' ')}`.trim()])
}

if (mode === 'merge') process.env['SCALE_TIER'] = 'merge'
// Playwright gives each part the same number of tests, but one test needs from 1 second to 7 minutes in the CI. So the CI selects the tests of its part.
const shard = options.findIndex((each) => each.startsWith('--shard='))
if (process.env['CI'] && shard >= 0) {
  const [part = 0, count = 0] = options[shard]?.slice('--shard='.length).split('/').map(Number) ?? []
  const own = Number.isInteger(count) && count > 0 ? split(await listCi(), readTimes(), count).at(part - 1) : undefined
  if (!own || !(part >= 1 && part <= count)) {
    console.error('The CI needs a part such as --shard=1/14.')
    process.exit(2)
  }
  const list = `${web}node_modules/.scale/part.txt`
  mkdirSync(`${web}node_modules/.scale`, { recursive: true })
  writeFileSync(list, toTestList(own.tests, CI_PROJECT))
  options[shard] = `--test-list=${list}`
  console.log(`Part ${String(part)} of ${String(count)} has ${String(own.tests.length)} tests. It needs about ${String(Math.round(minutesOf(own.seconds)))} min on a usual runner.`)
}
// Without a graphics card, a frame needs more time than on the screen, so more frames would only make the tests slower.
process.env['SCALE_SPEED'] ??= process.env['CI'] || mode === 'all' ? '1' : '4'

// A list first: a wrong name of a spec fails here, and a part without tests doesn't start.
const found = await listOf('', true)
if (mode === 'merge' && !hasFilter && !hasProject && !browser) checkLists(found)
// The measured tests are the first ones, because the load of the machine is still high after the other ones.
const parts = [
  { name: 'alone', count: mode === 'merge' ? 0 : (await listOf('alone', false)).length, workers: mode === 'repeat' ? workers : 1 },
  { name: 'parallel', count: (await listOf('parallel', false)).length, workers },
].filter(({ count }) => count > 0)

const start = performance.now()
let status = 0
const ran: Spec[] = []
const server = process.env['SCALE_URL'] ? null : await serveRoom()
const url = process.env['SCALE_URL'] ?? server?.url ?? ''

/** The time limits of the tests depend on the speed of a computer without a graphics card. */
let frameMs = 0
if (isSoftware) {
  const speed = spawnSync(process.execPath, [`${web}scale/speed.ts`, url], { cwd: web, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  frameMs = Number(speed.stdout.trim() || NaN)
  if (speed.status !== 0 || !(frameMs > 0)) {
    server?.stop()
    console.error('The room draws no motion on this computer, so the tests can\'t run.')
    process.exit(1)
  }
  console.log(`This computer has no graphics card. One frame of a motion with 2,000 books takes ${String(frameMs)} ms.`)
}
for (const part of parts) {
  const [load = 0] = loadavg()
  if (part.name === 'alone' && load > availableParallelism() * 0.75) {
    console.warn(`The load of this machine is ${load.toFixed(1)}. The next tests measure frames, and a slow frame says nothing then.`)
  }
  console.log(`\n${String(part.count)} tests, ${part.workers === 1 ? 'one after the other' : `${String(part.workers)} at the same time`}`)
  const env = {
    SCALE_URL: url,
    SCALE_PART: part.name,
    PLAYWRIGHT_JSON_OUTPUT_FILE: results,
    // The second part must not delete the traces of the first one.
    SCALE_RESULTS: `node_modules/.scale/results/${part.name}`,
    // Tests at the same time share the processors.
    ...(frameMs > 0 ? { SCALE_FRAME_MS: String(frameMs * part.workers) } : {}),
  }
  if (existsSync(results)) unlinkSync(results)
  const run = await playwright([...options, `--workers=${String(part.workers)}`, `--reporter=${printsEachTest ? 'list,json' : 'dot,json,./scale/quiet.ts'}`], env, 'inherit')
  status = Math.max(status, run.status)
  if (existsSync(results)) ran.push(...specsOf(JSON.parse(readFileSync(results, 'utf8')) as Suite))
}

if (mode === 'repeat') {
  const rates = new Map<string, { passed: number; count: number }>()
  for (const spec of ran) {
    for (const test of spec.tests) {
      const name = `[${test.projectName}] ${spec.file} › ${spec.title}`
      const rate = rates.get(name) ?? { passed: 0, count: 0 }
      rates.set(name, rate)
      rate.count += 1
      if (test.results.at(-1)?.status === 'passed') rate.passed += 1
    }
  }
  console.log('\nPassed:')
  for (const [name, { passed, count }] of rates) console.log(`  ${String(passed)} of ${String(count)} (${String(Math.round((passed / count) * 100))}%)  ${name}`)
}
server?.stop()
const text = report(ran, printsEachTest)
if (text) console.log(`\n${text}`)
const summary = process.env['GITHUB_STEP_SUMMARY']
if (summary && text) appendFileSync(summary, `### Room tests\n\n\`\`\`\n${text}\n\`\`\`\n`)
for (const spec of ran) {
  for (const { projectName, annotations = [] } of spec.tests) {
    const reason = annotations.find(({ type, description = '' }) => type === 'skip' && description.startsWith('Not measured'))?.description
    if (reason) console.log(`NOT MEASURED [${projectName}] ${spec.file} › ${spec.title}. ${reason}`)
  }
}
console.log(`\n${status === 0 ? 'Passed' : 'FAILED'} after ${minutes(start)}.`)
process.exit(status)
