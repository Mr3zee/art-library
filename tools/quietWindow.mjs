// The quiet window: a time without tests and without other heavy runs, for one measurement. `tools/slots.sh --help` describes it.
//
// A process of its own guards the window, because the command that opens it ends when the machine is quiet. The guard holds the lock of the heavy
// runs, and it has an entry that uses all slots. So the window also stops scripts of an older version. When the guard dies, the window ends.
import { spawn } from 'node:child_process'
import { closeSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { constants } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runningInWindow } from './heavyQueue.mjs'
import { change, clean, clock, currentLoad, currentTime, describeWindow, directory, infoFile, LINE_MS, loadLimit, lockCommand, openState, place, POLL_MS, readInfo, readWindow, removeWindow, root, sleep, startOf, TIMED_OUT } from './machine.mjs'

/** The slots of a run with the lock, in the table `runs`. */
const HEAVY_LOCK = 2
const file = fileURLToPath(import.meta.url)

/** Why the machine isn't quiet. */
function noiseOf(db, window) {
  const { slots } = db.prepare('SELECT COALESCE(SUM(granted), 0) AS slots FROM runs WHERE scope = 0 AND id <> ?').get(window.blocker)
  const info = readInfo()
  return [
    ...(slots > 0 ? [`${String(slots)} test ${slots === 1 ? 'slot is' : 'slots are'} in use`] : []),
    ...(window.has_lock ? [] : [`the lock of the heavy runs isn't free${info ? ` (${info.name}, in ${info.place}, since ${info.since})` : ''}`]),
    ...(currentLoad() > loadLimit() ? [`the load is ${currentLoad().toFixed(1)}, and the limit is ${String(loadLimit())}`] : []),
  ]
}

const quietLine = ({ name, ends }) => `The machine is quiet: no test slot is in use, no other heavy run works, and the load is ${currentLoad().toFixed(1)} (limit ${String(loadLimit())}). The window for ${name} ends at ${clock(ends)}.`

/** Opens a window, and ends when the machine is quiet. */
export async function openWindow(db, { name, length, bound, budget }) {
  clean(db)
  const deadline = currentTime() + bound
  const pid = change(db, () => {
    const window = readWindow(db)
    if (window) {
      console.error(`Only one quiet window at a time: ${describeWindow(window, 'tests')}. Wait for its end, or end it with tools/slots.sh quiet --end.`)
      process.exit(1)
    }
    // A guard that hangs can leave its entries.
    for (const old of db.prepare('SELECT pid FROM quiet_window').all()) removeWindow(db, old.pid)
    const log = openSync(join(directory(), 'quiet-window.log'), 'w')
    const guard = spawn(process.execPath, [file, 'guard', String(budget)], { detached: true, stdio: ['ignore', log, log] })
    closeSync(log)
    guard.unref()
    const started = startOf(guard.pid)
    const { lastInsertRowid } = db.prepare('INSERT INTO runs (scope, name, place, want, least, priority, asked, granted, since, pid, started) VALUES (0, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)')
      .run(`quiet window for ${name}`, place, budget, budget, currentTime(), budget, currentTime(), guard.pid, started)
    db.prepare('INSERT INTO quiet_window (only, name, length, deadline, blocker, pid, started) VALUES (1, ?, ?, ?, ?, ?, ?)').run(name, length, deadline, lastInsertRowid, guard.pid, started)
    return guard.pid
  })
  const end = () => { change(db, () => { removeWindow(db, pid) }) }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      end()
      process.exit(128 + constants.signals[signal])
    })
  }
  console.log(`From now on, no test starts and no other heavy run starts: a quiet window is being prepared for ${name}, until ${clock(deadline)} at the latest.`)
  let noise = []
  let nextLine = currentTime()
  for (;;) {
    clean(db)
    const window = readWindow(db)
    if (window?.pid !== pid) {
      end()
      console.error(`${currentTime() >= deadline ? 'The machine did not get quiet in time' : 'The preparation ended early'}: ${noise.join('; ') || 'no reason is known, see quiet-window.log beside the state'}. The tests and the heavy runs go on.`)
      process.exit(TIMED_OUT)
    }
    if (window.ends) return console.log(quietLine(window))
    noise = noiseOf(db, window)
    if (noise.length > 0 && currentTime() >= nextLine) {
      console.log(`Not quiet yet: ${noise.join('; ')}.`)
      nextLine = currentTime() + LINE_MS
    }
    await sleep(POLL_MS)
  }
}

export async function endWindow() {
  const db = await openState()
  const window = readWindow(db)
  if (!window) return console.log('No quiet window is open.')
  change(db, () => { removeWindow(db, window.pid) })
  console.log(`The quiet window for ${window.name} is over. Tests start again.`)
  const measurement = runningInWindow(db)
  if (measurement) console.log(`${measurement.name} in ${measurement.place} still runs. It keeps the lock of the heavy runs until its end.`)
}

/** For the status. */
export function describeOpenWindow(db) {
  const window = readWindow(db)
  if (!window) return 'No quiet window.'
  if (window.ends) return `Quiet window for ${window.name}: open, ends at ${clock(window.ends)}.`
  return `Quiet window for ${window.name}: in preparation until ${clock(window.deadline)} at the latest, because ${noiseOf(db, window).join('; ') || 'the check comes in a moment'}.`
}

/** Waits for the lock of the heavy runs and holds it. The lock is free again when this process ends, also after a crash. */
function takeLock() {
  const [program, ...rest] = [...lockCommand(), 'sh', '-c', 'echo held; exec cat > /dev/null']
  const child = spawn(program, rest, { stdio: ['pipe', 'pipe', 'inherit'] })
  const lock = {
    isHeld: false,
    release: () => {
      child.stdin.end()
      if (!lock.isHeld) child.kill('SIGTERM')
    },
  }
  child.stdout.once('data', () => { lock.isHeld = true })
  return lock
}

/**
 * Opens the slots only for a run of an older version that has the lock: it started before the window, and the window waits for its end. The scripts
 * of this version decide this in `planOf` of tools/slots.mjs.
 */
function updateBlocker(db, window, budget) {
  const { used } = db.prepare('SELECT COALESCE(SUM(granted), 0) AS used FROM runs WHERE scope = 0 AND id <> ?').get(window.blocker)
  const heavy = db.prepare('SELECT want, least FROM runs WHERE scope = 0 AND granted = 0 AND priority = ? ORDER BY id').get(HEAVY_LOCK)
  const free = Math.max(0, budget - used)
  db.prepare('UPDATE runs SET granted = ? WHERE id = ?').run(heavy && free >= Math.min(heavy.least, budget) ? free - Math.min(heavy.want, free) : budget, window.blocker)
}

async function guard(budget) {
  const db = await openState()
  const lock = takeLock()
  const isOpen = () => change(db, () => {
    const window = readWindow(db)
    if (window?.pid !== process.pid) {
      removeWindow(db, process.pid)
      return false
    }
    updateBlocker(db, window, budget)
    if (lock.isHeld && !runningInWindow(db)) {
      // `start` of tools/heavyQueue.mjs writes this file in a change too, so the entry of a measurement stays.
      const line = `quiet window for ${window.name}, in ${root.replace(/\/$/, '')}, since `
      if (!readFileSync(infoFile(), { encoding: 'utf8', flag: 'a+' }).startsWith(line)) writeFileSync(infoFile(), `${line}${new Date().toTimeString().slice(0, 8)}, process ${String(process.pid)}\n`)
      db.prepare('UPDATE quiet_window SET has_lock = 1').run()
      if (!window.ends && noiseOf(db, { ...window, has_lock: 1 }).length === 0) db.prepare('UPDATE quiet_window SET ends = ?').run(currentTime() + window.length)
    }
    return true
  })
  while (isOpen()) {
    await sleep(POLL_MS)
    clean(db)
  }
  // The measurement has no lock of its own.
  while (runningInWindow(db)) {
    await sleep(POLL_MS)
    clean(db)
  }
  lock.release()
  db.close()
}

if (process.argv[1] && realpathSync(process.argv[1]) === file) {
  await guard(Number(process.argv[3]))
}
