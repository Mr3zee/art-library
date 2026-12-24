import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/**
 * The web app uses the Kotlin code of `shared/*` as an npm package that Gradle builds. These functions find out if the
 * package is missing or old.
 *
 * On the command line: `node scripts/kotlinPackage.ts check` ends with code 1 and one sentence when the package isn't
 * usable. `node scripts/kotlinPackage.ts record` notes the sources of a new build. `pnpm kotlin` does it.
 */
const root = fileURLToPath(new URL('../..', import.meta.url))
const built = join(root, 'shared/client/build/dist/js/productionLibrary')
const installed = join(root, 'web/node_modules/art-library-client')
const record = join(root, 'web/node_modules/.kotlin-package/sources')
const optimized = join(root, 'web/node_modules/.kotlin-package/optimized')

const SOURCES = [
  'gradle/libs.versions.toml',
  ...['domain', 'api', 'client'].flatMap((module) => ['build.gradle.kts', 'src/commonMain', 'src/jsMain'].map((path) => `shared/${module}/${path}`)),
]

function filesOf(path: string): string[] {
  if (!existsSync(path)) return []
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
}

function hashOf(files: string[], base: string, start = '') {
  const hash = createHash('sha256').update(start)
  for (const file of files) hash.update(relative(base, file)).update('\0').update(readFileSync(file)).update('\0')
  return hash.digest('hex')
}

/** Gradle makes Kotlin functions from the names and the parameters of these messages. */
const CATALOG = join(root, 'shared/messages/en-US.json')
const clientMessages = () => (read(CATALOG) ?? '').split('\n').filter((line) => line.trimStart().startsWith('"client.')).join('\n')

const sources = () => SOURCES.flatMap((path) => filesOf(join(root, path)))
const codeOf = (directory: string) => filesOf(directory).filter((file) => file.endsWith('.mjs') || file.endsWith('.mts'))
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null)
const lastChange = (files: string[]) => Math.max(...files.map((file) => statSync(file).mtimeMs))

function write(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/** One sentence that says what is wrong with the package and what to do, or `null`. */
export function findPackageProblem(): string | null {
  const code = codeOf(built)
  if (code.length === 0) return 'The Kotlin package for the web app is missing: run tools/setup-worktree.sh.'
  const files = sources()
  // Gradle doesn't write the package again when a change of the sources gives the same code, so the hash comes first.
  // The times help when somebody ran only the Gradle task.
  if (read(record) !== hashOf(files, root, clientMessages()) && lastChange([...files, CATALOG]) > lastChange(code)) {
    return 'The Kotlin package for the web app is older than its sources in shared/: run `pnpm kotlin` in web/.'
  }
  if (!existsSync(installed)) return 'The npm packages of the web app are missing: run tools/setup-worktree.sh.'
  if (hashOf(code, built) !== hashOf(codeOf(installed), installed)) {
    return 'web/node_modules has an old copy of the Kotlin package: run `pnpm kotlin` in web/.'
  }
  return null
}

/**
 * The dev server stops when the package isn't usable. Vite keeps an optimized copy of the package and doesn't see a new
 * build, so this plugin makes Vite forget the copy. The option `--force` isn't necessary.
 */
export function kotlinPackage(): Plugin {
  let current: string | null = null
  return {
    name: 'kotlin-package',
    apply: (_, { command, isPreview }) => command === 'serve' && !isPreview,
    config() {
      const problem = findPackageProblem()
      if (problem) throw new Error(problem)
      current = hashOf(codeOf(installed), installed)
      return read(optimized) === current ? {} : { optimizeDeps: { force: true } }
    },
    configureServer() {
      if (current) write(optimized, current)
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'record') {
    write(record, hashOf(sources(), root, clientMessages()))
  } else if (process.argv[2] === 'check') {
    const problem = findPackageProblem()
    if (problem) {
      console.error(problem)
      process.exit(1)
    }
  } else {
    console.error('Usage: node scripts/kotlinPackage.ts check|record')
    process.exit(2)
  }
}
