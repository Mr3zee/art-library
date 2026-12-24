// The queue of the heavy runs. `tools/heavy-run.sh --help` describes it. Only that script starts this file.
import { spawn } from 'node:child_process'
import { realpathSync, writeFileSync } from 'node:fs'
import { constants } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { change, clean, clock, currentLoad, currentTime, describeWindow, infoFile, LINE_MS, loadLimit, lockCommand, minutesSince, openState, place, POLL_MS, readInfo, readWindow, root, sleep, startOf, TIMED_OUT } from './machine.mjs'

const LOAD_MS = Math.min(5000, POLL_MS * 5)
const load = (value) => value.toFixed(1)

/** The runs that wait for the lock, in their order. A run with `--quiet-window` waits only for its window, so it blocks nobody. */
const waitingFor = (db) => db.prepare('SELECT * FROM heavy_runs WHERE since IS NULL AND needs_window = 0 ORDER BY id').all()
export const runningInWindow = (db) => db.prepare("SELECT * FROM heavy_runs WHERE since IS NOT NULL AND way = 'window'").get()

/** A window is for the measurements with its name, or for the ones in the worktree with its name. */
const isFor = (window, row) => row.measures === 1 && [row.name, row.place].includes(window.name)

/**
 * Decides whether a run can start now, and how: `lock` waits for the lock of the operating system. `window` needs no lock, because the guard of the
 * quiet window has it.
 */
function turnOf(db, row) {
  const window = readWindow(db)
  if (window && isFor(window, row)) {
    if (!window.ends) return { reason: 'the machine is getting quiet for this measurement, see tools/slots.sh status' }
    const first = runningInWindow(db) ?? db.prepare('SELECT * FROM heavy_runs WHERE since IS NULL AND id < ? ORDER BY id').all(row.id).find((other) => isFor(window, other))
    if (first) return { reason: `the quiet window is open, and ${first.name} in ${first.place} is before this run` }
    if (currentLoad() > loadLimit()) return { reason: `the quiet window is open, but the load is ${load(currentLoad())}, and a measurement needs ${String(loadLimit())} or less` }
    return { start: 'window' }
  }
  if (window) return { reason: describeWindow(window, 'heavy runs') }
  if (row.needs_window) return { reason: `no quiet window is open for ${row.name} or ${row.place}. The coordinator opens it` }
  return waitingFor(db)[0]?.id === row.id ? { start: 'lock' } : {}
}

function ordinal(number) {
  const ending = number % 100 > 10 && number % 100 < 14 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[number % 10] ?? 'th')
  return `${String(number)}${ending}`
}

function holder() {
  const info = readInfo()
  return info ? `${info.name}, in ${info.place}, since ${info.since}` : 'nobody'
}

function describeWait(db, row) {
  const { reason } = turnOf(db, row)
  const window = readWindow(db)
  if (row.needs_window || (window && isFor(window, row))) return `Waiting for a quiet window: ${reason ?? 'this run starts now'}.`
  const ahead = waitingFor(db).filter(({ id }) => id < row.id)
  return `Waiting for the lock of the heavy runs: ${[
    ordinal(ahead.length + 1),
    `holder: ${holder()}`,
    ...(ahead.length > 0 ? [`ahead: ${ahead.map(({ name, place, asked }) => `${name}, in ${place}, since ${clock(asked)}`).join(', ')}`] : []),
    ...(reason ? [reason] : []),
  ].join('; ')}.`
}

/** The holder of the lock and its queue, for the status commands. */
export function describeQueue(db) {
  const current = readInfo()
  const waiting = db.prepare('SELECT * FROM heavy_runs WHERE since IS NULL ORDER BY needs_window, id').all()
  return [
    current ? `Heavy run: ${holder()}, process ${String(current.pid)}` : 'No heavy run.',
    ...waiting.map((row, index) => {
      const { reason } = turnOf(db, row)
      const position = row.needs_window ? 'needs a quiet window' : ordinal(index + 1)
      return `  ${position}, waits since ${clock(row.asked)} (${String(minutesSince(row.asked))} min)${reason ? `: ${reason}` : ''}  ${row.place}  ${row.name}  process ${String(row.pid)}`
    }),
  ]
}

/** What the reader of a measurement must know about the load. */
export function describeLoad(first, highest, limit) {
  if (highest <= limit) return `The load was ${load(first)} at the start and at most ${load(highest)} during the measurement. The limit at the start is ${String(limit)}.`
  return `NOTE: the load rose from ${load(first)} to ${load(highest)} during the measurement, above the limit of ${String(limit)} for its start. The measured command is a part of this load. ` +
    'Other work, for example a compile job, can have changed the numbers. Repeat the measurement before you believe a bad number.'
}

/** Waits for the turn of a run, runs the command, and ends as it ends. */
async function run({ name, measures, needsWindow, timeout, inner }) {
  const db = await openState()
  clean(db)
  const start = currentTime()
  let id = null
  const read = () => db.prepare('SELECT * FROM heavy_runs WHERE id = ?').get(id)
  let child = null
  // Before the entry: a signal that comes a moment after it must remove it too.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      const command = read()?.child
      // A terminal sends its signal to the command too.
      if (command && signal === 'SIGINT' && process.stdin.isTTY) return
      if (command) {
        try { process.kill(command, signal) } catch { /* It ended a moment ago. */ }
      } else {
        // `start` refuses a command whose entry is gone, so nothing starts after this.
        child?.process.kill('SIGTERM')
        process.exit(128 + constants.signals[signal])
      }
    })
  }
  id = change(db, () => Number(db.prepare('INSERT INTO heavy_runs (name, place, measures, needs_window, asked, pid, started) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, place, Number(measures), Number(needsWindow), start, process.pid, startOf(process.pid)).lastInsertRowid))
  process.once('exit', () => { db.prepare('DELETE FROM heavy_runs WHERE id = ?').run(id) })

  /** Makes the attempts before this one invalid. It returns null when the command runs already. */
  const nextAttempt = (way) => db.prepare('UPDATE heavy_runs SET attempt = attempt + 1, way = ? WHERE id = ? AND since IS NULL RETURNING attempt').get(way, id)?.attempt ?? null

  /** The lock comes first, and then `start` decides. The state can change while the operating system lets the run wait. */
  function launch(way) {
    const command = [...(way === 'lock' ? lockCommand() : []), join(root, 'tools/heavy-run.sh'), '--inside', `${String(id)}.${String(nextAttempt(way))}`, ...inner]
    const process = spawn(command[0], command.slice(1), { stdio: 'inherit' })
    const each = { way, process, code: null, closed: new Promise((resolve) => { process.once('close', resolve) }) }
    process.once('error', (error) => {
      console.error(error.message)
      each.code = 127
    })
    process.once('close', (code, signal) => { each.code ??= code ?? 128 + constants.signals[signal] })
    return each
  }

  let nextLine = start
  let hadWindow = false
  let first = null
  for (;;) {
    // The load before the start: it is read before the question whether the command started.
    const before = currentLoad()
    if (read().since) break
    first = before
    // A command that ended without a start didn't get its turn.
    if (child?.code === 127) process.exit(127)
    if (child?.code != null) child = null
    const row = read()
    const window = readWindow(db)
    const isMine = window !== null && isFor(window, row)
    if (needsWindow && hadWindow && !isMine) {
      console.error('The quiet window ended before this measurement could start. Ask the coordinator for another one.')
      process.exit(TIMED_OUT)
    }
    hadWindow ||= isMine
    const turn = turnOf(db, row)
    if (child && child.way !== turn.start) {
      if (nextAttempt(null) !== null) child.process.kill('SIGTERM')
    } else if (!child && turn.start) {
      first = currentLoad()
      child = launch(turn.start)
    }
    const hasTime = timeout === null || currentTime() - start < timeout * 1000
    if (!hasTime && change(db, () => db.prepare('DELETE FROM heavy_runs WHERE id = ? AND since IS NULL').run(id).changes) > 0) {
      child?.process.kill('SIGTERM')
      console.error(`The heavy run did not start after ${String(timeout)} s, and it lost its place.`)
      process.exit(TIMED_OUT)
    }
    // A run whose turn it is starts in a moment. It says that it waits only when somebody has the lock.
    if (currentTime() >= nextLine && !(turn.start && !readInfo())) {
      console.error(describeWait(db, row))
      nextLine = currentTime() + LINE_MS
    }
    await sleep(POLL_MS)
    clean(db)
  }

  let highest = first
  let windowEnd = null
  let nextLoad = 0
  const sample = () => {
    highest = Math.max(highest, currentLoad())
    if (child.way === 'window' && !readWindow(db)) windowEnd ??= currentTime()
    nextLoad = currentTime() + LOAD_MS
  }
  while (child.code === null) {
    if (measures && currentTime() >= nextLoad) sample()
    await Promise.race([sleep(POLL_MS), child.closed])
  }
  if (measures && child.code !== TIMED_OUT) {
    sample()
    console.error(describeLoad(first, highest, loadLimit()))
    if (windowEnd) console.error(`NOTE: the quiet window ended at ${clock(windowEnd)}, before the end of the measurement. Tests could start from then on.`)
  }
  process.exit(child.code)
}

/** `tools/heavy-run.sh --inside` calls this with the lock, before the command. The process ID stays the one of the command. */
async function start(entry, pid) {
  const [id, attempt] = entry.split('.').map(Number)
  const db = await openState()
  clean(db)
  const isStarted = change(db, () => {
    const row = db.prepare('SELECT * FROM heavy_runs WHERE id = ? AND attempt = ? AND since IS NULL').get(id, attempt)
    if (!row || turnOf(db, row).start !== row.way) return false
    db.prepare('UPDATE heavy_runs SET since = ?, child = ?, child_started = ? WHERE id = ?').run(currentTime(), pid, startOf(pid), id)
    writeFileSync(infoFile(), `${row.name}, in ${process.cwd()}, since ${new Date().toTimeString().slice(0, 8)}, process ${String(pid)}\n`)
    // In a window, `turnOf` checked it.
    if (row.measures && row.way === 'lock') checkLoad()
    return true
  })
  if (!isStarted) process.exitCode = TIMED_OUT
}

function checkLoad() {
  if (currentLoad() <= loadLimit()) return
  console.error(`The load of this machine is ${load(currentLoad())}, and a measurement needs ${String(loadLimit())} or less. Ask the coordinator for a quiet window, see tools/heavy-run.sh --help.`)
  process.exitCode = TIMED_OUT
}

async function main([command, ...args]) {
  if (command === 'start') return start(args[0], Number(args[1]))
  if (command === 'check-load') return checkLoad()
  if (command === 'status') {
    const db = await openState()
    clean(db)
    console.log(describeQueue(db).join('\n'))
    return db.close()
  }
  const [name, measures, needsWindow, timeout, ...inner] = args
  if (timeout && !/^\d+$/.test(timeout)) {
    console.error('--timeout needs a number of seconds.')
    process.exit(2)
  }
  return run({ name, measures: measures !== '', needsWindow: needsWindow !== '', timeout: timeout ? Number(timeout) : null, inner })
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exit(typeof error.code === 'number' ? error.code : 1)
  })
}
