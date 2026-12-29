import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { makeTable, sourcesOf } from '../../design/companions/make/bandLetters.mjs'
import table from './bandLetters.json' with { type: 'json' }
import { setBandLetters, sizeFromFont } from './bandLetters.ts'

const textOf = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const AGAIN = 'A font file changed: run `node src/design/companions/make/bandLetters.mjs` in web/. It needs HarfBuzz.'

void test('the table of the letters comes from the font files that the app loads', () => {
  assert.deepEqual(sourcesOf(), JSON.parse(textOf('bandLetters.sources.json')), AGAIN)
})

const hasHarfBuzz = ['hb-shape', 'hb-subset'].every((tool) => spawnSync(tool, ['--version']).status === 0)
void test('the tool makes the same table again', { skip: hasHarfBuzz ? false : 'HarfBuzz is not installed.' }, () => {
  assert.equal(makeTable(), textOf('bandLetters.json'), AGAIN)
})

void test('a letter that the fonts of the app do not have has no size in the table', () => {
  assert.throws(() => sizeFromFont('Oswald Variable', 'MARS'), /are not there/)
  setBandLetters(table)
  assert.equal(sizeFromFont('Oswald Variable', '三体'), null)
  assert.equal(sizeFromFont('Oswald Variable', 'MARS 🚀'), null)
  assert.ok(sizeFromFont('Oswald Variable', 'ÅNGSTRÖM Їжак Ωδή'))
})
