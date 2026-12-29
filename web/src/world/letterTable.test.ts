import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { makeTables, sourcesOf } from '../design/companions/make/letterTables.mjs'
import table from './films/bandLetters.json' with { type: 'json' }
import { setBandLetters, sizeFromFont } from './films/bandLetters.ts'

const textOf = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const AGAIN = 'A font file changed: run `node src/design/companions/make/letterTables.mjs` in web/. It needs HarfBuzz.'

void test('the tables of the letters come from the font files that the app loads', () => {
  assert.deepEqual(sourcesOf(), JSON.parse(textOf('src/design/companions/make/letterTables.sources.json')), AGAIN)
})

const hasHarfBuzz = ['hb-shape', 'hb-subset'].every((tool) => spawnSync(tool, ['--version']).status === 0)
void test('the tool makes the same tables again', { skip: hasHarfBuzz ? false : 'HarfBuzz is not installed.' }, () => {
  for (const [path, table] of Object.entries(makeTables())) assert.ok(table === textOf(path), `${path}: ${AGAIN}`)
})

void test('a letter that the fonts of the app do not have has no size in the table', () => {
  assert.throws(() => sizeFromFont('Oswald Variable', 'MARS'), /are not there/)
  setBandLetters(table)
  assert.equal(sizeFromFont('Oswald Variable', '三体'), null)
  assert.equal(sizeFromFont('Oswald Variable', 'MARS 🚀'), null)
  assert.ok(sizeFromFont('Oswald Variable', 'ÅNGSTRÖM Їжак Ωδή'))
})
