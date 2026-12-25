// Checks that `package.json` in the root still stops pnpm and npm there. `--help` describes it.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HELP = `Usage: node tools/check-root-guard.mjs [--help]

The root of the repository has no package. Without a \`package.json\` there, pnpm and npm go up the folders and install in the first
package they find, for example in the home folder. This check fails when the \`package.json\` in the root no longer stops them.

It never runs pnpm or npm in the repository. It copies the file into a temporary folder, below a package and a home folder that
belong to the check.
`

const args = process.argv.slice(2)
if (args.length > 0) {
  const isHelp = args[0] === '--help' || args[0] === '-h'
  ;(isHelp ? process.stdout : process.stderr).write(HELP)
  process.exit(isHelp ? 0 : 2)
}

const guard = new URL('../package.json', import.meta.url)
if (!existsSync(guard)) {
  console.error('package.json is missing in the root of the repository. It stops pnpm and npm from installing in a folder above.')
  process.exit(1)
}

const temporary = mkdtempSync(join(tmpdir(), 'al-root-guard-'))
const outer = join(temporary, 'outer')
const repository = join(outer, 'repository')
const home = join(temporary, 'home')
const problems = []
try {
  mkdirSync(join(outer, 'dependency'), { recursive: true })
  mkdirSync(repository)
  mkdirSync(home)
  writeFileSync(join(outer, 'dependency/package.json'), '{ "name": "dependency", "version": "1.0.0" }')
  // The package above the repository. A guard that doesn't work installs here.
  writeFileSync(join(outer, 'package.json'), '{ "name": "outer", "dependencies": { "dependency": "file:./dependency" }, "scripts": { "lint": "exit 0" } }')
  writeFileSync(join(repository, 'package.json'), readFileSync(guard))

  const list = () => readdirSync(outer, { recursive: true }).sort()
  const before = list()
  // Nothing of the environment of the caller, so that no setting points to the real home folder or to a registry.
  const env = {
    PATH: process.env['PATH'],
    HOME: home,
    COREPACK_ENABLE_AUTO_PIN: '0',
    pnpm_config_registry: 'http://127.0.0.1:9/',
    npm_config_registry: 'http://127.0.0.1:9/',
    npm_config_update_notifier: 'false',
  }
  const run = (command, say) => {
    const [program, ...rest] = command.split(' ')
    const { status, stdout, stderr, error } = spawnSync(program, rest, { cwd: repository, env, encoding: 'utf8', timeout: 60_000 })
    if (error) problems.push(`\`${command}\` didn't run: ${error.message}`)
    else if (status === 0) problems.push(`\`${command}\` passes in the root. It must fail.`)
    else if (say && !`${stdout}${stderr}`.includes(`\nRun pnpm in web/ (or site/): cd web && pnpm ${say}\n`)) {
      problems.push(`\`${command}\` doesn't say where to run it. Its output:\n${stdout}${stderr}`)
    }
  }

  run('pnpm lint', 'lint')
  // `preinstall` stops `npm install`, and `engines` stops `pnpm add`, which runs no script.
  run('npm install', 'install')
  const manifest = readFileSync(join(repository, 'package.json'), 'utf8')
  run('pnpm add file:../dependency')
  if (readFileSync(join(repository, 'package.json'), 'utf8') !== manifest) problems.push('`pnpm add` changes package.json in the root.')

  const inRepository = (path) => path === 'repository' || path.startsWith('repository/')
  const after = list()
  const changed = [...after.filter((path) => !before.includes(path)), ...before.filter((path) => !after.includes(path))].filter((path) => !inRepository(path))
  if (changed.length > 0) problems.push(`pnpm or npm changed files above the repository: ${changed.join(', ')}`)
} finally {
  // Only the folder that this run made.
  rmSync(temporary, { recursive: true, force: true })
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('package.json in the root stops pnpm and npm.')
