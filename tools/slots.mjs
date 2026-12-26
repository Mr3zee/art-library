// One budget of test workers for all worktrees on this machine. `tools/slots.sh --help` describes it.
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { availableParallelism, constants, totalmem } from 'node:os'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeQueue } from './heavyQueue.mjs'
import { change, clean, clock, currentTime, describeWindow, isMainCheckout, LINE_MS, minutesSince, openState, place, POLL_MS, readInfo, readWindow, removeRun, root, sleep, startOf, TIMED_OUT } from './machine.mjs'
import { describeOpenWindow, endWindow, openWindow } from './quietWindow.mjs'

export { isMainCheckout }
const OLD_MS = 60 * 60_000
const LONGEST_WINDOW_MS = 2 * 60 * 60_000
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
       tools/slots.sh quiet --for TIME --name TEXT [--wait TIME] | quiet --end
       tools/slots.sh run [--slots N] [--min N] [--name TEXT] [--timeout SECONDS] -- COMMAND [ARGUMENT...]

All test runs of all worktrees on this machine share one budget of slots. One slot is one browser of a test with its helper processes, one
JVM of Gradle tests with its Postgres container, or one process of the unit tests.

You don't need this script to run tests: \`pnpm test\`, \`pnpm test:quick\` and the other \`pnpm test:...\` commands, \`./gradlew test\`,
\`tools/verify.sh\`, \`tools/e2e.sh\`, and \`tools/ci-like.sh\` take their slots themselves and give them back at their end.

  status         Prints the budget, the runs that have slots, the runs that wait, the quiet window, and the heavy runs in their order.
  set N          Changes the budget of the machine at once, for all runs that start from now on. Only the coordinator does this.
  set default    Goes back to the default: ${String(defaultBudget())} on this machine.
  quiet          Prepares a quiet machine for one measurement. Only the coordinator does this, in the main checkout. From now on, no test starts, and
                 the lock of the heavy runs is reserved. Tests that run go on to their end, and each run that waits keeps its place. The command
                 ends when no slot is in use, no heavy run works, and the load is low. The window is open from then on.
    --for TIME   How long the window is open, for example 20m. Then it ends itself.
    --name TEXT  The name of the measurement or of its worktree. The measurement starts with tools/heavy-run.sh --measure --name TEXT.
    --wait TIME  How long to wait for the quiet machine. After it, the tests go on, and the command fails with code ${String(TIMED_OUT)}. The default is 30m.
    --end        Ends the window now.
                 The window can't stop work that takes no slots: compile jobs, dev servers, and the apps of the person at the machine.
  run            Waits for slots, and then runs the command. {slots} in an argument becomes the number of its slots.
    --slots N    The most slots that the command can use. The default is 1. It gets fewer when fewer are free.
    --min N      The fewest slots that it needs. The default is 1.
    --name TEXT  A short text that other runs see while they wait.
    --timeout S  Fails with code ${String(TIMED_OUT)} when the wait is longer. The default is ${String(DEFAULT_TIMEOUT_S)} seconds.
                 The time of a quiet window doesn't count.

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

/**
 * `tools/heavy-run.sh` writes its process ID into the file beside the lock and into HEAVY_RUN. The variable alone isn't enough: a process
 * can live longer than the heavy run that started it. The daemon of Gradle is no child of the heavy run, so its parents say nothing.
 */
function hasHeavyLock() {
  const pid = Number(process.env.HEAVY_RUN)
  return pid > 0 && readInfo()?.pid === pid
}

function priorityOfThisRun() {
  if (hasHeavyLock()) return HEAVY_LOCK
  return isMainCheckout(root) ? MAIN_CHECKOUT : OTHERS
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
 * A run that starts takes the slots that it wants. It leaves the slots that later runs of its own priority need for their start, when those
 * runs waited for `TURN_MS`. So a run that wants 6 and needs 3 doesn't keep three runs of one slot waiting for an hour.
 *
 * @returns for each run: `count`, its slots or 0, and `keeper`, the earlier run for which the free slots are kept.
 */
export function plan(waiting, free, budget, now = currentTime()) {
  let left = free
  let keeper = null
  const leastOf = (row) => Math.max(1, Math.min(row.least, budget))
  /** The slots that the runs after `index` take for their start, when `rest` slots are free for them. Only a run of the same priority that waited for `TURN_MS` counts. */
  const startsAfter = (index, rest) => {
    let used = 0
    for (const later of waiting.slice(index + 1)) {
      if (later.priority !== waiting[index].priority || now < turnOf(later)) continue
      if (leastOf(later) <= rest - used) used += leastOf(later)
      else break
    }
    return used
  }
  return waiting.map((row, index) => {
    const least = leastOf(row)
    const result = { row, least, left, count: !keeper && left >= least ? Math.min(row.want, left - startsAfter(index, left - least)) : 0, keeper }
    // The slots of an earlier run that starts too are not free, also when that run didn't take them yet.
    left -= result.count
    if (!keeper && result.count === 0 && now >= turnOf(row)) keeper = row
    return result
  })
}

const turnOf = ({ priority, asked }) => (priority === HEAVY_LOCK ? asked : asked + TURN_MS)

/** The fewest slots that a run needs now. After a wait of `later.after` milliseconds, it takes `later.least` instead of more. */
export const leastNow = (least, later, waited) => (later && waited >= later.after ? Math.min(least, later.least) : least)

/** The runs that have slots. The entry that blocks the scripts of an older version during a quiet window isn't one of them. */
const holdersOf = (db, scope) => db.prepare('SELECT * FROM runs WHERE scope = ? AND granted > 0 AND id NOT IN (SELECT blocker FROM quiet_window) ORDER BY since').all(scope)

function planOf(db, scope) {
  const budget = budgetOf(db, scope)
  const used = holdersOf(db, scope).reduce((sum, { granted }) => sum + granted, 0)
  const waiting = db.prepare('SELECT * FROM runs WHERE scope = ? AND granted = 0 ORDER BY priority DESC, id').all(scope)
  const window = scope === MACHINE ? readWindow(db) : null
  if (!window) return plan(waiting, budget - used, budget)
  // The run with the lock started before the window, or it is the measurement. The parts of a run that works already have the scope of that run.
  const isHeavy = ({ priority }) => priority === HEAVY_LOCK
  return [...plan(waiting.filter(isHeavy), budget - used, budget), ...waiting.filter((row) => !isHeavy(row)).map((row) => ({ row, count: 0, window }))]
}

/** Gives slots to a run when it is its turn. */
function grant(db, id) {
  return change(db, () => {
    const { scope } = db.prepare('SELECT scope FROM runs WHERE id = ?').get(id)
    const { count } = planOf(db, scope).find(({ row }) => row.id === id)
    if (count > 0) db.prepare('UPDATE runs SET granted = ?, since = ? WHERE id = ?').run(count, currentTime(), id)
    return count
  })
}

/** Why a run waits. */
function reasonOf({ row, least, left, count, keeper, window }) {
  if (window) return `keeps its place: ${describeWindow(window, 'tests')}`
  if (count > 0) return 'starts now'
  if (keeper) return `${left >= least ? 'fits, but' : `needs ${String(least)}, and`} the free slots are kept for ${keeper.place} (${keeper.name}) since ${clock(turnOf(keeper))}`
  const needs = `needs ${String(least)}, ${String(left)} free`
  return currentTime() < turnOf(row) ? `${needs}, others can pass it until ${clock(turnOf(row))}` : `${needs}, nothing passes it since ${clock(turnOf(row))}`
}

function describeHolders(db, scope) {
  const holders = holdersOf(db, scope)
  const used = holders.reduce((sum, { granted }) => sum + granted, 0)
  const names = holders.map(({ granted, name, place, since, pid }) => {
    const old = currentTime() - since > OLD_MS ? `, for ${String(minutesSince(since))} minutes, process ${String(pid)}: is it forgotten?` : ''
    return `${place} (${String(granted)}, ${name}${old})`
  })
  return `${String(used)} of ${String(budgetOf(db, scope))} in use by: ${names.join('; ') || 'nobody'}`
}

/**
 * Waits for slots and takes them. The slots go back with `release`, or when this process ends.
 *
 * @param {{ want?: number, least?: number, later?: { least: number, after: number }, name: string, timeout?: number, isShared?: boolean, say?: (line: string) => void }} options
 *   `later`: a smaller `least` after a wait of `after` milliseconds, so that a full machine doesn't stop the run for long.
 *   `isShared`: the processes with `env` divide the slots, and each one asks for its own. Without it, one command uses all slots.
 * @returns `count`, the slots, `waited`, the milliseconds before the start, and `least`, the fewest slots that the run needed at its start.
 */
export async function acquire({ want = 1, least = 1, later = null, name, timeout = DEFAULT_TIMEOUT_S, isShared = false, say = (line) => { console.error(line) } }) {
  // A command inside a run that has slots already.
  const inherited = Number(process.env.TEST_SLOTS_GRANTED ?? 0)
  if (inherited > 0) return { count: Math.min(want, inherited), waited: 0, least, env: {}, setChild: () => {}, release: () => {} }

  const db = await openState()
  clean(db)
  const start = currentTime()
  const id = change(db, () => {
    const outer = Number(process.env.TEST_SLOTS_SCOPE ?? MACHINE)
    // The outer run can be gone.
    const scope = budgetOf(db, outer) > 0 ? outer : MACHINE
    return Number(db.prepare('INSERT INTO runs (scope, name, place, want, least, priority, asked, pid, started) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(scope, name, place, want, Math.min(least, want), priorityOfThisRun(), start, process.pid, startOf(process.pid)).lastInsertRowid)
  })
  let isHeld = true
  const release = () => {
    if (!isHeld) return
    isHeld = false
    process.removeListener('exit', release)
    change(db, () => {
      const row = db.prepare('SELECT scope FROM runs WHERE id = ?').get(id)
      if (row) removeRun(db, id, row.scope)
    })
    db.close()
  }
  process.once('exit', release)

  let nextLine = start
  let inWindow = 0
  let wasOpen = false
  let last = start
  let needed = Math.min(least, want)
  for (;;) {
    const count = grant(db, id)
    if (count > 0) {
      const env = isShared ? { TEST_SLOTS_SCOPE: String(id) } : { TEST_SLOTS_GRANTED: String(count) }
      const setChild = (pid) => { db.prepare('UPDATE runs SET child = ?, child_started = ? WHERE id = ?').run(pid, startOf(pid), id) }
      if (nextLine > start) say(`Got ${String(count)} test ${count === 1 ? 'slot' : 'slots'} after ${String(Math.round((currentTime() - start) / 1000))} s.`)
      return { count, waited: currentTime() - start, least: needed, env, setChild, release }
    }
    const { scope } = db.prepare('SELECT scope FROM runs WHERE id = ?').get(id)
    // The time of a quiet window is no wait for other tests, so it costs no run its place.
    const isOpen = scope === MACHINE && readWindow(db) !== null
    const now = currentTime()
    if (isOpen || wasOpen) inWindow += now - last
    wasOpen = isOpen
    last = now
    // The row has the number, because the other runs plan with it too.
    const fewest = leastNow(needed, later, last - start - inWindow)
    if (fewest < needed) {
      needed = fewest
      change(db, () => db.prepare('UPDATE runs SET least = ? WHERE id = ?').run(needed, id))
      continue
    }
    if (last - start - inWindow >= timeout * 1000) {
      const holders = describeHolders(db, scope)
      release()
      throw Object.assign(new Error(`No test slot after ${String(timeout)} s, so no test ran, and the run lost its place in the queue: ${holders}. This is no failure of a test. Look at tools/slots.sh status. When a holder seems forgotten, report it to the coordinator. If not, start the same command again in the background.`), { code: TIMED_OUT })
    }
    if (currentTime() >= nextLine) {
      const queue = planOf(db, scope)
      const ahead = queue.findIndex(({ row }) => row.id === id)
      say(`Waiting for a test slot: ${describeHolders(db, scope)}. ${String(ahead)} ${ahead === 1 ? 'run is' : 'runs are'} before this one. This run ${reasonOf(queue[ahead])}.`)
      nextLine = currentTime() + LINE_MS
    }
    await sleep(POLL_MS)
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
  const rows = db.prepare('SELECT * FROM runs WHERE id NOT IN (SELECT blocker FROM quiet_window) ORDER BY granted = 0, granted > 0 AND since, priority DESC, id').all()
  const machine = rows.filter(({ scope }) => scope === MACHINE)
  const used = machine.reduce((sum, { granted }) => sum + granted, 0)
  const isSet = db.prepare("SELECT value FROM settings WHERE name = 'budget'").get() !== undefined
  console.log(`Budget: ${String(budget)} slots${isSet ? `, from \`set\`. The default is ${String(defaultBudget())}` : ''}. In use: ${String(used)}.`)
  const reasons = new Map([...new Set(rows.map(({ scope }) => scope))].flatMap((scope) => planOf(db, scope)).map((each) => [each.row.id, reasonOf(each)]))
  const print = (row, indent) => {
    const { id, granted, want, name, place, since, asked, pid, priority } = row
    const state = granted > 0
      ? `${String(granted).padStart(2)} ${granted === 1 ? 'slot ' : 'slots'} since ${clock(since)} (${String(minutesSince(since))} min)${currentTime() - since > OLD_MS ? ', is it forgotten?' : ''}`
      : `waits since ${clock(asked)} (${String(minutesSince(asked))} min) for ${String(want)}${PLACES[priority] ?? ''}: ${reasons.get(id) ?? 'starts now'}`
    console.log(`${indent}${state}  ${place}  ${name}  process ${String(pid)}`)
    for (const inner of rows.filter(({ scope }) => scope === id)) print(inner, `${indent}    `)
  }
  for (const row of machine) print(row, '  ')
  console.log(describeOpenWindow(db))
  console.log(describeQueue(db).join('\n'))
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

/** Milliseconds from a text such as 20m. */
function timeOf(text) {
  const [, number, unit] = /^([1-9]\d*)([smh])$/.exec(text ?? '') ?? []
  return number ? Number(number) * { s: 1000, m: 60_000, h: 3_600_000 }[unit] : null
}

async function quiet(args) {
  if (!isMainCheckout(root)) {
    console.error('Only the coordinator opens and ends a quiet window, in the main checkout. In a worktree, ask the coordinator, and start your measurement with tools/heavy-run.sh --quiet-window.')
    process.exit(2)
  }
  if (args.length === 1 && args[0] === '--end') return endWindow()
  const options = { length: null, name: null, bound: 30 * 60_000 }
  while (args.length > 0) {
    const [option, value] = args.splice(0, 2)
    if (option === '--for' && timeOf(value)) options.length = timeOf(value)
    else if (option === '--wait' && timeOf(value)) options.bound = timeOf(value)
    else if (option === '--name' && value) options.name = value
    else return usage(`Wrong option: ${option} ${value ?? ''}`)
  }
  if (!options.length || !options.name) return usage('`quiet` needs --for and --name.')
  if (Math.max(options.length, options.bound) > LONGEST_WINDOW_MS) return usage('A quiet window and its preparation take 2 hours each at most.')
  const db = await openState()
  return openWindow(db, { ...options, budget: budgetOf(db, MACHINE) })
}

function usage(problem) {
  console.error(`${problem}\n\n${HELP}`)
  process.exit(2)
}

async function main([command, ...args]) {
  if (command === '--help' || command === '-h' || args[0] === '--help') return console.log(HELP)
  if (command === 'status') return status()
  if (command === 'set') return setBudget(args[0])
  if (command === 'quiet') return quiet(args)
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
