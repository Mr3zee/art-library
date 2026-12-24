import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { budget, checkout, MINUTE, root, until } from './testMachine.ts'

const { describeLoad } = await import(join(root, 'tools/heavyQueue.mjs')) as { describeLoad: (first: number, highest: number, limit: number) => string }

/** A machine of its own for one test: test slots, the lock of the heavy runs, and a load that the test sets. */
function machine(slots = 2) {
  const state = budget(slots)
  const { directory, query, setValue } = state
  const env = { ...state.env, HEAVY_RUN_MAX_LOAD: '5' }
  const log = join(directory, 'log')
  const setLoad = (load: number) => { setValue('load', load) }
  let passed = 0
  /** Moves the clock of the scripts forward. No test waits for a real time to pass. */
  const pass = (minutes: number) => {
    passed += minutes * MINUTE
    setValue('clock', passed)
  }
  setLoad(1)
  writeFileSync(log, '')
  const [, main = ''] = checkout(true)
  const [, tree = ''] = checkout(false)
  const children: ChildProcess[] = []
  after(() => { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') })

  function launch(program: string, args: string[]) {
    const child = spawn(program, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    children.push(child)
    const run = { child, output: '', closed: new Promise<number | null>((resolve) => { child.once('close', resolve) }) }
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { run.output += text })
    return run
  }
  /** The names of the commands that started, in their order. */
  const started = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)
  /** A command that writes its name and works until `end`, or until the test removes its directory. */
  function work(name: string) {
    const hold = join(directory, `hold ${name}`)
    writeFileSync(hold, '')
    return { command: ['sh', '-c', 'echo "$1" >> "$2"; while [ -e "$3" ]; do sleep 0.05; done', 'sh', name, log, hold], end: () => { unlinkSync(hold) } }
  }
  function heavy(name: string, ...options: string[]) {
    const { command, end } = work(name)
    return { ...launchHeavy(['--no-docker', '--name', name, ...options, '--', ...command]), end }
  }
  const launchHeavy = (args: string[]) => {
    const run = launch(join(tree, '../heavy-run.sh'), args)
    return { run, closed: run.closed, child: run.child }
  }
  /** Starts a heavy run, and waits until it has its place in the queue. */
  async function queue(name: string, ...options: string[]) {
    const run = heavy(name, ...options)
    await until(`${name} asks`, () => query(`SELECT id FROM heavy_runs WHERE name = '${name}'`).length > 0)
    return run
  }
  const quiet = (...args: string[]) => launch(process.execPath, [main, 'quiet', ...args])
  const isOpen = () => query('SELECT ends FROM quiet_window WHERE ends IS NOT NULL').length > 0
  const hasWindow = () => query('SELECT name FROM quiet_window').length > 0
  const status = () => spawnSync(process.execPath, [tree, 'status'], { env, encoding: 'utf8' }).stdout
  return { ...state, env, tree, launch, launchHeavy, work, started, queue, quiet, isOpen, hasWindow, status, setLoad, pass }
}

void test('the heavy runs start in the order of their requests, and each one says its place, the holder, and the runs before it', async () => {
  const { queue, started, status, query } = machine()
  const runs = []
  for (const name of ['holder', 'one', 'two', 'three']) {
    runs.push({ name, ...await queue(name) })
    if (name === 'holder') await until('the holder starts', () => started().length === 1)
  }
  const three = runs[3]
  assert.ok(three)
  await until('the last run says its place', () => three.run.output.includes('3rd'))
  assert.match(three.run.output, /Waiting for the lock of the heavy runs: 3rd; holder: holder, in \S+, since \d\d:\d\d; ahead: one, in \S+, since \d\d:\d\d, two, in \S+, since \d\d:\d\d\.\n/)
  // Only the first one asks the operating system for the lock, so nobody else can win it.
  await until('the first one asks for the lock', () => query('SELECT name FROM heavy_runs WHERE attempt > 0 AND since IS NULL').length > 0)
  assert.deepEqual(query('SELECT name FROM heavy_runs WHERE attempt > 0 AND since IS NULL').map((row) => ({ ...row as object })), [{ name: 'one' }])
  assert.match(status(), /Heavy run: holder, in \S+, since \d\d:\d\d, process \d+\n {2}1st, waits since .* one .*\n {2}2nd, .* two .*\n {2}3rd, .* three /)
  for (const [index, run] of runs.entries()) {
    await until(`${run.name} starts`, () => started().length === index + 1)
    assert.deepEqual(started(), ['holder', 'one', 'two', 'three'].slice(0, index + 1))
    run.end()
    assert.equal(await run.closed, 0)
  }
  assert.match(status(), /No heavy run\.\n$/)
})

void test('a run that waits and crashes blocks nobody, also when another process has its ID', async () => {
  const { queue, started, query } = machine()
  const holder = await queue('holder')
  await until('the holder starts', () => started().length === 1)
  query(`INSERT INTO heavy_runs (name, place, measures, needs_window, asked, pid, started) VALUES ('reused', 'elsewhere', 0, 0, 0, ${String(process.pid)}, 'Thu Dec 24 10:00:00 2020')`)
  const [first, second, third] = [await queue('first'), await queue('second'), await queue('third')]
  // The first one has a process of the lock already.
  for (const { child } of [first, second]) {
    child.kill('SIGKILL')
    // Not `closed`: the process of the lock still has the output, until it gets the lock.
    await until('the run is dead', () => child.signalCode !== null)
  }
  holder.end()
  await holder.closed
  await until('the third run starts', () => started().includes('third'))
  assert.deepEqual(started(), ['holder', 'third'])
  assert.deepEqual(query('SELECT name FROM heavy_runs'), query("SELECT name FROM heavy_runs WHERE name = 'third'"))
  third.end()
  assert.equal(await third.closed, 0)
})

void test('a heavy run ends with the code of its command, and a stop or a timeout takes it out of the queue', async () => {
  const { launchHeavy, queue, started, query, pass } = machine()
  assert.equal(await launchHeavy(['--no-docker', '--', 'sh', '-c', 'exit 7']).closed, 7)
  // The code 75 of a command that ran isn't the code of a run that waited too long.
  assert.equal(await launchHeavy(['--no-docker', '--', 'sh', '-c', 'exit 75']).closed, 75)
  const holder = await queue('holder')
  await until('the holder starts', () => started().length === 1)
  const late = await queue('late', '--timeout', '600')
  pass(11)
  assert.equal(await late.closed, 75)
  assert.match(late.run.output, /did not start after 600 s, and it lost its place/)
  const stopped = await queue('stopped')
  stopped.child.kill('SIGTERM')
  assert.equal(await stopped.closed, 143)
  assert.equal(query('SELECT id FROM heavy_runs').length, 1)
  // A stop of the run that works stops its command.
  holder.child.kill('SIGTERM')
  await holder.closed
  const next = await queue('next')
  await until('the next run starts', () => started().includes('next'))
  assert.deepEqual(started(), ['holder', 'next'])
  next.end()
  await next.closed
})

void test('a quiet window: tests end, nothing new starts, the measurement runs, and then all runs go on in their order', async () => {
  const { start, queue, quiet, isOpen, hasWindow, started, status, setLoad, names, pass } = machine()
  const works = start('works', [])
  await until('a test works', () => works.granted === 1)
  const holder = await queue('holder')
  await until('the heavy run works', () => started().length === 1)
  const other = await queue('other')
  setLoad(9)
  const window = quiet('--for', '1h', '--name', 'frames')
  await until('the window is prepared', () => window.output.includes('Not quiet yet'))
  assert.match(window.output, /1 test slot is in use; the lock of the heavy runs isn't free \(holder, in \S+, since \d\d:\d\d\); the load is 9\.0, and the limit is 5/)

  // One slot is free, but nobody gets it.
  const early = start('early', ['--slots', '2', '--min', '2'])
  await until('the early test waits', () => early.output.includes('quiet window'))
  assert.match(early.output, /a quiet window is being prepared for frames; tests go on at about \d\d:\d\d/)
  const late = start('late', [])
  await until('the late test waits', () => names().includes('late'))
  // The measurement asks last.
  const frames = await queue('frames', '--measure')
  await until('the other heavy run says why it waits', () => other.run.output.includes('quiet window'))
  assert.match(other.run.output, /1st; holder: holder, .*; a quiet window is being prepared for frames; heavy runs go on at about \d\d:\d\d\./)
  assert.match(status(), /Quiet window for frames: in preparation until \d\d:\d\d at the latest, because 1 test slot is in use/)

  holder.end()
  works.end()
  await holder.closed
  await until('only the load is left', () => /Not quiet yet: the load is 9\.0, and the limit is 5\.\n/.test(window.output))
  assert.equal(isOpen(), false)
  assert.deepEqual(started(), ['holder'])
  setLoad(2)
  assert.equal(await window.closed, 0)
  assert.match(window.output, /The machine is quiet: .* load is 2\.0 \(limit 5\)\. The window for frames ends at \d\d:\d\d\.\n$/)
  await until('the measurement starts', () => started().length === 2)
  assert.match(status(), /Quiet window for frames: open, ends at/)
  setLoad(8)
  frames.end()
  assert.equal(await frames.closed, 0)
  assert.match(frames.run.output, /NOTE: the load rose from 2\.0 to 8\.0 during the measurement, above the limit of 5/)
  assert.deepEqual([early.granted, late.granted], [0, 0])
  assert.deepEqual(started(), ['holder', 'frames'])

  // Nobody ends the window.
  pass(61)
  await until('the window ends', () => !hasWindow())
  await until('the first test goes on', () => early.granted === 2)
  assert.equal(late.granted, 0)
  early.end()
  await until('the second test goes on', () => late.granted === 1)
  await until('the other heavy run starts', () => started().length === 3)
  assert.deepEqual(started(), ['holder', 'frames', 'other'])
  other.end()
  late.end()
  await Promise.all([other.closed, early.closed, late.closed])
})

void test('the run that had the lock before the window still gets its slots', async () => {
  const { start, launchHeavy, work, quiet, started, query, tree } = machine()
  const works = start('works', ['--slots', '2'])
  await until('a test works', () => works.granted === 2)
  const { command, end } = work('heavy')
  const heavy = launchHeavy(['--no-docker', '--name', 'heavy', '--', process.execPath, tree, 'run', '--name', 'its tests', '--', ...command])
  await until('the heavy run waits for slots', () => query("SELECT id FROM runs WHERE name = 'its tests'").length > 0)
  const window = quiet('--for', '1h', '--name', 'frames')
  await until('the window is prepared', () => window.output.includes('Not quiet yet'))
  works.end()
  await until('the heavy run works', () => started().includes('heavy'))
  end()
  assert.equal(await heavy.closed, 0)
  assert.equal(await window.closed, 0)
})

void test('only the main checkout opens a window, and only one at a time', async () => {
  const { quiet, launch, tree, hasWindow, start } = machine()
  for (const args of [['--for', '1h', '--name', 'mine'], ['--end']]) {
    const refused = launch(process.execPath, [tree, 'quiet', ...args])
    assert.equal(await refused.closed, 2)
    assert.match(refused.output, /Only the coordinator opens and ends a quiet window, in the main checkout/)
  }
  assert.equal(hasWindow(), false)
  assert.equal(await quiet('--for', '1h', '--name', 'frames').closed, 0)
  const second = quiet('--for', '1h', '--name', 'others')
  assert.equal(await second.closed, 1)
  assert.match(second.output, /Only one quiet window at a time: a quiet window is open for frames; tests go on at about \d\d:\d\d\./)
  const waits = start('waits', [])
  await until('the test waits', () => waits.output.includes('a quiet window is open for frames'))
  const end = quiet('--end')
  assert.equal(await end.closed, 0)
  assert.match(end.output, /The quiet window for frames is over/)
  await until('the test starts', () => waits.granted === 1)
  waits.end()
  await waits.closed
  assert.equal(await quiet('--for', '1', '--name', 'frames').closed, 2)
  assert.equal(await quiet('--for', '3h', '--name', 'frames').closed, 2)
})

void test('the preparation gives up after its limit, and a window whose guard is gone ends', async () => {
  const { quiet, setLoad, start, hasWindow, query, pass } = machine()
  setLoad(9)
  const window = quiet('--for', '1h', '--wait', '10m', '--name', 'frames')
  await until('only the load is too high', () => window.output.includes('Not quiet yet: the load is 9.0'))
  pass(11)
  assert.equal(await window.closed, 75)
  assert.match(window.output, /The machine did not get quiet in time: the load is 9\.0, and the limit is 5\. The tests and the heavy runs go on\./)
  const next = start('next', [])
  await until('a test starts', () => next.granted === 1)
  next.end()
  await next.closed

  setLoad(1)
  assert.equal(await quiet('--for', '1h', '--name', 'frames').closed, 0)
  const waits = start('waits', [])
  await until('the test waits', () => waits.output.includes('quiet window'))
  process.kill(query<{ pid: number }>('SELECT pid FROM quiet_window')[0]?.pid ?? 0, 'SIGKILL')
  await until('the test starts', () => waits.granted === 1)
  assert.equal(hasWindow(), false)
  waits.end()
  await waits.closed
})

void test('a run with --quiet-window waits for its window, blocks no other run, and fails when the window ends first', async () => {
  const { queue, quiet, started, setLoad, status, pass } = machine()
  const [frames, tooLate] = [await queue('frames', '--quiet-window'), await queue('too late', '--quiet-window')]
  const other = await queue('other')
  await until('the other run starts', () => started().includes('other'))
  await until('the measurement says that it waits', () => frames.run.output.includes('\n'))
  assert.match(frames.run.output, /Waiting for a quiet window: no quiet window is open for frames or \S+\. The coordinator opens it\./)
  assert.match(status(), /needs a quiet window, waits since .* frames /)
  other.end()
  await other.closed
  assert.equal(await quiet('--for', '1h', '--name', 'frames').closed, 0)
  await until('the measurement starts', () => started().includes('frames'))
  frames.end()
  assert.equal(await frames.closed, 0)
  assert.match(frames.run.output, /The load was 1\.0 at the start and at most 1\.0/)
  assert.equal(await quiet('--end').closed, 0)

  // The load of the first measurement can still be there. The next one waits for a low load, and it doesn't fail.
  setLoad(1)
  await until('the window is gone', () => status().includes('No quiet window'))
  assert.equal(await quiet('--for', '1h', '--name', 'too late').closed, 0)
  assert.equal(tooLate.child.exitCode, null)
  await until('it starts', () => started().includes('too late'))
  setLoad(9)
  const [again, missed] = [await queue('too late', '--measure'), await queue('missed', '--quiet-window')]
  tooLate.end()
  await tooLate.closed
  await until('the load is too high', () => again.run.output.includes('the load is 9.0, and a measurement needs 5 or less'))
  assert.equal(started().length, 3)
  assert.equal(await quiet('--end').closed, 0)
  // Without the window, it is a usual measurement.
  assert.equal(await again.closed, 75)
  assert.match(again.run.output, /The load of this machine is 9\.0, and a measurement needs 5 or less/)
  assert.equal(missed.child.exitCode, null)
  setLoad(9)
  const window = quiet('--for', '1h', '--wait', '10m', '--name', 'missed')
  // The second line comes from a later look at the window than the first one.
  await until('the measurement sees its window', () => missed.run.output.split('getting quiet for this measurement').length > 2)
  pass(11)
  assert.equal(await missed.closed, 75)
  assert.match(missed.run.output, /The quiet window ended before this measurement could start/)
  assert.equal(await window.closed, 75)
})

void test('the lock stays taken when a window ends before its measurement', async () => {
  const { queue, quiet, started, hasWindow, query } = machine()
  const frames = await queue('frames', '--quiet-window')
  assert.equal(await quiet('--for', '1h', '--name', 'frames').closed, 0)
  await until('the measurement starts', () => started().includes('frames'))
  const other = await queue('other')
  const guard = query<{ pid: number }>('SELECT pid FROM quiet_window')[0]?.pid ?? 0
  const end = quiet('--end')
  assert.equal(await end.closed, 0)
  assert.match(end.output, /frames in \S+ still runs\. It keeps the lock/)
  assert.equal(hasWindow(), false)
  // These lines come after the end of the window: the other run tries to get the lock.
  await until('the other run waits for the lock only', () => (other.run.output.match(/1st; holder: frames, in \S+, since \d\d:\d\d\.\n/g) ?? []).length > 2)
  assert.ok(process.kill(guard, 0))
  assert.deepEqual(started(), ['frames'])
  frames.end()
  assert.equal(await frames.closed, 0)
  assert.match(frames.run.output, /NOTE: the quiet window ended at \d\d:\d\d, before the end of the measurement/)
  await until('the other run starts', () => started().includes('other'))
  other.end()
  await other.closed
})

void test('the time of a quiet window costs no test its place', async () => {
  const { quiet, start, pass } = machine()
  assert.equal(await quiet('--for', '1h', '--name', 'frames').closed, 0)
  const waits = start('waits', ['--timeout', '600'])
  await until('the test waits', () => waits.output.includes('quiet window'))
  pass(30)
  const lines = waits.output.length
  await until('the test still waits after 30 minutes', () => waits.output.slice(lines).split('a quiet window is open').length > 2)
  assert.equal(waits.granted, 0)
  pass(31)
  await until('the test starts after the window', () => waits.granted === 1)
  waits.end()
  await waits.closed
})

void test('a window also stops the scripts of an older version, which know only the lock file and the table of the slots', async () => {
  const { directory, quiet, query, launch, started, work, start, hasWindow, pass } = machine()
  const lock = join(directory, `heavy-run-${String(process.getuid?.() ?? 0)}.lock`)
  const { command, end } = work('old')
  const hasLockf = spawnSync('sh', ['-c', 'command -v lockf']).status === 0
  const locker = hasLockf ? ['lockf', '-k', '-s'] : ['flock', '--close']
  const isTaken = () => spawnSync(hasLockf ? 'lockf' : 'flock', [...(hasLockf ? ['-k', '-s', '-t', '0'] : ['--conflict-exit-code', '75', '--timeout', '0']), lock, 'true']).status === 75
  const works = start('works', [])
  await until('a test works', () => works.granted === 1)
  const window = quiet('--for', '1h', '--name', 'frames')
  await until('the window is prepared', () => window.output.includes('Not quiet yet'))
  const used = () => query<{ used: number }>('SELECT SUM(granted) AS used FROM runs')[0]?.used ?? 0
  await until('no slot is free', () => used() >= 2)
  // An old run with the lock started before the window. It gets the slots that it needs, and only when they are free.
  query(`INSERT INTO runs (scope, name, place, want, least, priority, asked, pid) VALUES (0, 'its tests', 'elsewhere', 2, 2, 2, 0, ${String(process.pid)})`)
  // The guard writes its entry again, so it saw the old run.
  query('UPDATE runs SET granted = 99 WHERE id = (SELECT blocker FROM quiet_window)')
  await until('the guard looked again', () => used() === 3)
  works.end()
  await until('the slots are free for it', () => used() === 0)
  assert.equal(hasWindow(), true)
  query("DELETE FROM runs WHERE name = 'its tests'")
  assert.equal(await window.closed, 0)
  assert.ok(isTaken())
  await until('no slot is free again', () => used() === 2)
  const old = launch(locker[0] ?? '', [...locker.slice(1), lock, ...command])
  assert.deepEqual(started(), [])
  pass(61)
  await until('the old run starts', () => started().includes('old'))
  assert.equal(used(), 0)
  end()
  await old.closed
})

void test('the note about the load says when a measurement started below the limit and did not stay there', () => {
  assert.match(describeLoad(2, 4.4, 5), /^The load was 2\.0 at the start and at most 4\.4/)
  assert.match(describeLoad(2, 14.2, 5), /^NOTE: the load rose from 2\.0 to 14\.2 .* Repeat the measurement/)
})
