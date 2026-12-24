import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { grantedSlots } from './scripts/slots.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const tool = join(root, 'tools/slots.mjs')
const sleep = (milliseconds: number) => new Promise((resolve) => { setTimeout(resolve, milliseconds) })

/** A budget of its own for one test, with the runs as real processes. */
function budget(count: number) {
  const directory = mkdtempSync(join(tmpdir(), 'slots-test-'))
  // These tests run inside a run with slots.
  const outer = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('TEST_SLOTS')))
  const env = { ...outer, TEST_SLOTS_DIR: directory, TEST_SLOTS_POLL_MS: '50', TEST_SLOTS_LINE_MS: '200' }
  const call = (...args: string[]) => spawnSync(process.execPath, [tool, ...args], { env, encoding: 'utf8', timeout: 20_000 })
  assert.equal(call('set', String(count)).status, 0)
  const file = join(directory, 'slots.db')
  const children: ChildProcess[] = []
  after(async () => {
    // After a failed test, its runs still live, and the process of the tests would wait for them.
    await Promise.all(children.filter(({ exitCode, signalCode }) => exitCode === null && signalCode === null).map((child) => new Promise((resolve) => {
      child.once('close', resolve)
      child.kill('SIGKILL')
    })))
    unlinkSync(file)
    rmdirSync(directory)
  })

  /** A run that holds its slots until `end`. */
  function start(name: string, options: string[], extra: NodeJS.ProcessEnv = {}) {
    const child = spawn(process.execPath, [tool, 'hold', '--name', name, ...options], { env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'pipe'] })
    children.push(child)
    const run = { child, output: '', granted: 0, closed: new Promise<number | null>((resolve) => { child.once('close', resolve) }), end: () => { child.stdin.end() } }
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (text: string) => {
        run.output += text
        run.granted = Number(/^GRANTED (\d+)$/m.exec(run.output)?.[1] ?? 0)
      })
    }
    return run
  }
  function query<T>(sql: string) {
    const db = new DatabaseSync(file, { timeout: 10_000 })
    const rows = db.prepare(sql).all() as T[]
    db.close()
    return rows
  }
  const names = () => query<{ name: string }>('SELECT name FROM runs ORDER BY id').map(({ name }) => name)
  /** Writes the row of a run that a crashed process left. */
  function leave(name: string, pid: number, started: string) {
    query(`INSERT INTO runs (scope, name, place, want, least, priority, asked, granted, since, pid, started) VALUES (0, '${name}', 'elsewhere', 2, 1, 0, 0, 2, ${String(Date.now())}, ${String(pid)}, '${started}')`)
  }
  return { env, call, start, names, query, leave }
}

async function until(what: string, isTrue: () => boolean) {
  const start = Date.now()
  while (!isTrue()) {
    assert.ok(Date.now() - start < 20_000, `never: ${what}`)
    await sleep(20)
  }
}

void test('a run gets the free slots, and the next ones wait in the order of their requests', async () => {
  const { start, names } = budget(3)
  const first = start('first', ['--slots', '2'])
  await until('the first run starts', () => first.granted === 2)
  const second = start('second', ['--slots', '6'])
  await until('the second run gets the rest', () => second.granted === 1)
  const third = start('third', ['--slots', '2', '--min', '2'])
  await until('the third run waits', () => names().includes('third'))
  // One slot is enough for this one, but it came later.
  const fourth = start('fourth', [])
  await until('the fourth run waits', () => names().includes('fourth'))
  second.end()
  await second.closed
  await until('the fourth run sees the free slot', () => fourth.output.includes('2 of 3 in use'))
  assert.equal(fourth.granted, 0)
  first.end()
  await until('both runs start', () => third.granted === 2 && fourth.granted === 1)
  for (const run of [third, fourth]) run.end()
  await Promise.all([third.closed, fourth.closed])
  assert.deepEqual(names(), [])
})

void test('the check of the coordinator goes before the runs that wait', async () => {
  const { start, names } = budget(2)
  const holder = start('holder', ['--slots', '2'])
  await until('the holder starts', () => holder.granted === 2)
  const early = start('early', ['--slots', '2'])
  await until('the early run waits', () => names().includes('early'))
  const check = start('check', ['--slots', '2'], { TEST_SLOTS_FIRST: '1' })
  await until('the check waits', () => names().includes('check'))
  holder.end()
  await until('the check starts', () => check.granted === 2)
  assert.equal(early.granted, 0)
  check.end()
  await until('the early run starts', () => early.granted === 2)
  early.end()
  await early.closed
})

void test('a run whose process is gone loses its slots, also when another process has its ID', async () => {
  const { start, names, leave } = budget(2)
  const gone = spawnSync(process.execPath, ['--version']).pid
  leave('gone', gone, 'Thu Dec 24 10:00:00 2026')
  const next = start('next', ['--slots', '2'])
  await until('the next run starts', () => next.granted === 2)
  assert.deepEqual(names(), ['next'])
  next.end()
  await next.closed

  leave('reused', process.pid, 'Thu Dec 24 10:00:00 2020')
  const last = start('last', ['--slots', '2'])
  await until('the last run starts', () => last.granted === 2)
  assert.deepEqual(names(), ['last'])
  last.end()
  await last.closed
})

void test('a run whose process lives keeps its slots', () => {
  const { call, names, leave } = budget(2)
  const started = spawnSync('ps', ['-o', 'lstart=', '-p', String(process.pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }).stdout.trim()
  leave('alive', process.pid, started)
  const { status, stderr } = call('run', '--timeout', '1', '--', 'true')
  assert.equal(status, 75)
  assert.match(stderr, /No test slot after 1 s, so the run did not start: 2 of 2 in use by: elsewhere \(2, alive\)/)
  assert.deepEqual(names(), ['alive'])
})

void test('a killed run gives its slots back', async () => {
  const { start, names } = budget(1)
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    const killed = start('killed', [])
    await until('the run starts', () => killed.granted === 1)
    killed.child.kill(signal)
    await killed.closed
    const next = start('next', [])
    await until(`the next run starts after ${signal}`, () => next.granted === 1)
    assert.deepEqual(names(), ['next'])
    next.end()
    await next.closed
  }
})

void test('the slots stay taken while the command of a killed run still works', async () => {
  const { env, names, query, call } = budget(1)
  const run = spawn(process.execPath, [tool, 'run', '--name', 'killed', '--', process.execPath, '-e', 'setTimeout(() => {}, 60000)'], { env, stdio: 'ignore' })
  await until('the command starts', () => existsRow())
  function existsRow() { return query<{ child: number | null }>('SELECT child FROM runs')[0]?.child != null }
  const command = query<{ child: number }>('SELECT child FROM runs')[0]?.child ?? 0
  const closed = new Promise((resolve) => { run.once('close', resolve) })
  run.kill('SIGKILL')
  await closed
  call('status')
  assert.deepEqual(names(), ['killed'])
  process.kill(command, 'SIGKILL')
  await until('the slot is free', () => { call('status'); return names().length === 0 })
})

void test('runs that ask at the same moment never have more than the budget together', async () => {
  const { start, query } = budget(5)
  const runs = Array.from({ length: 14 }, (_, index) => start(`run ${String(index)}`, ['--slots', String((index % 4) + 1)]))
  let most = 0
  let ended = 0
  for (const run of runs) {
    void until('a run gets slots', () => run.granted > 0).then(async () => {
      await sleep(100)
      run.end()
      await run.closed
      ended += 1
    })
  }
  await until('all runs end', () => {
    most = Math.max(most, query<{ used: number }>('SELECT COALESCE(SUM(granted), 0) AS used FROM runs')[0]?.used ?? 0)
    return ended === runs.length
  })
  assert.ok(most <= 5, `${String(most)} slots at the same time`)
  assert.ok(most >= 4, 'the runs overlap')
})

void test('a run that waits says who has the slots, again and again, and names an old holder', async () => {
  const { start, query, names } = budget(1)
  const holder = start('holder', [])
  await until('the holder starts', () => holder.granted === 1)
  query(`UPDATE runs SET since = ${String(Date.now() - 61 * 60_000)}`)
  const next = start('next', [])
  await until('two lines', () => next.output.split('Waiting for a test slot:').length > 2)
  assert.match(next.output, /Waiting for a test slot: 1 of 1 in use by: \S+ \(1, holder, for 61 minutes, process \d+: is it forgotten\?\)\. 0 runs are before this one\./)
  // Nobody stops it.
  assert.ok(names().includes('holder'))
  holder.end()
  await until('the next run starts', () => next.granted === 1)
  next.end()
  await next.closed
})

void test('the parts of one check share its slots', async () => {
  const { start, query } = budget(4)
  const check = start('check', ['--slots', '3'])
  await until('the check starts', () => check.granted === 3)
  const scope = String(query<{ id: number }>('SELECT id FROM runs')[0]?.id)
  const room = start('room', ['--slots', '2'], { TEST_SLOTS_SCOPE: scope })
  await until('the room starts', () => room.granted === 2)
  const gradle = start('gradle', ['--slots', '4'], { TEST_SLOTS_SCOPE: scope })
  await until('Gradle gets the rest of the check', () => gradle.granted === 1)
  const other = start('other', ['--slots', '4'])
  await until('another worktree gets the rest of the machine', () => other.granted === 1)
  for (const run of [room, gradle, other, check]) run.end()
  await Promise.all([room, gradle, other, check].map(({ closed }) => closed))
})

void test('a command inside a run uses the slots of the run', () => {
  const { call } = budget(1)
  const { status, stdout } = call('run', '--', process.execPath, tool, 'run', '--slots', '3', '--', 'echo', 'got {slots}')
  assert.equal(status, 0)
  assert.equal(stdout, 'got 1\n')
  assert.equal(call('run', '--', 'sh', '-c', 'exit 7').status, 7)
})

void test('Playwright starts only with slots, and with no more workers than slots', () => {
  assert.throws(() => grantedSlots([], {}), /has no test slots/)
  assert.equal(grantedSlots(['node', 'playwright', 'test'], { TEST_SLOTS_GRANTED: '3' }), 3)
  assert.equal(grantedSlots(['node', 'playwright', 'test', '--workers=3'], { TEST_SLOTS_GRANTED: '3' }), 3)
  for (const option of [['--workers=8'], ['--workers', '8'], ['-j', '8'], ['-j8'], ['--workers=50%']]) assert.throws(() => grantedSlots(['node', 'playwright', 'test', ...option], { TEST_SLOTS_GRANTED: '3' }), /can't have/)
})

const THROUGH = /slots\.(?:sh|mjs)\b/
const RULES: [RegExp, string][] = [
  [/\bplaywright['"]?,?\s+['"]?test\b|@playwright\/test\/cli/, 'Playwright starts without slots.'],
  [/\bnode\s(?:[^\n"']*\s)?--test\b/, 'The unit tests start without slots.'],
  [/\bavailableParallelism\b|\bcpus\(\)/, 'Only the budget chooses the number of workers.'],
  [/\bmaxParallelForks\b/, 'Only the budget chooses the number of test JVMs.'],
]
/** The files that start tests or choose a number of workers, and why each one is correct. */
const ALLOWED: Record<string, string> = {
  'web/testSlots.test.ts': 'this file',
  'web/noWindows.test.ts': 'has forbidden commands as examples',
  'tools/slots.mjs': 'the budget',
  'web/scripts/scale.ts': 'takes its slots, see the test below',
  'web/scale/measure.ts': 'compares the load with the processors',
  'build-logic/src/main/kotlin/artlibrary.base.gradle.kts': 'takes the slots of each test task',
  'build-logic/src/main/kotlin/artlibrary.docker-tests.gradle.kts': 'the most JVMs that a task asks for',
}
const findBypasses = (text: string) => text.split('\n').flatMap((line) => (THROUGH.test(line) ? [] : RULES.flatMap(([pattern, reason]) => (pattern.test(line) ? [reason] : []))))

function filesOf(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return ['node_modules', 'dist', 'build', '.git', '.gradle', '.kotlin'].includes(entry.name) ? [] : filesOf(path)
    return /\.(?:[cm]?[jt]sx?|sh|json|kts?)$/.test(entry.name) ? [path] : []
  })
}

void test('everything that starts browsers or test JVMs takes slots', { skip: !existsSync(join(root, 'build-logic')) }, () => {
  const files = ['web', 'tools', 'deploy', 'site', 'build-logic', 'services', 'shared', 'proto'].map((name) => join(root, name)).flatMap(filesOf)
  assert.ok(files.length > 300)
  const problems = files.flatMap((path) => {
    const name = relative(root, path)
    return name in ALLOWED ? [] : findBypasses(readFileSync(path, 'utf8')).map((reason) => `${name}: ${reason}`)
  })
  assert.deepEqual(problems, [])
  const read = (name: string) => readFileSync(join(root, name), 'utf8')
  assert.match(read('web/scripts/scale.ts'), /if \(!process\.env\['TEST_SLOTS_GRANTED'\]\) \{\n\s+await runInside\(slots, \['run'/)
  assert.match(read('build-logic/src/main/kotlin/artlibrary.base.gradle.kts'), /withType<AbstractTestTask>\(\)[\s\S]*acquire\(path, maxParallelForks/)
  for (const name of ['web/playwright.config.ts', 'web/e2e/playwright.config.ts']) assert.match(read(name), /grantedSlots\(\)/)
  // Each module gets the test tasks of `artlibrary.base` through one of its plugins.
  for (const file of files.filter((path) => /(?:services|shared)\/[^/]+\/build\.gradle\.kts$|proto\/build\.gradle\.kts$/.test(path))) assert.match(readFileSync(file, 'utf8'), /id\("artlibrary\./, file)
})

void test('the check finds each way around the budget', () => {
  for (const text of [
    'pnpm exec playwright test --workers=6', '"test:e2e": "playwright test --config e2e/playwright.config.ts"', "spawn('pnpm', ['exec', 'playwright', 'test'])", "['node_modules/@playwright/test/cli.js', 'test']",
    'node --test "src/**/*.test.ts"', 'node --experimental-strip-types --test headless', 'workers: availableParallelism() / 2', 'maxParallelForks = 8',
  ]) assert.notDeepEqual(findBypasses(text), [], text)
  for (const text of ['../tools/slots.sh run --slots 4 -- playwright test', "import { test } from '@playwright/test'", 'pnpm test:quick places']) assert.deepEqual(findBypasses(text), [], text)
})
