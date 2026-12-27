import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { grantedSlots } from './scripts/slots.ts'
import { budget, checkout, LIMIT_MS, MINUTE, outside, root, tool, until } from './testMachine.ts'

interface Later { least: number; after: number }
interface Waiting { id: number; name: string; place: string; priority: number; want: number; least: number; asked: number }
const { plan, leastNow, isMainCheckout } = await import(tool) as {
  plan: (waiting: Waiting[], free: number, budget: number, now: number) => { row: Waiting; count: number; keeper: Waiting | null }[]
  leastNow: (least: number, later: Later | null, waited: number) => number
  isMainCheckout: (place: string) => boolean
}

void test('a run gets the free slots, and a run that fits passes one that needs more, for 10 minutes', async () => {
  const { start, names, age, call } = budget(3)
  const first = start('first', ['--slots', '2'])
  await until('the first run starts', () => first.granted === 2)
  const large = start('large', ['--slots', '3', '--min', '3'])
  await until('the large run waits', () => names().includes('large'))
  const small = start('small', ['--slots', '6'])
  await until('the small run passes the large one', () => small.granted === 1)
  assert.match(call('status').stdout, /for 3(?:, goes first \(main checkout\))?: needs 3, 0 free, others can pass it until \d\d:\d\d {2}\S+ {2}large/)

  age('large', 11)
  small.end()
  await small.closed
  const late = start('late', [])
  await until('the late run waits', () => late.output.includes('2 of 3 in use'))
  assert.match(late.output, /1 run is before this one\. This run fits, but the free slots are kept for \S+ \(large\) since \d\d:\d\d\./)
  const status = call('status').stdout
  assert.match(status, /needs 3, 1 free, nothing passes it since \d\d:\d\d {2}\S+ {2}large/)
  assert.match(status, /fits, but the free slots are kept for \S+ \(large\) since \d\d:\d\d {2}\S+ {2}late/)
  assert.equal(late.granted, 0)
  first.end()
  await until('the large run starts', () => large.granted === 3)
  assert.equal(late.granted, 0)
  large.end()
  await until('the late run starts', () => late.granted === 1)
  late.end()
  await late.closed
  assert.deepEqual(names(), [])
})

void test('runs that need the same number start in the order of their requests', async () => {
  const { start, names } = budget(1)
  const runs = []
  for (const name of ['one', 'two', 'three']) {
    runs.push(start(name, []))
    await until(`${name} asks`, () => names().includes(name))
  }
  for (const [index, run] of runs.entries()) {
    await until('the next run starts', () => run.granted === 1)
    assert.ok(runs.slice(index + 1).every(({ granted }) => granted === 0))
    run.end()
    await run.closed
  }
})

void test('a run in the main checkout goes first, and a run in a worktree never does', async () => {
  const { start, names } = budget(2)
  const [main, tree] = [checkout(true), checkout(false)]
  const holder = start('holder', ['--slots', '2'], {}, tree)
  await until('the holder starts', () => holder.granted === 2)
  const early = start('early', ['--slots', '2'], {}, tree)
  await until('the early run waits', () => names().includes('early'))
  // An agent can set variables. They change nothing.
  const pushy = start('pushy', ['--slots', '2'], { TEST_SLOTS_FIRST: '1', HEAVY_RUN: '1', GIT_DIR: '.git' }, tree)
  await until('the pushy run waits', () => names().includes('pushy'))
  const check = start('check', ['--slots', '2'], {}, main)
  await until('the check waits', () => names().includes('check'))
  for (const run of [holder, check, early, pushy]) {
    await until('the next run starts', () => run.granted === 2)
    const others = [check, early, pushy].filter((each) => each !== run && each.child.exitCode === null)
    assert.ok(others.every(({ granted }) => granted === 0))
    run.end()
    await run.closed
  }
})

void test('Git describes the main checkout and the worktrees as the tool sees them', { skip: !existsSync(join(root, '.git')) }, () => {
  const { stdout } = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8' })
  const places = [...stdout.matchAll(/^worktree (.*)$/gm)].map(([, place = '']) => place).filter((place) => existsSync(place))
  assert.ok(places.length > 0)
  // Git prints the main checkout first.
  assert.deepEqual(places.map(isMainCheckout), places.map((_, index) => index === 0))
})

void test('the run with the lock of the heavy runs gets the next free slots, before the main checkout', async () => {
  const { directory, start, names, query } = budget(4)
  const [main, tree] = [checkout(true), checkout(false)]
  const holders = [start('holder 1', ['--slots', '3'], {}, tree), start('holder 2', [], {}, tree)]
  await until('the holders start', () => holders.every(({ granted }) => granted > 0))
  const check = start('check', ['--slots', '4'], {}, main)
  await until('the check waits', () => names().includes('check'))
  // The lock is in the directory of this test too.
  const heavy = start('heavy', ['--slots', '2', '--min', '2'], {}, [join(root, 'tools/heavy-run.sh'), '--no-docker', '--name', 'heavy', '--', ...tree])
  await until('the heavy run waits', () => names().includes('heavy'))
  assert.equal(query<{ priority: number }>("SELECT priority FROM runs WHERE name = 'heavy'")[0]?.priority, 2)
  holders[1]?.end()
  await holders[1]?.closed
  // One free slot is enough for the check. But nothing passes the run with the lock, also in its first minutes.
  await until('the check sees the free slot', () => /3 of 4 in use.*kept for \S+ \(heavy\)/.test(check.output))
  assert.equal(check.granted, 0)
  holders[0]?.end()
  await until('both start', () => heavy.granted === 2 && check.granted === 2)
  for (const run of [heavy, check]) run.end()
  await Promise.all([heavy.closed, check.closed])

  // The variable of a heavy run that is over. Its file is still there.
  const info = readdirSync(directory).find((name) => name.endsWith('.lock.info')) ?? ''
  const pid = /process (\d+)/.exec(readFileSync(join(directory, info), 'utf8'))?.[1]
  assert.ok(pid)
  const late = start('late', [], { HEAVY_RUN: pid }, tree)
  await until('the late run starts', () => late.granted === 1)
  assert.equal(query<{ priority: number }>("SELECT priority FROM runs WHERE name = 'late'")[0]?.priority, 0)
  late.end()
  await late.closed
})

void test('a worktree refuses the complete merge check and the complete run as in the CI', () => {
  const { directory: state } = budget(1)
  /** Copies the scripts without the ones that they call first, so a run that isn't refused stops before it starts anything. */
  function place(isMain: boolean) {
    const [, copy = ''] = checkout(isMain)
    const directory = join(copy, '../..')
    const files = ['tools/verify.mjs', 'tools/ci-like.sh', '.github/workflows/ci.yml']
    mkdirSync(join(directory, '.github/workflows'), { recursive: true })
    for (const file of files) copyFileSync(join(root, file), join(directory, file))
    return {
      run: (command: string, ...args: string[]) => {
        const { status, stderr } = spawnSync(command, args, { cwd: directory, env: { ...process.env, TEST_SLOTS_DIR: state }, encoding: 'utf8', timeout: LIMIT_MS })
        return { status, stderr }
      },
      remove: () => {
        for (const file of files) unlinkSync(join(directory, file))
        rmdirSync(join(directory, '.github/workflows'))
        rmdirSync(join(directory, '.github'))
      },
    }
  }
  const [main, tree] = [place(true), place(false)]
  try {
    for (const args of [[], ['--nightly']]) {
      const refused = tree.run(process.execPath, 'tools/verify.mjs', ...args)
      assert.equal(refused.status, 2)
      assert.match(refused.stderr, /belongs to the coordinator[\s\S]*--only package,ids,site,web,budgets\n[\s\S]*pnpm test:quick/)
      assert.deepEqual(main.run(process.execPath, 'tools/verify.mjs', ...args), { status: 1, stderr: '' })
    }
    assert.deepEqual(tree.run(process.execPath, 'tools/verify.mjs', '--only', 'gradle'), { status: 1, stderr: '' })

    const refused = tree.run('tools/ci-like.sh')
    assert.equal(refused.status, 2)
    assert.match(refused.stderr, /about two hours[\s\S]*tools\/ci-like\.sh --part N, from 1 to \d+\./)
    for (const { stderr } of [main.run('tools/ci-like.sh'), tree.run('tools/ci-like.sh', '--part', '1')]) {
      assert.match(stderr, /docker-space\.sh/)
      assert.doesNotMatch(stderr, /about two hours/)
    }
  } finally {
    for (const each of [main, tree]) each.remove()
  }
})

void test('the merge check takes slots for its parts only when the room is one of them, and it names the slowest specs of the room', async () => {
  const { directory: state, start, names, setValue } = budget(9)
  const [, copy = ''] = checkout(false)
  const directory = join(copy, '../..')
  const verify = join(directory, 'tools/verify.mjs')
  const space = join(directory, 'tools/docker-space.sh')
  copyFileSync(join(root, 'tools/verify.mjs'), verify)
  writeFileSync(space, '#!/bin/sh\n', { mode: 0o755 })
  for (const name of ['services', 'shared']) mkdirSync(join(directory, name))
  const pnpm = join(directory, 'pnpm')
  try {
    // The commands of the parts are missing here, so each part fails at once.
    const slotsOf = (only: string) => {
      const { stdout } = spawnSync(process.execPath, [verify, '--only', only], { env: { ...outside(), TEST_SLOTS_DIR: state }, encoding: 'utf8', timeout: LIMIT_MS })
      for (const id of only.split(',')) assert.match(stdout, new RegExp(`^${id}: FAILED`, 'm'))
      return /^(\d+) of 9 test slots/m.exec(stdout)?.[1] ?? null
    }
    assert.equal(slotsOf('ids,site,web'), null)
    assert.equal(slotsOf('gradle,web'), null)
    assert.equal(slotsOf('web,room'), '6')

    mkdirSync(join(directory, 'web'))
    writeFileSync(pnpm, `#!/bin/sh
cat <<'END'
4 tests, 3 at the same time
  ✓    1 [firefox] › scale/desk.spec.ts:7:1 › the bell (rings) (30.0s)
  ✓    2 [webkit] › scale/desk.spec.ts:7:1 › the bell (rings) (1.2m)
  ✘    3 [firefox] › scale/friends-letters.spec.ts:9:3 › at night › a letter (2.0m)
  -    4 [firefox] › scale/desk.spec.ts:9:1 › a test that did not run
  ✓    5 [chromium] › scale/lamp.spec.ts:9:1 › the lamp (600ms)
END
`, { mode: 0o755 })
    const env = { ...outside(), TEST_SLOTS_DIR: state, PATH: `${directory}:${process.env['PATH'] ?? ''}` }
    const { stdout } = spawnSync(process.execPath, [verify, '--only', 'room'], { env, encoding: 'utf8', timeout: LIMIT_MS })
    assert.match(stdout, /^ +waited 0:\d\d for 6 slots; 3\.7 min of tests, 3 at the same time\. Slowest specs, in minutes: friends-letters 2\.0, desk 1\.7, lamp 0\.0$/m)

    // 4 of the 6 slots are free, and nobody gives the others back.
    const holder = start('holder', ['--slots', '5'])
    await until('the holder starts', () => holder.granted === 5)
    const late = spawn(process.execPath, [verify, '--only', 'room'], { env: { ...env, TEST_SLOTS_POLL_MS: '50' }, stdio: ['ignore', 'pipe', 'inherit'] })
    let output = ''
    late.stdout.setEncoding('utf8').on('data', (text: string) => { output += text })
    const closed = new Promise((resolve) => { late.once('close', resolve) })
    await until('the check waits', () => names().includes('tools/verify.sh') && output.includes('needs 6, 4 free'))
    setValue('clock', 15 * MINUTE)
    await closed
    assert.match(output, /^ +waited 15:\d\d for 6 slots, then started with 4; 3\.7 min of tests/m)
    holder.end()
    await holder.closed
  } finally {
    const logs = join(directory, 'build/verify')
    for (const name of existsSync(logs) ? readdirSync(logs) : []) {
      for (const file of readdirSync(join(logs, name))) unlinkSync(join(logs, name, file))
      rmdirSync(join(logs, name))
    }
    for (const file of [verify, space, pnpm]) if (existsSync(file)) unlinkSync(file)
    for (const name of ['build/verify', 'build', 'services', 'shared', 'web']) if (existsSync(join(directory, name))) rmdirSync(join(directory, name))
  }
})

interface Job { name: string; at: number; want: number; least: number; minutes: number; priority?: number; later?: Later }
/** The room part of tools/verify.mjs on 10 slots. */
const VERIFY = { want: 7, least: 7, later: { least: 4, after: 15 * MINUTE } }
/** Plays a queue with the policy, one minute after the other. The longest wait is in minutes. */
function play(jobs: Job[], count: number) {
  const runs = jobs.map((job, id) => ({ ...job, id, place: 'tree', priority: job.priority ?? 0, asked: job.at * MINUTE, granted: 0, start: Infinity, end: Infinity }))
  for (let now = 0; runs.some(({ end }) => end > now); now += MINUTE) {
    for (const run of runs) run.least = leastNow(run.least, run.later ?? null, now - run.asked)
    const waiting = runs.filter(({ granted, asked }) => granted === 0 && asked <= now).sort((one, other) => other.priority - one.priority || one.id - other.id)
    const free = count - runs.filter(({ start, end }) => start <= now && now < end).reduce((sum, { granted }) => sum + granted, 0)
    const decisions = plan(waiting, free, count, now)
    const left = free - decisions.reduce((sum, each) => sum + each.count, 0)
    assert.ok(left >= 0, 'more slots than the budget')
    for (const [index, each] of decisions.entries()) {
      const run = runs[each.row.id]
      assert.ok(run)
      if (each.count > 0) Object.assign(run, { granted: each.count, start: now, end: now + run.minutes * MINUTE })
      // A slot stands idle only for a run that needs more, and that waited for 10 minutes or has the lock of the heavy runs.
      else if (run.least <= left) assert.ok(waiting.slice(0, index).some(({ least, asked, priority }) => least > left && (priority === 2 || now - asked >= 10 * MINUTE)), `${run.name} waits beside ${String(left)} free slots`)
    }
    assert.ok(now < 1000 * MINUTE, 'the queue never ends')
  }
  return { waits: Object.fromEntries(runs.map(({ name, start, asked }) => [name, (start - asked) / MINUTE])), granted: Object.fromEntries(runs.map(({ name, granted }) => [name, granted])) }
}

void test('the merge check waits for its 7 slots, and after 15 minutes it starts with 4 or more', () => {
  const check = { ...VERIFY, name: 'check', at: 0, priority: 1, minutes: 30 }
  const played = (jobs: Job[]) => {
    const { waits, granted } = play([...jobs, check], 10)
    return [waits['check'], granted['check']]
  }
  const other = { name: 'other', at: 0, priority: 2 }
  assert.deepEqual(played([{ ...other, want: 3, least: 3, minutes: 60 }]), [0, 7])
  // 4 slots are free at once, but the other run ends in time.
  assert.deepEqual(played([{ ...other, want: 6, least: 6, minutes: 8 }]), [8, 7])
  assert.deepEqual(played([{ ...other, want: 6, least: 6, minutes: 14 }]), [14, 7])
  // The 7 slots never get free.
  assert.deepEqual(played([{ ...other, want: 6, least: 6, minutes: 300 }]), [15, 4])
  assert.deepEqual(played([{ ...other, want: 5, least: 5, minutes: 300 }]), [15, 5])
  // Fewer than 4 are free after 15 minutes: it takes the first 4.
  assert.deepEqual(played([{ ...other, want: 4, least: 4, minutes: 300 }, { ...other, name: 'third', want: 4, least: 4, minutes: 20 }]), [20, 6])
  // Small runs that come later don't take the slots away from it.
  const small = Array.from({ length: 40 }, (_, index) => ({ name: `small ${String(index)}`, at: index, want: 1, least: 1, minutes: 5 }))
  assert.deepEqual(played([{ ...other, want: 5, least: 5, minutes: 300 }, ...small]), [15, 5])
})

void test('the queue of 2026-12-24, with 12 slots, has no idle slots and no long wait', () => {
  // The requests of the queue from 17:25 on. The lengths are estimates.
  const { waits } = play([
    { name: 'first verify', at: 0, ...VERIFY, want: 8, minutes: 25 },
    { name: 'headless rounds', at: 0, want: 1, least: 1, minutes: 60 },
    { name: 'as in the CI', at: 0, want: 2, least: 2, minutes: 60 },
    { name: ':services:library:test', at: 0, want: 4, least: 1, minutes: 6 },
    { name: 'user stories', at: 9, want: 4, least: 1, minutes: 10 },
    { name: 'quick friends', at: 14, want: 6, least: 3, minutes: 5 },
    { name: 'quick ways', at: 17, want: 6, least: 3, minutes: 5 },
    { name: 'repeat budgets', at: 19, want: 1, least: 1, minutes: 5 },
    { name: 'unit tests', at: 24, want: 4, least: 1, minutes: 2 },
    { name: 'second verify', at: 24, ...VERIFY, want: 8, minutes: 35 },
    { name: 'repeat papers', at: 28, want: 1, least: 1, minutes: 5 },
    { name: 'third verify', at: 29, ...VERIFY, want: 8, minutes: 35 },
    { name: 'quick crate', at: 33, want: 6, least: 3, minutes: 5 },
    { name: 'quick picture', at: 38, want: 6, least: 3, minutes: 10 },
    { name: 'library again', at: 42, want: 4, least: 1, minutes: 6 },
  ], 12)
  const longest = Math.max(...Object.values(waits))
  assert.ok(longest <= 35, `the longest wait is ${String(longest)} minutes: ${JSON.stringify(waits)}`)
})

void test('a run that wants more leaves the slots that runs behind it need for their start, when they waited for 10 minutes', () => {
  const row = (id: number, want: number, least: number, priority = 0) => ({ id, name: `run ${String(id)}`, place: 'tree', want, least, priority, asked: 0, granted: 0 })
  const counts = (waiting: ReturnType<typeof row>[], free: number, minutes = 11) => plan(waiting, free, 10, minutes * MINUTE).map(({ count }) => count)
  // The night of 2026-12-27: 6 slots got free, the first run wanted 6 and needed 3, and runs of one slot waited behind it for an hour.
  assert.deepEqual(counts([row(0, 6, 3), row(1, 1, 1), row(2, 1, 1), row(3, 1, 1)], 6), [3, 1, 1, 1])
  // Nobody waits behind it, so it takes all that it wants.
  assert.deepEqual(counts([row(0, 6, 3)], 6), [6])
  // The run behind it can't start with the rest, so no slot stays idle for it.
  assert.deepEqual(counts([row(0, 6, 3), row(1, 4, 4)], 5), [5, 0])
  // One run behind it can start, and the first run takes what is left over.
  assert.deepEqual(counts([row(0, 6, 3), row(1, 1, 1)], 6), [5, 1])
  // Runs that came a moment ago wait: the first run takes all that it wants.
  assert.deepEqual(counts([row(0, 6, 3), row(1, 1, 1), row(2, 1, 1)], 6, 1), [6, 0, 0])
  // A run of the main checkout leaves nothing for the runs of the worktrees.
  assert.deepEqual(counts([row(0, 6, 3, 1), row(1, 1, 1), row(2, 1, 1)], 6), [6, 0, 0])
})

void test('small runs never starve a large one', () => {
  // Each minute, a small run of 5 minutes asks for the slot that another one just gave back.
  const small = Array.from({ length: 60 }, (_, index) => ({ name: `small ${String(index)}`, at: index, want: 1, least: 1, minutes: 5 }))
  const large = { name: 'large', at: 6, want: 4, least: 4, minutes: 5 }
  // After 10 minutes, it waits for the end of the runs that work then.
  assert.ok((play([...small.slice(0, 6), large, ...small.slice(6)], 5).waits['large'] ?? Infinity) <= 15)
  // The run with the lock waits only for them.
  assert.ok((play([...small.slice(0, 6), { ...large, priority: 2 }, ...small.slice(6)], 5).waits['large'] ?? Infinity) <= 5)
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
  assert.match(stderr, /No test slot after 1 s, so no test ran, and the run lost its place in the queue: 2 of 2 in use by: elsewhere \(2, alive\)\..*start the same command again in the background/)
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
  let samples = 0
  let ended = 0
  for (const run of runs) {
    void until('a run gets slots', () => run.granted > 0).then(async () => {
      // The runs overlap, also when each process starts slowly. Two samples see each run at its work.
      const before = samples
      await until('the runs overlap', () => most >= 4 && samples > before + 1)
      run.end()
      await run.closed
      ended += 1
    })
  }
  await until('all runs end', () => {
    most = Math.max(most, query<{ used: number }>('SELECT COALESCE(SUM(granted), 0) AS used FROM runs')[0]?.used ?? 0)
    samples += 1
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
  assert.match(next.output, /Waiting for a test slot: 1 of 1 in use by: \S+ \(1, holder, for 6\d minutes, process \d+: is it forgotten\?\)\. 0 runs are before this one\./)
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

void test('an empty directory counts as a missing one, and a process of a test never uses the state of the machine', () => {
  const { directory } = budget(1)
  const commands = [[tool, 'status'], [tool, 'run', '--', 'true'], [join(root, 'tools/heavyQueue.mjs'), 'status']]
  for (const variables of [{}, { TEST_SLOTS_DIR: '' }]) {
    for (const command of commands) {
      const { status, stderr } = spawnSync(process.execPath, command, { env: { ...outside(), ...variables }, encoding: 'utf8', timeout: LIMIT_MS })
      assert.notEqual(status, 0)
      assert.match(stderr, /without TEST_SLOTS_DIR, so this process would use the test slots of the machine/, command.join(' '))
    }
  }
  // An empty number is no zero: the tool would never sleep.
  const { status, stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', `import { POLL_MS, LINE_MS } from '${join(root, 'tools/machine.mjs')}'; console.log(POLL_MS, LINE_MS)`], { env: { ...outside(), TEST_SLOTS_DIR: directory, TEST_SLOTS_POLL_MS: '', TEST_SLOTS_LINE_MS: '' }, encoding: 'utf8' })
  assert.deepEqual([status, stdout], [0, '1000 30000\n'])
})

void test('Playwright starts only with slots, and with no more workers than slots', () => {
  assert.throws(() => grantedSlots([], {}), /has no test slots/)
  assert.equal(grantedSlots(['node', 'playwright', 'test', '--list'], {}), 1)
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
  'tools/machine.mjs': 'compares the load with the processors',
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
  // A Gradle daemon keeps the variables of an earlier build.
  assert.match(read('build-logic/src/main/kotlin/TestSlots.kt'), /environment\(\)\.keys\.removeAll\(TOOL_TEST_VARIABLES\)\n\s+val process = builder\.start\(\)/)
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
