// The state that all worktrees on this machine share: the test slots, the queue of the heavy runs, and the quiet window.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { availableParallelism, loadavg } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const place = basename(root)
/** The code of a run that didn't start because it waited too long, or because the machine isn't quiet. */
export const TIMED_OUT = 75
const UNAVAILABLE = 69
export const POLL_MS = Number(process.env.TEST_SLOTS_POLL_MS || 1000)
export const LINE_MS = Number(process.env.TEST_SLOTS_LINE_MS || 30_000)

const user = String(process.getuid?.() ?? 0)
/**
 * The directory of a test of these scripts, or null for the state of the machine. An empty variable counts as a missing one: a Gradle daemon keeps an
 * empty one after a build that had it.
 *
 * A test sets TEST_SLOTS_PRIVATE_ONLY for all its processes. Then a process without a directory fails, and it doesn't touch the state of the machine.
 */
function testDirectory() {
  if (process.env.TEST_SLOTS_DIR) return process.env.TEST_SLOTS_DIR
  if (process.env.TEST_SLOTS_PRIVATE_ONLY) throw new Error('A test of the tools started a process without TEST_SLOTS_DIR, so this process would use the test slots of the machine.')
  return null
}
/** An agent can have another TMPDIR, so the variable doesn't count. */
const temporary = () => testDirectory() ?? (process.platform === 'darwin' ? execFileSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim() : '/tmp')
export const directory = () => testDirectory() ?? join(temporary(), `test-slots-${user}`)
const lockFile = () => join(temporary(), `heavy-run-${user}.lock`)
/** One line about the run that has the lock of the heavy runs: `NAME, in DIRECTORY, since HH:MM:SS, process ID`. */
export const infoFile = () => `${lockFile()}.info`

/** In a worktree of `git worktree add`, `.git` is a file that names the directory of the main checkout. */
export function isMainCheckout(path) {
  return statSync(join(path, '.git'), { throwIfNoEntry: false })?.isDirectory() ?? false
}

/** The start of a command that runs the rest with the lock of the heavy runs. It waits for the lock. */
export function lockCommand() {
  const has = (name) => spawnSync('sh', ['-c', `command -v ${name}`]).status === 0
  if (has('lockf')) return ['lockf', '-k', '-s', lockFile()]
  if (has('flock')) return ['flock', '--close', lockFile()]
  console.error('This machine has neither lockf nor flock, so the command runs without the lock.')
  return []
}

/** The run in the file beside the lock, or null when its process is gone. A script of an older version writes only this file. */
export function readInfo() {
  const file = infoFile()
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  const [, name, path, since, pid] = /^(.*), in (.*), since (\d\d:\d\d):\d\d, process (\d+)\s*$/.exec(text) ?? []
  return pid && exists(Number(pid)) ? { name, place: basename(path), since, pid: Number(pid) } : null
}

/** A number that a test of these scripts sets in its private state. */
function testValue(name) {
  const place = testDirectory()
  const file = place && join(place, name)
  return file && existsSync(file) ? Number(readFileSync(file, 'utf8')) : null
}
/** The load of the last minute. */
export const currentLoad = () => testValue('load') ?? loadavg()[0]
/** A test moves the clock forward, so it never depends on the speed of the machine. */
export const currentTime = () => Date.now() + (testValue('clock') ?? 0)
/** A measurement of times starts only below this load. */
export const loadLimit = () => Number(process.env.HEAVY_RUN_MAX_LOAD || Math.floor(availableParallelism() / 3))

/**
 * The operating system locks the file of SQLite during a change, and it releases the lock when a process crashes. So two runs never
 * change the state at the same time. Scripts of an older version use only the tables `settings` and `runs`.
 */
export async function openState() {
  let sqlite
  try {
    sqlite = await import('node:sqlite')
  } catch {
    throw Object.assign(new Error('The budget of test workers and the queue of the heavy runs need Node.js 26.'), { code: UNAVAILABLE })
  }
  mkdirSync(directory(), { recursive: true })
  const db = new sqlite.DatabaseSync(join(directory(), 'slots.db'), { timeout: 30_000 })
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
    );
    CREATE TABLE IF NOT EXISTS heavy_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      place TEXT NOT NULL,
      measures INTEGER NOT NULL,
      needs_window INTEGER NOT NULL,
      asked INTEGER NOT NULL,
      since INTEGER,
      way TEXT,
      attempt INTEGER NOT NULL DEFAULT 0,
      pid INTEGER NOT NULL,
      started TEXT,
      child INTEGER,
      child_started TEXT
    );
    CREATE TABLE IF NOT EXISTS quiet_window (
      only INTEGER PRIMARY KEY CHECK (only = 1),
      name TEXT NOT NULL,
      length INTEGER NOT NULL,
      deadline INTEGER NOT NULL,
      has_lock INTEGER NOT NULL DEFAULT 0,
      ends INTEGER,
      blocker INTEGER NOT NULL,
      pid INTEGER NOT NULL,
      started TEXT
    )`)
  return db
}

export function change(db, action) {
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
export const startOf = (pid) => startTimes([pid])?.get(pid) ?? null

export function exists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** On Linux, `ps` computes the start from the time since the boot, so it can differ by a second. */
const isSameTime = (one, other) => Math.abs(Date.parse(one) - Date.parse(other)) <= 2000

/** Deletes the entries whose process is gone. The process ID alone isn't enough: another process can have it now. */
export function clean(db) {
  const runs = db.prepare('SELECT * FROM runs').all()
  const heavy = db.prepare('SELECT * FROM heavy_runs').all()
  const windows = db.prepare('SELECT * FROM quiet_window').all()
  const times = startTimes([...new Set([...runs, ...heavy, ...windows].flatMap(({ pid, child }) => (child ? [pid, child] : [pid])))])
  const isAlive = (pid, started) => {
    if (!pid || !exists(pid)) return false
    const now = times?.get(pid)
    // Without a start time, nobody knows whether it is another process. Then the entry stays.
    return !now || !started || isSameTime(now, started)
  }
  // After a kill of the run alone, its command still uses the machine.
  const isDead = (row) => !isAlive(row.pid, row.started) && !isAlive(row.child, row.child_started)
  const [deadRuns, deadHeavy, deadWindows] = [runs, heavy, windows].map((rows) => rows.filter(isDead))
  if (deadRuns.length + deadHeavy.length + deadWindows.length === 0) return
  change(db, () => {
    for (const { id, scope } of deadRuns) removeRun(db, id, scope)
    for (const { id } of deadHeavy) db.prepare('DELETE FROM heavy_runs WHERE id = ?').run(id)
    for (const { pid } of deadWindows) removeWindow(db, pid)
  })
}

export function removeRun(db, id, scope) {
  // The parts of a run can live longer than the run. They count for the machine then.
  db.prepare('UPDATE runs SET scope = ? WHERE scope = ?').run(scope, id)
  db.prepare('DELETE FROM runs WHERE id = ?').run(id)
}

/** Ends the quiet window of the guard `pid`. A newer window stays. */
export function removeWindow(db, pid) {
  db.prepare('DELETE FROM runs WHERE id = (SELECT blocker FROM quiet_window WHERE pid = ?)').run(pid)
  db.prepare('DELETE FROM quiet_window WHERE pid = ?').run(pid)
}

/** The quiet window that is open or in preparation, see tools/quietWindow.mjs. Its time counts, also when its guard hangs. */
export function readWindow(db) {
  const window = db.prepare('SELECT * FROM quiet_window').get()
  return window && currentTime() < (window.ends ?? window.deadline) ? window : null
}

export const clock = (time) => new Date(time).toTimeString().slice(0, 5)
export const minutesSince = (time) => Math.floor((currentTime() - time) / 60_000)

/** For example: "a quiet window is being prepared for X; tests go on at about 14:20". */
export function describeWindow({ name, ends, length }, what) {
  return `${ends ? `a quiet window is open for ${name}` : `a quiet window is being prepared for ${name}`}; ${what} go on at about ${clock(ends ?? currentTime() + length)}`
}

export const sleep = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds) })
