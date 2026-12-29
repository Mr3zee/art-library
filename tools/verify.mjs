// Runs the checks of a merge or of a night, and prints one summary. `tools/verify.sh --help` describes it.
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquire, isMainCheckout, readBudget } from './slots.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const web = join(root, 'web')
const heavy = ['tools/heavy-run.sh', '--name']
let name = `al-${root.split('/').filter(Boolean).at(-1).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

const at = process.argv.indexOf('--project')
if (at > 0) name = process.argv.splice(at, 2)[1] ?? ''
if (!/^al-[a-z0-9-]+$/.test(name)) {
  console.error('The name of a project starts with "al-", and then it has a-z, 0-9, and "-".')
  process.exit(2)
}

/**
 * The parts. The parts of one stage run at the same time, and a stage starts when the one before it is over.
 *
 * `needs`: a file without which the part doesn't exist in this version of the repository.
 */
const PARTS = [
  { id: 'package', stage: 0, tier: 'merge', what: 'The guard of the root against pnpm and npm, the Kotlin package for the web app, and the npm packages', commands: [['node', 'tools/check-root-guard.mjs'], ['tools/setup-worktree.sh']] },
  { id: 'ids', stage: 1, tier: 'merge', what: 'The IDs in the docs', commands: [['node', 'tools/check-ids.mjs'], ['node', 'tools/check-history.mjs']] },
  { id: 'site', stage: 1, tier: 'merge', what: 'The documentation website: build, links, commands, settings, objects, colors', cwd: join(root, 'site'), commands: [['pnpm', 'install', '--frozen-lockfile'], ['pnpm', 'test']] },
  { id: 'gradle', stage: 1, tier: 'merge', what: 'Kotlin: build and all tests except the slow and the timed ones', commands: [['./gradlew', 'build', '-x', 'timingTest', '--continue', '--console=plain']] },
  { id: 'web', stage: 1, tier: 'merge', what: 'Web: lint, types, test names in the lists, unit tests, build', cwd: web, commands: [['pnpm', 'lint'], ['pnpm', 'typecheck'], ['pnpm', 'test:names'], ['pnpm', 'test'], ['pnpm', 'build']] },
  { id: 'room', stage: 1, tier: 'merge-only', what: 'Room: all tests in Firefox, the ones that depend on the engine also in WebKit and Chromium, with the fast clock', cwd: web, commands: [['pnpm', 'test:merge']] },
  { id: 'budgets', stage: 1, tier: 'optional', what: 'Room: the draw calls and the triangles of a frame, in WebKit. The part room has these tests too', cwd: web, commands: [['pnpm', 'test:budgets']] },
  { id: 'e2e', stage: 2, tier: 'optional', what: 'The shortest user stories in Firefox on a real instance', commands: [['tools/e2e.sh', '--project', `${name}-e2e`, '--smoke']] },
  { id: 'slow', stage: 2, tier: 'nightly', what: 'Kotlin: the slow tests', commands: [['./gradlew', 'slowTest', '--continue', '--console=plain']] },
  { id: 'stress', stage: 2, tier: 'nightly', what: 'Room without a browser: random actions with a fixed list of seeds, see web/headless', cwd: web, commands: [['pnpm', 'test:stress']] },
  { id: 'timing', stage: 3, tier: 'nightly', what: 'Kotlin: the timed tests, one after the other, on a quiet machine', commands: [[...heavy, 'timing tests', '--', './gradlew', 'timingTest', '--continue', '--max-workers=1', '--console=plain']] },
  { id: 'room-full', stage: 4, tier: 'nightly', what: 'Room: all tests, all sizes of the window, and the stress test in three browsers, with the real clock', cwd: web, commands: [['pnpm', 'test:scale:full']] },
  { id: 'smoke', stage: 5, tier: 'nightly', what: 'Images and a new instance, with separate services and with one container', commands: [['tools/smoke-stack.sh', '--project', `${name}-smoke`], ['tools/smoke-stack.sh', '--project', `${name}-smoke`, '--all-in-one']] },
  { id: 'e2e-full', stage: 6, tier: 'nightly', what: 'All user stories in the browsers on a real instance, without and with a proxy, and with separate services', commands: [['tools/e2e.sh', '--project', `${name}-e2e`], ['tools/e2e.sh', '--project', `${name}-e2e`, '--services']] },
  { id: 'backup', stage: 6, tier: 'nightly', what: 'Backup, restore, and upgrade', commands: [['deploy/backup-test.sh', '--project', `${name}-backup`], ['deploy/backup-test.sh', '--project', `${name}-backup`, '--all-in-one']] },
  { id: 'two-instances', stage: 7, tier: 'nightly', what: 'Two instances through each reverse proxy', commands: ['caddy', 'nginx', 'traefik'].map((proxy) => ['deploy/two-instances-test.sh', '--project', `${name}-two`, '--proxy', proxy]) },
  { id: 'ci-like', stage: 8, tier: 'nightly', what: 'Room as the CI runs it, without a graphics card', needs: 'tools/ci-like.sh', commands: [['tools/ci-like.sh', '--name', `${name}-ci`]] },
]

/** With 7 slots, the room runs 5 tests at the same time, and with 4 or 5 slots only 3. Then it takes 44 minutes and not 26. */
const SMALLEST_START = 7
/** After this wait, a slow run is better than none. */
const FULL_START_MS = 15 * 60_000
/** The room needs 2 slots or more, and Gradle and the unit tests need one each. */
const SMALLEST_START_LATER = 4

const HELP = `Usage: tools/verify.sh [--nightly] [--only PART[,PART...]] [--fresh] [--one-by-one] [--project NAME]

Checks everything that a merge can break. The coordinator runs it on \`main\` one time after a batch of merges. It needs about 10 to 25
minutes. At the end, it prints each part with its result and its time, the slowest specs of the room, the failed tests, and the
log files. It ends with code 1 when a part fails.

  --nightly      All tests of the repository. It needs some hours. Start it when nobody else uses the machine.
  --only PARTS   Only these parts of the lists below. A worktree needs this option: only the main checkout runs the complete check.
  --fresh        Gradle runs all tests again. Without it, a module whose code has the same inputs as an earlier run takes the result from
                 the build cache. --nightly does it too.
  --one-by-one   Not two parts at the same time.
  --project NAME The start of the names of the Compose projects. The default is "al-" and the name of this directory.
  --help         This text.

The parts of a merge:
${PARTS.filter(({ tier }) => tier === 'merge' || tier === 'merge-only').map(line).join('\n')}

The parts that run only with --only:
${PARTS.filter(({ tier }) => tier === 'optional').map(line).join('\n')}

The parts of a night. It also has the parts of a merge, except \`room\`:
${PARTS.filter(({ tier }) => tier === 'nightly').map(line).join('\n')}

A test that measures a time says "not measured" when it misses its limit on a busy machine. The summary counts these tests, and they are
no failures. The logs are in build/verify.

With the part room, it takes two thirds of the budget of test workers before the first tests, and its parts share them. It waits until ${SMALLEST_START}
of them are free, because the room takes much longer with fewer. After ${FULL_START_MS / 60_000} minutes, it starts with ${SMALLEST_START_LATER} or more. The summary says how long it
waited. Without room, each part takes only the slots that its own tests use. A complete nightly run takes the whole budget when it is free,
and it starts with two thirds or more. In the main checkout, it goes before the other runs that wait. In a worktree, it waits like each other
run. See tools/slots.sh.
`

function line({ id, what }) {
  return `  ${id.padEnd(14)} ${what}`
}

const args = process.argv.slice(2)
let only = null
let isNightly = false
let isOneByOne = false
let isFresh = false
while (args.length > 0) {
  const arg = args.shift()
  if (arg === '--help' || arg === '-h') {
    process.stdout.write(HELP)
    process.exit(0)
  } else if (arg === '--nightly') isNightly = true
  else if (arg === '--one-by-one') isOneByOne = true
  else if (arg === '--fresh') isFresh = true
  else if (arg === '--only') only = (args.shift() ?? '').split(',').filter(Boolean)
  else {
    process.stderr.write(HELP)
    process.exit(2)
  }
}
const unknown = only?.filter((id) => PARTS.every((part) => part.id !== id)) ?? []
if (unknown.length > 0 || only?.length === 0) {
  console.error(`Unknown part: ${unknown.join(', ') || '(none)'}. The parts are: ${PARTS.map(({ id }) => id).join(', ')}.`)
  process.exit(2)
}

if (!only && !isMainCheckout(root)) {
  console.error(`The complete merge check belongs to the coordinator, and it runs on \`main\` after the merge. In a worktree, run these checks:

  tools/verify.sh --only package,ids,site,web,budgets
  pnpm test:quick <the specs that you touched, and the ones that your brief names>   (in web/)

Run \`tools/verify.sh --only room\` only when your brief names it.`)
  process.exit(2)
}

const chosen = PARTS.filter((part) => (only ? only.includes(part.id) : part.tier === 'merge' || part.tier === (isNightly ? 'nightly' : 'merge-only')))
const needsDocker = chosen.some(({ id }) => !['ids', 'site', 'web', 'package', 'budgets', 'room', 'room-full', 'stress'].includes(id))
if (needsDocker && spawnSync('tools/docker-space.sh', ['--check'], { cwd: root, stdio: 'inherit' }).status !== 0) process.exit(1)

const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim()
const commit = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain') ? ' with uncommitted changes' : ''}`
const started = new Date()
const logs = join(root, 'build/verify', started.toISOString().slice(0, 19).replace(/[:T]/g, '-'))
mkdirSync(logs, { recursive: true })

const minutes = (milliseconds) => {
  const seconds = Math.round(milliseconds / 1000)
  return `${String(Math.floor(seconds / 60)).padStart(3)}:${String(seconds % 60).padStart(2, '0')}`
}
const load = () => loadavg()[0].toFixed(0)

/** Only the tests of the tools set these. A Gradle daemon serves all worktrees, so the commands never get them. */
const TEST_VARIABLES = ['TEST_SLOTS_DIR', 'TEST_SLOTS_POLL_MS', 'TEST_SLOTS_LINE_MS']
const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !TEST_VARIABLES.includes(name)))

/** The processes that run now. A stop of this script stops them too. */
const running = new Set()
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    for (const child of running) child.kill(signal)
    process.exit(130)
  })
}

function run([command, ...rest], cwd, log) {
  return new Promise((resolve) => {
    log.write(`\n$ ${[command, ...rest].join(' ')}\n`)
    const child = spawn(command, rest, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...environment, ...slotsEnv, FORCE_COLOR: '0', REPORTER: 'list' } })
    running.add(child)
    for (const stream of [child.stdout, child.stderr]) stream.pipe(log, { end: false })
    child.once('error', (error) => {
      log.write(`${error.message}\n`)
      resolve(127)
    })
    child.once('close', (code) => {
      running.delete(child)
      resolve(code ?? 1)
    })
  })
}

/** The failed tests of the Gradle tasks, from the reports that this run wrote. */
function failedInGradle(since, tasks) {
  const modules = ['services', 'shared'].flatMap((group) => readdirSync(join(root, group)).map((module) => join(root, group, module))).concat(join(root, 'proto'))
  return modules.flatMap((module) => {
    const results = join(module, 'build/test-results')
    if (!existsSync(results)) return []
    return readdirSync(results).filter(tasks).flatMap((task) => {
      const directory = join(results, task)
      if (!statSync(directory).isDirectory()) return []
      return readdirSync(directory).filter((file) => file.endsWith('.xml') && statSync(join(directory, file)).mtimeMs >= since).flatMap((file) =>
        [...readFileSync(join(directory, file), 'utf8').matchAll(/<testcase name="([^"]*)" classname="([^"]*)"[^>]*[^/]>\s*<(?:failure|error)/g)].map(([, test, type]) => `${type.split('.').at(-1)}.${test}  (${task})`))
    })
  })
}

const SLOWEST_SPECS = 10
const SECONDS = { ms: 0.001, s: 1, m: 60 }

/**
 * Where the time of the room tests goes, from the lines of a log, or null without such a test. It adds the times of the tests in all browsers.
 * With fewer tests at the same time, the part takes longer and the sums don't. So the line has both numbers.
 */
function describeSpecs(lines) {
  const sums = new Map()
  for (const text of lines) {
    const [, spec, time, unit] = /^\s+[✓✘]\s+\d+ \[\w+\] › scale\/(\S+?)\.spec\.ts:.* \(([\d.]+)(ms|s|m)\)$/.exec(text) ?? []
    if (spec) sums.set(spec, (sums.get(spec) ?? 0) + Number(time) * SECONDS[unit])
  }
  if (sums.size === 0) return null
  const inMinutes = (seconds) => (seconds / 60).toFixed(1)
  const workers = lines.flatMap((text) => /^\d+ tests, (.* at the same time|one after the other)$/.exec(text)?.[1] ?? []).join(', then ')
  const slowest = [...sums].sort(([, a], [, b]) => b - a).slice(0, SLOWEST_SPECS).map(([spec, seconds]) => `${spec} ${inMinutes(seconds)}`)
  return `${inMinutes([...sums.values()].reduce((sum, each) => sum + each, 0))} min of tests, ${workers}. Slowest specs, in minutes: ${slowest.join(', ')}`
}

/** What a log says about the tests of the browsers and of Node, and about the failed tasks of Gradle. */
function readLog(file) {
  const lines = readFileSync(file, 'utf8').replace(/\u001b\[[0-9;]*m/g, '').split('\n')
  return {
    failed: [...new Set(lines.flatMap((text) => {
      const test = /^\s+✘\s+\d+ (\[.*)$/.exec(text)?.[1] ?? /^✖ (?!failing tests)(.*)$/.exec(text)?.[1] ?? /^> Task (\S+) FAILED$/.exec(text)?.[1]
      return test ? [test] : []
    }))],
    notMeasured: lines.filter((text) => text.startsWith('NOT MEASURED ')).map((text) => text.slice('NOT MEASURED '.length)),
    specs: describeSpecs(lines),
  }
}

/** The parts whose tests share the slots of this run. The parts of the later stages take their own ones. */
const SHARING = ['gradle', 'web', 'room', 'e2e', 'slow', 'stress']
const LAST_SHARED_STAGE = 2
/** Without the room, the parts take their own slots: `pnpm test` and each test task of Gradle ask for what they use. */
const hasShare = chosen.some(({ id }) => id === 'room') || (isNightly && !only)
let slots = null
let slotsEnv = {}
let waitForSlots = ''
async function takeSlots() {
  const budget = await readBudget()
  const share = Math.ceil((budget * 2) / 3)
  const least = isNightly ? share : Math.min(SMALLEST_START, share)
  try {
    slots = await acquire({ want: isNightly ? budget : share, least, later: isNightly ? null : { least: SMALLEST_START_LATER, after: FULL_START_MS }, name: `tools/verify.sh${isNightly ? ' --nightly' : ''}`, isShared: true, say: (line) => { console.log(line) } })
  } catch (error) {
    console.error(error.message)
    process.exit(75)
  }
  waitForSlots = `waited ${minutes(slots.waited).trim()} for ${slots.count < least ? `${String(least)} slots, then started with ${String(slots.count)}` : `${String(slots.count)} slots`}`
  // The room is the longest part. With these shares, it needs about as long as Gradle and the unit tests on the other slots.
  slotsEnv = { ...slots.env, SCALE_WORKERS: String(Math.max(1, Math.floor(slots.count * 0.75))) }
  console.log(`${String(slots.count)} of ${String(budget)} test slots, ${waitForSlots}, load ${load()}`)
}

const results = []
async function check(part) {
  const file = join(logs, `${part.id}.log`)
  if (part.needs && !existsSync(join(root, part.needs))) {
    results.push({ part, state: 'missing', time: 0, file: null, failed: [], notMeasured: [], note: `${part.needs} doesn't exist here` })
    return
  }
  const log = createWriteStream(file)
  const start = Date.now()
  console.log(`${part.id}: started, load ${load()}`)
  let code = 0
  // A failure of one command doesn't hide the results of the next one.
  const commands = part.commands.map((command) => [
    ...command,
    ...(command.includes('./gradlew') && slots && !command.some((each) => each.startsWith('--max-workers')) ? [`--max-workers=${String(slots.count)}`] : []),
    ...(command.includes('./gradlew') && (isFresh || isNightly) ? ['--no-build-cache', '--rerun-tasks'] : []),
  ])
  for (const command of commands) code = Math.max(code, await run(command, part.cwd ?? root, log))
  await new Promise((resolve) => log.end(resolve))
  const { failed, notMeasured, specs } = readLog(file)
  if (part.commands.some((command) => command.includes('./gradlew'))) {
    const tasks = part.id === 'gradle' ? (task) => !['slowTest', 'timingTest'].includes(task) : (task) => task === `${part.id}Test`
    failed.push(...failedInGradle(start, tasks))
  }
  results.push({ part, state: code === 0 ? 'passed' : 'FAILED', time: Date.now() - start, file, failed: code === 0 ? [] : failed, notMeasured, specs, note: `load ${load()}` })
  console.log(`${part.id}: ${code === 0 ? 'passed' : 'FAILED'} after ${minutes(Date.now() - start).trim()}`)
}

console.log(`${isNightly ? 'Nightly tier' : 'Merge tier'} on ${commit}, load ${load()}. The logs are in ${logs}.`)
for (const stage of [...new Set(chosen.map((part) => part.stage))]) {
  const parts = chosen.filter((part) => part.stage === stage)
  if (hasShare && !slots && parts.some(({ id }) => SHARING.includes(id))) await takeSlots()
  // The later parts wait for the lock of the heavy runs. A run that has the lock can wait for these slots, so nobody holds both here.
  if (slots && stage > LAST_SHARED_STAGE) {
    slots.release()
    slots = null
    slotsEnv = {}
  }
  if (isOneByOne) for (const part of parts) await check(part)
  else await Promise.all(parts.map(check))
  // Without the package, the web app has no code to check.
  if (results.some(({ part, state }) => part.id === 'package' && state === 'FAILED')) break
}

console.log(`\n${only ? `Parts ${only.join(', ')}` : isNightly ? 'Nightly tier' : 'Merge tier'} on ${commit}`)
for (const { part, state, time, failed, notMeasured, specs, note, file } of results) {
  console.log(`  ${state.padEnd(8)}${minutes(time)}  ${part.id.padEnd(14)} ${note}`)
  if (specs) console.log(`             ${SHARING.includes(part.id) && waitForSlots ? `${waitForSlots}; ` : ''}${specs}`)
  for (const test of failed) console.log(`             ${test}`)
  if (state === 'FAILED') console.log(`             log: ${file}`)
  for (const test of notMeasured) console.log(`             not measured: ${test}`)
}
const skipped = chosen.filter((part) => results.every((result) => result.part !== part))
for (const { id } of skipped) console.log(`  not run         ${id}`)
const count = results.reduce((sum, { notMeasured }) => sum + notMeasured.length, 0)
if (count > 0) console.log(`${String(count)} tests not measured under load. The nightly tier on a quiet machine measures them.`)
const isGood = skipped.length === 0 && results.every(({ state }) => state !== 'FAILED')
console.log(`${isGood ? 'PASSED' : 'FAILED'} after ${minutes(Date.now() - started.getTime()).trim()}. Logs: ${logs}`)
process.exit(isGood ? 0 : 1)
