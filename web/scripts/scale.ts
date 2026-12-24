import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { availableParallelism, loadavg } from 'node:os'
import { fileURLToPath } from 'node:url'
import { findUnused } from '../scale/engines.ts'

const HELP = `Runs the browser tests of the room. Each run uses its own free port. The app is built only when its code is new on this machine.

  pnpm test:quick [spec...] [--browser <name>] [options]
      One browser, Firefox by default. Without a spec, it runs the most important tests, the ones without @nightly.
      With specs, it runs all their tests: pnpm test:quick papers editing
  pnpm test:merge [options]
      All tests in Firefox, and in WebKit and Chromium the ones that depend on the engine, see scale/engines.ts. The page has the fast clock of
      scale/clock.ts, so a busy machine makes this run slower and not red. It leaves out the tests that measure frames.
  pnpm test:scale [options]
      All tests in Firefox, WebKit, and Chromium, with the real clock. It waits until no other heavy run uses the machine.
  pnpm test:repeat <spec> [-g <title>] [--times <n>] [--browser <name>] [--workers <n>]
      Repeats tests, 10 times by default, and prints how often each test passed.

Other options go to Playwright, for example: -g <title>, --project=webkit.
Variables: SCALE_PORT (a fixed port), SCALE_URL (a server that runs already), SCALE_WORKERS (the tests at the same time),
SCALE_FULL=1 (all sizes of the window), SCALE_SPEED (how fast the clock of the page is while the room moves: 4, or 1 for test:scale and in the CI).`

interface Spec {
  title: string
  file: string
  tags: string[]
  tests: { projectName: string; annotations?: { type: string; description?: string }[]; results: { status: string; duration: number }[] }[]
}
interface Suite {
  specs?: Spec[]
  suites?: Suite[]
}

const web = fileURLToPath(new URL('..', import.meta.url))
const heavyRun = fileURLToPath(new URL('../../tools/heavy-run.sh', import.meta.url))
const results = `${web}node_modules/.scale/results.json`
// The CI draws with the processor, so one test uses all of it.
const defaultWorkers = process.env['CI'] ? 1 : Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)))

const [mode, ...rest] = process.argv.slice(2)
if (!mode || !['quick', 'merge', 'all', 'repeat'].includes(mode) || rest.includes('--help') || rest.includes('-h')) {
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

function playwright(options: string[], env: Record<string, string>, stdio: 'inherit' | 'pipe') {
  const command = ['exec', 'playwright', 'test', ...options]
  const run = spawnSync('pnpm', command, { cwd: web, env: { ...process.env, ...env }, stdio: ['ignore', stdio, 'inherit'], encoding: 'utf8', maxBuffer: 1 << 28 })
  if (run.error) throw run.error
  return { status: run.status ?? 1, output: run.stdout }
}

const minutes = (start: number) => `${((performance.now() - start) / 60_000).toFixed(1)} min`

const times = mode === 'repeat' ? takeCount('--times', 10) : 1
const workers = takeCount('--workers', mode === 'repeat' ? 1 : Number(process.env['SCALE_WORKERS'] ?? defaultWorkers))
const browser = take('--browser')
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

if (mode === 'all' && !process.env['CI'] && !process.env['HEAVY_RUN'] && existsSync(heavyRun)) {
  const again = [heavyRun, '--no-docker', '--name', `browser tests ${rest.join(' ')}`.trim(), '--', process.execPath, fileURLToPath(import.meta.url), mode, ...process.argv.slice(3)]
  process.exit(spawnSync('/bin/sh', again, { cwd: web, stdio: 'inherit' }).status ?? 1)
}

if (mode === 'merge') process.env['SCALE_TIER'] = 'merge'
// Without a graphics card, a frame needs more time than on the screen, so more frames would only make the tests slower.
process.env['SCALE_SPEED'] ??= process.env['CI'] || mode === 'all' ? '1' : '4'

// A list first: a wrong name of a spec fails here, and a part without tests doesn't start a server.
const list = playwright([...options, '--list', '--reporter=json'], {}, 'pipe')
if (list.status !== 0) {
  const { errors } = JSON.parse(list.output || '{"errors":[]}') as { errors: { message?: string }[] }
  for (const { message } of errors) console.error(message)
  process.exit(list.status)
}
const isAlone = ({ tags }: Spec) => tags.some((tag) => tag.replace('@', '') === 'alone')
const found = specsOf(JSON.parse(list.output) as Suite)
const unused = mode === 'merge' && !hasFilter && !hasProject && !browser ? findUnused(found.map(({ title }) => title)) : []
if (unused.length > 0) {
  console.error(`scale/engines.ts names tests that don't exist: ${unused.join(', ')}. Give it the new titles.`)
  process.exit(1)
}
// The measured tests are the first ones, because the load of the machine is still high after the other ones.
const parts = [
  { name: 'alone', count: mode === 'merge' ? 0 : found.filter(isAlone).length, workers: mode === 'repeat' ? workers : 1 },
  { name: 'parallel', count: found.filter((spec) => !isAlone(spec)).length, workers },
].filter(({ count }) => count > 0)

const start = performance.now()
let status = 0
const ran: Spec[] = []
for (const part of parts) {
  const [load = 0] = loadavg()
  if (part.name === 'alone' && load > availableParallelism() * 0.75) {
    console.warn(`The load of this machine is ${load.toFixed(1)}. The next tests measure frames, and a slow frame says nothing then.`)
  }
  console.log(`\n${String(part.count)} tests, ${part.workers === 1 ? 'one after the other' : `${String(part.workers)} at the same time`}`)
  const env = { SCALE_PART: part.name, PLAYWRIGHT_JSON_OUTPUT_FILE: results }
  const run = playwright([...options, `--workers=${String(part.workers)}`, '--reporter=list,json'], env, 'inherit')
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
for (const spec of ran) {
  for (const { projectName, annotations = [] } of spec.tests) {
    const reason = annotations.find(({ type, description = '' }) => type === 'skip' && description.startsWith('Not measured'))?.description
    if (reason) console.log(`NOT MEASURED [${projectName}] ${spec.file} › ${spec.title}. ${reason}`)
  }
}
console.log(`\n${status === 0 ? 'Passed' : 'FAILED'} after ${minutes(start)}.`)
process.exit(status)
