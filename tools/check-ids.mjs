#!/usr/bin/env node
// Checks the IDs of the tables in docs/. See --help.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const HELP = `Usage: node tools/check-ids.mjs [DIRECTORY OF THE REPOSITORY]

Checks the IDs of docs/tech-debt.md (D-), docs/DECISIONS.md (P- and T-), and docs/questions.md (Q-):
  - No ID has two rows.
  - Each D-, P-, or T- ID in the code and in the docs has a row. The questions leave their list, so Q- isn't checked.
  - A new debt row has the ID D-<package>-<n>, for example with the package F11. The numbers up to D-091 are the old form.`

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(HELP)
  process.exit(0)
}

const root = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url))
const LAST_OLD_DEBT = 91
const TABLES = [
  { file: 'docs/tech-debt.md', kinds: 'D', form: /^D-(\d{3}|[A-Z][A-Z0-9]*-[1-9]\d*)$/ },
  { file: 'docs/DECISIONS.md', kinds: 'PT', form: /^[PT]-\d{3}$/ },
  { file: 'docs/questions.md', kinds: 'Q', form: /^Q-\d{3}$/ },
]
const REFERENCE = /(?<![\w-])(?:[DPT]-\d{3}|D-[A-Z][A-Z0-9]*-\d+)(?![\w-])/g
const BINARY = /\.(png|jpe?g|webp|gif|ico|jar|woff2?|ttf|otf|mp3|ogg|wav|glb|ktx2|binpb|pdf)$/i

const problems = []
const rows = new Map()

for (const { file, kinds, form } of TABLES) {
  const lines = readFileSync(`${root}/${file}`, 'utf8').split('\n')
  lines.forEach((line, index) => {
    const id = /^\|\s*([A-Za-z]-[^\s|]*)\s*\|/.exec(line)?.[1]
    if (!id) return
    const place = `${file}:${index + 1}`
    if (!kinds.includes(id[0]) || !form.test(id)) problems.push(`${place}: ${id} isn't a correct ID for this table.`)
    else if (rows.has(id)) problems.push(`${place}: ${id} has a row already in ${rows.get(id)}.`)
    else if (/^D-\d+$/.test(id) && Number(id.slice(2)) > LAST_OLD_DEBT) problems.push(`${place}: use D-<package>-<n> for the new row ${id}.`)
    if (!rows.has(id)) rows.set(id, place)
  })
}

const files = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 })
for (const file of new Set(files.split('\0').filter((each) => each && !BINARY.test(each)))) {
  let text
  try {
    text = readFileSync(`${root}/${file}`, 'utf8')
  } catch {
    continue // A deleted file or a link to a directory.
  }
  text.split('\n').forEach((line, index) => {
    for (const [id] of line.matchAll(REFERENCE)) {
      if (!rows.has(id)) problems.push(`${file}:${index + 1}: ${id} has no row in docs/.`)
    }
  })
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`${rows.size} IDs are correct.`)
