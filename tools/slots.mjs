// One budget of test workers for all worktrees on this machine. `tools/slots.sh --help` describes it.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { availableParallelism, constants, totalmem } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
/** The code of `tools/heavy-run.sh` for a run that didn't start because it waited too long. */
const TIMED_OUT = 75
const UNAVAILABLE = 69
const POLL_MS = Number(process.env.TEST_SLOTS_POLL_MS ?? 1000)
const LINE_MS = Number(process.env.TEST_SLOTS_LINE_MS ?? 30_000)
const OLD_MS = 60 * 60_000
/** On a full machine, a run can wait for an hour without a problem. After the timeout, it loses its place. */
const DEFAULT_TIMEOUT_S = 90 * 60
/** After this wait, no other run passes a run. */
const TURN_MS = 10 * 60_000

/** The order of the queue. Runs with the same number start in the order of their requests. */
const OTHERS = 0
const MAIN_CHECKOUT = 1
/** It blocks all other heavy runs while it waits. */
const HEAVY_LOCK = 2

const HELP = `Usage: tools/slots.sh status
       tools/slots.sh set N | set default
       tools/slots.sh run [--slots N] [--min N] [--name TEXT] [--timeout SECONDS] -- COMMAND [ARGUMENT...]

All test runs of all worktrees on this machine share one budget of slots. One slot is one browser of a test with its helper processes, one
JVM of Gradle tests with its Postgres container, or one process of the unit tests.

You don't need this script to run tests: \`pnpm test\`, \`pnpm test:quick\` and the other \`pnpm test:...\` commands, \`./gradlew test\`,
\`tools/verify.sh\`, \`tools/e2e.sh\`, and \`tools/ci-like.sh\` take their slots themselves and give them back at their end.

  status         Prints the budget, the runs that have slots, and the runs that wait.
  set N          Changes the budget of the machine at once, for all runs that start from now on. Only the coordinator does this.
  set default    Goes back to the default: ${String(defaultBudget())} on this machine.
  run            Waits for slots, and then runs the command. {slots} in an argument becomes the number of its slots.
    --slots N    The most slots that the command can use. The default is 1. It gets fewer when fewer are free.
    --min N      The fewest slots that it needs. The default is 1.
    --name TEXT  A short text that other runs see while they wait.
    --timeout S  Fails with code ${String(TIMED_OUT)} when the wait is longer. The default is ${String(DEFAULT_TIMEOUT_S)} seconds.

The first run that asks is the first one that gets slots. Two kinds of runs go before the others: first the run that has the lock of
tools/heavy-run.sh, and then the runs in the main checkout, which are the checks of the coordinator.
When too few slots are free for a run, a later run can take them. After a wait of ${String(TURN_MS / 60_000)} minutes, nothing passes a run any more: the free
slots are kept for it. Nothing ever passes the run with the lock.
A run whose process is gone loses its slots at the next request. Nobody has to clean anything, so never delete the files of the budget.

Variables:
  TEST_SLOTS     The budget of this machine when nobody called \`set\`.`

/** Two thirds of the processors, and 3 GB of memory for each slot. See "The budget of test workers" in web/README.md for the measurements. */
export function defaultBudget(processors = availableParallelism(), memory = totalmem()) {
  return Math.max(2, Math.min(Math.floor((processors * 2) / 3), Math.floor(memory / 3e9)))
}

/** The same place as the lock of `tools/heavy-run.sh`. An agent can have another TMPDIR, so the variable doesn't count. */
function directory() {
  if (process.env.TEST_SLOTS_DIR) return process.env.TEST_SLOTS_DIR
  return join(temporary(), `test-slots-${user()}`)
}
const user = () => String(process.getuid?.() ?? 0)
const temporary = () => (process.platform === 'darwin' ? execFileSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim() : '/tmp')

/** In a worktree of `git worktree add`, `.git` is a file that names the directory of the main checkout. */
export function isMainCheckout(place) {
  return statSync(join(place, '.git'), { throwIfNoEntry: false })?.isDirectory() ?? false
}

/**
 * `tools/heavy-run.sh` writes its process ID into the file beside the lock and into HEAVY_RUN. The variable alone isn't enough: a process
 * can live longer than the heavy run that started it. The daemon of Gradle is no child of the heavy run, so its parents say nothing.
 */
function hasHeavyLock() {
  const pid = process.env.HEAVY_RUN
  if (!pid) return false
  try {
    const info = readFileSync(join(process.env.TEST_SLOTS_DIR ?? temporary(), `heavy-run-${user()}.lock.info`), 'utf8')
    return /, process (\d+)\s*$/.exec(info)?.[1] === pid && exists(Number(pid))
  } catch {
    return false
  }
}

function priorityOfThisRun() {
  if (hasHeavyLock()) return HEAVY_LOCK
  return isMainCheckout(root) ? MAIN_CHECKOUT : OTHERS
}

/**
 * The operating system locks the file of SQLite during a change, and it releases the lock when a process crashes. So two runs never
 * change the budget at the same time.
 */
async function openState() {
  let sqlite
  try {
    sqlite = await import('node:sqlite')
  } catch {
    throw Object.assign(new Error('The budget of test workers needs Node.js 26.'), { code: UNAVAILABLE })
  }
  const place = directory()
  mkdirSync(place, { recursive: true })
  const db = new sqlite.DatabaseSync(join(place, 'slots.db'), { timeout: 30_000 })
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope INTEGER NOT NULL,
      name TEXT NOT NULL,
      place TEXT NOT NULL,
      want INTEGER NOT NULL,
      least INTEGER NOT NULL,
      priority INTEGER NOT NULL,
      asked INTEGER NOT NULL,
      granted INTEGER NOT NULL DEFAULT 0,
      since INTEGER,
      pid INTEGER NOT NULL,
      started TEXT,
      child INTEGER,
      child_started TEXT
    )`)
  return db
}

function change(db, action) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = action()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** The start times of processes. A missing process has none. With another language or time zone, the same time would have another text. */
function startTimes(pids) {
  if (pids.length === 0) return new Map()
  let output
  try {
    output = execFileSync('ps', ['-o', 'pid=,lstart=', '-p', pids.join(',')], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch (error) {
    // `ps` ends with 1 when one of the processes is missing.
    if (error.status !== 1) return null
    output = String(error.stdout)
  }
  return new Map(output.split('\n').flatMap((line) => {
    const [, pid, started] = /^\s*(\d+)\s+(.*\S)/.exec(line) ?? []
    return pid ? [[Number(pid), started]] : []
  }))
}

function exists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** On Linux, `ps` computes the start from the time since the boot, so it can differ by a second. */
const isSameTime = (one, other) => Math.abs(Date.parse(one) - Date.parse(other)) <= 2000

/** Deletes the runs whose process is gone. The process ID alone isn't enough: another process can have it now. */
function clean(db) {
  const rows = db.prepare('SELECT * FROM runs').all()
  const times = startTimes([...new Set(rows.flatMap(({ pid, child }) => (child ? [pid, child] : [pid])))])
  const isAlive = (pid, started) => {
    if (!pid || !exists(pid)) return false
    const now = times?.get(pid)
    // Without a start time, nobody knows whether it is another process. Then the run keeps its slots.
    return !now || !started || isSameTime(now, started)
  }
  // After a kill of the run alone, its command still uses the machine.
  const dead = rows.filter((row) => !isAlive(row.pid, row.started) && !isAlive(row.child, row.child_started))
  if (dead.length === 0) return
  change(db, () => { for (const { id, scope } of dead) remove(db, id, scope) })
}

function remove(db, id, scope) {
  // The parts of a run can live longer than the run. They count for the machine then.
  db.prepare('UPDATE runs SET scope = ? WHERE scope = ?').run(scope, id)
  db.prepare('DELETE FROM runs WHERE id = ?').run(id)
}

const MACHINE = 0

function budgetOf(db, scope) {
  if (scope !== MACHINE) return db.prepare('SELECT granted FROM runs WHERE id = ?').get(scope)?.granted ?? 0
  const text = process.env.TEST_SLOTS
  return db.prepare("SELECT value FROM settings WHERE name = 'budget'").get()?.value ?? (/^[1-9]\d*$/.test(text ?? '') ? Number(text) : defaultBudget())
}

/**
 * Decides which waiting runs start now. `waiting` has the order of the queue.
 *
 * A run starts when its smallest number of slots is free. When it doesn't start, the next runs can take the free slots, until it has waited
 * for `TURN_MS`. From then on, the free slots are kept for it.
 *
 * @returns for each run: `count`, its slots or 0, and `keeper`, the earlier run for which the free slots are kept.
 */
export function plan(waiting, free, budget, now = Date.now()) {
  let left = free
  let keeper = null
  return waiting.map((row) => {
    const least = Math.max(1, Math.min(row.least, budget))
    const result = { row, least, left, count: !keeper && left >= least ? Math.min(row.want, left) : 0, keeper }
    // The slots of an earlier run that starts too are not free, also when that run didn't take them yet.
    left -= result.count
    if (!keeper && result.count === 0 && now >= turnOf(row)) keeper = row
    return result
  })
}

const turnOf = ({ priority, asked }) => (priority === HEAVY_LOCK ? asked : asked + TURN_MS)

function planOf(db, scope) {
  const budget = budgetOf(db, scope)
  const { used } = db.prepare('SELECT COALESCE(SUM(granted), 0) AS used FROM runs WHERE scope = ?').get(scope)
  return plan(db.prepare('SELECT * FROM runs WHERE scope = ? AND granted = 0 ORDER BY priority DESC, id').all(scope), budget - used, budget)
}

/** Gives slots to a run when it is its turn. */
function grant(db, id) {
  return change(db, () => {
    const { scope } = db.prepare('SELECT scope FROM runs WHERE id = ?').get(id)
    const { count } = planOf(db, scope).find(({ row }) => row.id === id)
    if (count > 0) db.prepare('UPDATE runs SET granted = ?, since = ? WHERE id = ?').run(count, Date.now(), id)
    return count
  })
}

const clock = (time) => new Date(time).toTimeString().slice(0, 5)

/** Why a run waits. */
function reasonOf({ row, least, left, count, keeper }) {
  if (count > 0) return 'starts now'
  if (keeper) return `${left >= least ? 'fits, but' : `needs ${String(least)}, and`} the free slots are kept for ${keeper.place} (${keeper.name}) since ${clock(turnOf(keeper))}`
  const needs = `needs ${String(least)}, ${String(left)} free`
  return Date.now() < turnOf(row) ? `${needs}, others can pass it until ${clock(turnOf(row))}` : `${needs}, nothing passes it since ${clock(turnOf(row))}`
}

const minutesSince = (time) => Math.floor((Date.now() - time) / 60_000)
function describeHolders(db, scope) {
  const holders = db.prepare('SELECT * FROM runs WHERE scope = ? AND granted > 0 ORDER BY since').all(scope)
  const used = holders.reduce((sum, { granted }) => sum + granted, 0)
  const names = holders.map(({ granted, name, place, since, pid }) => {
    const old = Date.now() - since > OLD_MS ? `, for ${String(minutesSince(since))} minutes, process ${String(pid)}: is it forgotten?` : ''
    return `${place} (${String(granted)}, ${name}${old})`
  })
  return `${String(used)} of ${String(budgetOf(db, scope))} in use by: ${names.join('; ') || 'nobody'}`
}

/**
 * Waits for slots and takes them. The slots go back with `release`, or when this process ends.
 *
 * @param {{ want?: number, least?: number, name: string, timeout?: number, isShared?: boolean, say?: (line: string) => void }} options
 *   `isShared`: the processes with `env` divide the slots, and each one asks for its own. Without it, one command uses all slots.
 */
export async function acquire({ want = 1, least = 1, name, timeout = DEFAULT_TIMEOUT_S, isShared = false, say = (line) => { console.error(line) } }) {
  // A command inside a run that has slots already.
  const inherited = Number(process.env.TEST_SLOTS_GRANTED ?? 0)
  if (inherited > 0) return { count: Math.min(want, inherited), env: {}, setChild: () => {}, release: () => {} }

  const db = await openState()
  clean(db)
  const started = startTimes([process.pid])?.get(process.pid) ?? null
  const id = change(db, () => {
    const outer = Number(process.env.TEST_SLOTS_SCOPE ?? MACHINE)
    // The outer run can be gone.
    const scope = budgetOf(db, outer) > 0 ? outer : MACHINE
    return Number(db.prepare('INSERT INTO runs (scope, name, place, want, least, priority, asked, pid, started) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(scope, name, basename(root), want, Math.min(least, want), priorityOfThisRun(), Date.now(), process.pid, started).lastInsertRowid)
  })
  let isHeld = true
  const release = () => {
    if (!isHeld) return
    isHeld = false
    process.removeListener('exit', release)
    change(db, () => {
      const row = db.prepare('SELECT scope FROM runs WHERE id = ?').get(id)
      if (row) remove(db, id, row.scope)
    })
    db.close()
  }
  process.once('exit', release)

  const start = Date.now()
  let nextLine = start
  for (;;) {
    const count = grant(db, id)
    if (count > 0) {
      const env = isShared ? { TEST_SLOTS_SCOPE: String(id) } : { TEST_SLOTS_GRANTED: String(count) }
      const setChild = (pid) => { db.prepare('UPDATE runs SET child = ?, child_started = ? WHERE id = ?').run(pid, startTimes([pid])?.get(pid) ?? null, id) }
      if (nextLine > start) say(`Got ${String(count)} test ${count === 1 ? 'slot' : 'slots'} after ${String(Math.round((Date.now() - start) / 1000))} s.`)
      return { count, env, setChild, release }
    }
    const { scope } = db.prepare('SELECT scope FROM runs WHERE id = ?').get(id)
    if (Date.now() - start >= timeout * 1000) {
      const holders = describeHolders(db, scope)
      release()
      throw Object.assign(new Error(`No test slot after ${String(timeout)} s, so no test ran, and the run lost its place in the queue: ${holders}. This is no failure of a test. Look at tools/slots.sh status. When a holder seems forgotten, report it to the coordinator. If not, start the same command again in the background.`), { code: TIMED_OUT })
    }
    if (Date.now() >= nextLine) {
      const queue = planOf(db, scope)
      const ahead = queue.findIndex(({ row }) => row.id === id)
      say(`Waiting for a test slot: ${describeHolders(db, scope)}. ${String(ahead)} ${ahead === 1 ? 'run is' : 'runs are'} before this one. This run ${reasonOf(queue[ahead])}.`)
      nextLine = Date.now() + LINE_MS
    }
    await new Promise((resolve) => { setTimeout(resolve, POLL_MS) })
    clean(db)
  }
}

/** Runs a command, passes the signals to it, and ends as it ends. */
async function runCommand(options, [command, ...rest]) {
  // A signal during the wait ends this process, and the handler of `exit` gives the place in the queue back.
  let child = null
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      // A terminal sends its signal to the command too.
      if (child && signal === 'SIGINT' && process.stdin.isTTY) return
      if (child) child.kill(signal)
      else process.exit(128 + constants.signals[signal])
    })
  }
  const { count, env, setChild, release } = await acquire(options)
  const inner = { ...process.env, ...env }
  child = spawn(command, rest.map((each) => each.replaceAll('{slots}', String(count))), { stdio: 'inherit', env: inner })
  const end = new Promise((resolve) => {
    child.once('error', (error) => {
      console.error(error.message)
      resolve(127)
    })
    child.once('close', (code, signal) => { resolve(code ?? 128 + constants.signals[signal]) })
  })
  if (child.pid) setChild(child.pid)
  const code = await end
  release()
  process.exit(code)
}

/** Holds slots until the input closes. The input of a killed process closes too. The tests of Gradle use it. */
async function hold(options) {
  process.stdin.resume()
  const closed = new Promise((resolve) => { process.stdin.once('end', resolve).once('error', resolve) })
  void closed.then(() => { process.exit(0) })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { process.exit(0) })
  const { count } = await acquire({ ...options, say: (line) => { console.log(line) } })
  console.log(`GRANTED ${String(count)}`)
  await closed
}

/** The budget of the machine, for a run that asks for a share of it. */
export async function readBudget() {
  const db = await openState()
  const budget = budgetOf(db, MACHINE)
  db.close()
  return budget
}

const PLACES = { [MAIN_CHECKOUT]: ', goes first (main checkout)', [HEAVY_LOCK]: ', goes first (has the lock of the heavy runs)' }

async function status() {
  const db = await openState()
  clean(db)
  const budget = budgetOf(db, MACHINE)
  const rows = db.prepare('SELECT * FROM runs ORDER BY granted = 0, granted > 0 AND since, priority DESC, id').all()
  const machine = rows.filter(({ scope }) => scope === MACHINE)
  const used = machine.reduce((sum, { granted }) => sum + granted, 0)
  const isSet = db.prepare("SELECT value FROM settings WHERE name = 'budget'").get() !== undefined
  console.log(`Budget: ${String(budget)} slots${isSet ? `, from \`set\`. The default is ${String(defaultBudget())}` : ''}. In use: ${String(used)}.`)
  const reasons = new Map([...new Set(rows.map(({ scope }) => scope))].flatMap((scope) => planOf(db, scope)).map((each) => [each.row.id, reasonOf(each)]))
  const print = (row, indent) => {
    const { id, granted, want, name, place, since, asked, pid, priority } = row
    const state = granted > 0
      ? `${String(granted).padStart(2)} ${granted === 1 ? 'slot ' : 'slots'} since ${clock(since)} (${String(minutesSince(since))} min)${Date.now() - since > OLD_MS ? ', is it forgotten?' : ''}`
      : `waits since ${clock(asked)} (${String(minutesSince(asked))} min) for ${String(want)}${PLACES[priority] ?? ''}: ${reasons.get(id) ?? 'starts now'}`
    console.log(`${indent}${state}  ${place}  ${name}  process ${String(pid)}`)
    for (const inner of rows.filter(({ scope }) => scope === id)) print(inner, `${indent}    `)
  }
  for (const row of machine) print(row, '  ')
  db.close()
}

async function setBudget(text) {
  const isDefault = text === 'default'
  if (!isDefault && !/^[1-9]\d{0,2}$/.test(text ?? '')) return usage('`set` needs a number above 0, or "default".')
  const db = await openState()
  if (isDefault) db.exec("DELETE FROM settings WHERE name = 'budget'")
  else db.prepare("INSERT INTO settings (name, value) VALUES ('budget', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(Number(text))
  db.close()
  await status()
}

function usage(problem) {
  console.error(`${problem}\n\n${HELP}`)
  process.exit(2)
}

async function main([command, ...args]) {
  if (command === '--help' || command === '-h' || args[0] === '--help') return console.log(HELP)
  if (command === 'status') return status()
  if (command === 'set') return setBudget(args[0])
  if (command !== 'run' && command !== 'hold') return usage(command ? `Unknown command: ${command}` : 'A command is missing.')
  const options = { name: '' }
  while (args.length > 0 && args[0] !== '--') {
    const option = args.shift()
    const value = args.shift()
    const count = /^[1-9]\d*$/.test(value ?? '') ? Number(value) : null
    if (option === '--name' && value) options.name = value
    else if (option === '--slots' && count) options.want = count
    else if (option === '--min' && count) options.least = count
    else if (option === '--timeout' && count) options.timeout = count
    else return usage(`Wrong option: ${option ?? ''} ${value ?? ''}`)
  }
  args.shift()
  if (command === 'hold') return hold({ ...options, name: options.name || 'tests' })
  if (args.length === 0) return usage('`run` needs a command after "--".')
  return runCommand({ ...options, name: options.name || basename(args[0]) }, args)
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exit(typeof error.code === 'number' ? error.code : 1)
  })
}
