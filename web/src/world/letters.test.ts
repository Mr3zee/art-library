import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = new URL('../', import.meta.url)
/** `letters.ts` measures all painted texts. The other two files count as the page does, because the browser sets their words there. */
const MEASURING = ['world/books/inkPainter.ts', 'world/letters.ts', 'world/pageLetters.ts']

void test('only `letters.ts` asks the browser for the size of a painted text', () => {
  const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) => /^(world|design)\/.*\.tsx?$/.test(file) && !file.endsWith('.test.ts'))
  const asking = files.filter((file) => readFileSync(new URL(file, source), 'utf8').includes('.measureText('))
  assert.deepEqual(asking.sort(), MEASURING, 'A browser can round small letters, so the same text has other lines on another system. Use `widthOfText` and `inkOfText` of `src/world/letters.ts`, and draw the text with `writeText`.')
})
