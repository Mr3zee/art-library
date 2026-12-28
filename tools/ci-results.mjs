#!/usr/bin/env node
// Names what failed in a run of .github/workflows/branch.yml. See --help.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = `Usage: node tools/ci-results.mjs failed [LOG...]
       node tools/ci-results.mjs summary

Only .github/workflows/branch.yml uses it.

  failed   Prints the failed steps of a job, the failed tests in its logs, and the failed Kotlin tests, one in each line. It ignores
           a log that doesn't exist. The variable STEPS has the steps of the job as JSON.
  summary  Prints the result of each job with the names from \`failed\`, and adds it to the summary of the run. The variable NEEDS has
           the jobs as JSON.`

const root = fileURLToPath(new URL('..', import.meta.url))
const MOST_NAMES = 60
/** tools/ci-branch.sh prints the lines between these two. */
const START = '=== The result of each part'
const END = '=== The end of the result'

const failedSteps = () => Object.entries(JSON.parse(process.env.STEPS || '{}')).filter(([, { outcome }]) => outcome === 'failure').map(([id]) => `step "${id}"`)

/** The formats of Playwright, of Node, and of Gradle, as in tools/verify.mjs. */
function failedInLog(file) {
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').replace(/\u001b\[[0-9;]*m/g, '').split('\n').flatMap((line) => {
    const name = /^\s+✘\s+\d+ (\[.*)$/.exec(line)?.[1] ?? /^✖ (?!failing tests)(.*)$/.exec(line)?.[1] ?? /^> Task (\S+) FAILED$/.exec(line)?.[1]
    // The time differs when a log names a test two times.
    return name ? [name.replace(/ \([\d.]+m?s?\)$/, '')] : []
  })
}

const listOf = (directory) => (existsSync(directory) ? readdirSync(directory, { withFileTypes: true }) : [])

/** The runner is new, so each report of a failure belongs to this run. */
function failedInGradle() {
  const modules = [...['services', 'shared'].flatMap((group) => listOf(join(root, group)).map(({ name }) => join(root, group, name))), join(root, 'proto')]
  return modules.flatMap((module) => {
    const results = join(module, 'build/test-results')
    return listOf(results).filter((task) => task.isDirectory()).flatMap((task) =>
      listOf(join(results, task.name)).filter(({ name }) => name.endsWith('.xml')).flatMap(({ name }) =>
        [...readFileSync(join(results, task.name, name), 'utf8').matchAll(/<testcase name="([^"]*)" classname="([^"]*)"[^>]*[^/]>\s*<(?:failure|error)/g)].map(([, test, type]) => `${type.split('.').at(-1)}.${test} (${task.name})`)))
  })
}

function printFailed(logs) {
  const names = [...new Set([...failedSteps(), ...logs.flatMap(failedInLog), ...failedInGradle()])]
  for (const name of names.slice(0, MOST_NAMES)) console.log(name)
  if (names.length > MOST_NAMES) console.log(`and ${String(names.length - MOST_NAMES)} more`)
}

const RESULTS = { success: 'passed', failure: 'FAILED', cancelled: 'stopped', skipped: 'not run' }

function printSummary() {
  const lines = Object.entries(JSON.parse(process.env.NEEDS || '{}')).flatMap(([job, { result, outputs }]) => {
    const names = (outputs?.failed ?? '').split('\n').filter(Boolean)
    const hint = result === 'failure' && names.length === 0 ? ['read the log of the job'] : names
    return [`${(RESULTS[result] ?? result).padEnd(8)} ${job}`, ...hint.map((name) => `           ${name}`)]
  })
  console.log([START, ...lines, END].join('\n'))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Results\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`)
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'failed') printFailed(rest)
else if (command === 'summary') printSummary()
else {
  console.log(HELP)
  process.exit(command === '--help' || command === '-h' ? 0 : 2)
}
