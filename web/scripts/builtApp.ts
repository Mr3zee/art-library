import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir, userInfo } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findPackageProblem } from './kotlinPackage.ts'
import { writeMessages } from './messages.ts'

/**
 * The app with demo data, for the browser tests. All worktrees of this machine share the built apps: the name of a directory is the hash of
 * everything that goes into the build, so the same code is built one time. The system removes old files of the temporary directory.
 *
 * On the command line: `node scripts/builtApp.ts <port>` builds the app when it is necessary, and serves it.
 */
const web = fileURLToPath(new URL('..', import.meta.url))
const INPUTS = ['src', 'scale/cans', 'scale/cabinet', 'catalog/stand.ts', 'catalog/words.ts', 'catalog/mask.ts', 'public', 'index.html', 'firstPicture.ts', 'vite.config.ts', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'tsconfig.app.json', 'node_modules/art-library-client']

function filesOf(path: string): string[] {
  if (!existsSync(path)) return []
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort()
}

function hashOfInputs() {
  const hash = createHash('sha256').update(process.version)
  for (const file of INPUTS.flatMap((path) => filesOf(join(web, path)))) hash.update(relative(web, file)).update('\0').update(readFileSync(file)).update('\0')
  for (const [name, value] of Object.entries(process.env).filter(([name]) => name.startsWith('VITE_')).sort()) hash.update(`${name}=${value ?? ''}\0`)
  return hash.digest('hex').slice(0, 24)
}

/** @returns the directory of the built app */
export function builtApp(): string {
  const problem = findPackageProblem()
  if (problem) throw new Error(problem)
  // The files of the catalog are in `src`, so a new text makes a new build.
  writeMessages()
  const all = join(tmpdir(), `art-library-room-${String(userInfo().uid)}`)
  const app = join(all, hashOfInputs())
  if (existsSync(join(app, 'index.html'))) return app
  mkdirSync(all, { recursive: true })
  const draft = mkdtempSync(join(all, 'build-'))
  const build = spawnSync(join(web, 'node_modules/.bin/vite'), ['build', '--outDir', draft, '--emptyOutDir', '--logLevel', 'error'], { cwd: web, env: { ...process.env, VITE_GATEWAY: 'demo' }, stdio: 'inherit' })
  if (build.status !== 0) throw new Error('The build of the app failed.')
  try {
    renameSync(draft, app)
  } catch (error) {
    // Another run built the same app at the same time.
    if (!existsSync(join(app, 'index.html'))) throw error
  }
  return app
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = builtApp()
  // The files never change, so more than one server can use them.
  process.argv = [process.argv[0] ?? 'node', 'vite', 'preview', '--outDir', app, '--host', '127.0.0.1', '--port', process.argv[2] ?? '5414', '--strictPort', '--bypass-lock', '--logLevel', 'error']
  await import(join(web, 'node_modules/vite/bin/vite.js'))
}
