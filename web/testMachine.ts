// Private copies of the state of tools/machine.mjs, for the tests of the test slots and of the heavy runs.
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'

// Each process that a test starts inherits it, and `budget` keeps it. Without a directory of its own, a tool then fails.
process.env['TEST_SLOTS_PRIVATE_ONLY'] = '1'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const tool = join(root, 'tools/slots.mjs')
export const MINUTE = 60_000
/** Only a run that never ends reaches it, also on a busy machine. */
export const LIMIT_MS = 120_000
const sleep = (milliseconds: number) => new Promise((resolve) => { setTimeout(resolve, milliseconds) })

/** The variables without the slots of the run in which these tests work. */
export const outside = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => name === 'TEST_SLOTS_PRIVATE_ONLY' || (!name.startsWith('TEST_SLOTS') && name !== 'HEAVY_RUN')))

/** A budget of its own for one test, with the runs as real processes. */
export function budget(count: number) {
  const directory = mkdtempSync(join(tmpdir(), 'slots-test-'))
  const env = { ...outside(), TEST_SLOTS_DIR: directory, TEST_SLOTS_POLL_MS: '50', TEST_SLOTS_LINE_MS: '200' }
  const call = (...args: string[]) => spawnSync(process.execPath, [tool, ...args], { env, encoding: 'utf8', timeout: LIMIT_MS })
  assert.equal(call('set', String(count)).status, 0)
  const file = join(directory, 'slots.db')
  const children: ChildProcess[] = []
  after(async () => {
    // After a failed test, its runs still live, and the process of the tests would wait for them.
    await Promise.all(children.filter(({ exitCode, signalCode }) => exitCode === null && signalCode === null).map((child) => new Promise((resolve) => {
      child.once('close', resolve)
      child.kill('SIGKILL')
    })))
    // The guard of a quiet window is no child of a test.
    for (const { pid } of query<{ pid: number }>('SELECT pid FROM quiet_window')) {
      const send = (signal: NodeJS.Signals | 0) => {
        try { return process.kill(pid, signal) } catch { return false }
      }
      send('SIGTERM')
      await until('the guard is gone', () => !send(0))
    }
    for (const name of readdirSync(directory)) unlinkSync(join(directory, name))
    rmdirSync(directory)
  })

  /** A run that holds its slots until `end`. */
  function start(name: string, options: string[], extra: NodeJS.ProcessEnv = {}, command = [process.execPath, tool]) {
    const [program = '', ...before] = command
    const child = spawn(program, [...before, 'hold', '--name', name, ...options], { env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'pipe'] })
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
    const db = new DatabaseSync(file, { timeout: LIMIT_MS })
    const rows = db.prepare(sql).all() as T[]
    db.close()
    return rows
  }
  const names = () => query<{ name: string }>('SELECT name FROM runs ORDER BY id').map(({ name }) => name)
  /** Writes the row of a run that a crashed process left. */
  function leave(name: string, pid: number, started: string) {
    query(`INSERT INTO runs (scope, name, place, want, least, priority, asked, granted, since, pid, started) VALUES (0, '${name}', 'elsewhere', 2, 1, 0, 0, 2, ${String(Date.now())}, ${String(pid)}, '${started}')`)
  }
  /** Lets a run that waits look as if it asked earlier. */
  function age(name: string, minutes: number) {
    query(`UPDATE runs SET asked = asked - ${String(minutes * MINUTE)} WHERE name = '${name}'`)
  }
  /** Sets a number that the scripts read. A script never sees a half-written file. */
  function setValue(name: 'clock' | 'load', value: number) {
    writeFileSync(join(directory, `${name}.new`), String(value))
    renameSync(join(directory, `${name}.new`), join(directory, name))
  }
  return { directory, setValue, env, call, start, names, query, leave, age }
}

export async function until(what: string, isTrue: () => boolean) {
  const start = Date.now()
  while (!isTrue()) {
    assert.ok(Date.now() - start < LIMIT_MS, `never: ${what}`)
    await sleep(20)
  }
}

const TOOLS = ['slots.mjs', 'machine.mjs', 'heavyQueue.mjs', 'quietWindow.mjs', 'heavy-run.sh']
/** A directory with the tools, as the main checkout or as a worktree of it. */
export function checkout(isMain: boolean) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'slots-checkout-')))
  const git = join(directory, '.git')
  const files = TOOLS.map((name) => join(directory, 'tools', name))
  mkdirSync(join(directory, 'tools'))
  for (const name of TOOLS) copyFileSync(join(root, 'tools', name), join(directory, 'tools', name))
  if (isMain) mkdirSync(git)
  else writeFileSync(git, 'gitdir: /elsewhere/.git/worktrees/tree\n')
  after(() => {
    for (const file of files) unlinkSync(file)
    rmdirSync(join(directory, 'tools'))
    if (isMain) rmdirSync(git)
    else unlinkSync(git)
    rmdirSync(directory)
  })
  return [process.execPath, join(directory, 'tools/slots.mjs')]
}
