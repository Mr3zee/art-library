import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const cwd = fileURLToPath(new URL('..', import.meta.url))
const eslint = new ESLint({ cwd })

/** The problems of a code that stands in place of a real file, because the rules need the types of the project. */
async function check(rule, code, file = 'src/world/papers/DeskPaper.tsx') {
  const [{ messages }] = await eslint.lintText(code, { filePath: `${cwd}${file}` })
  assert.ok(!messages.some(({ fatal }) => fatal), messages[0]?.message)
  return messages.filter(({ ruleId }) => ruleId === `texts/${rule}`).length
}

void test('a text for the user in the code is a problem', async () => {
  for (const code of [
    'const a = <p>Leave it</p>',
    'const a = <p>{x ? \'on\' : \'on\'}</p>',
    'const a = <p>{x && `${x} books`}</p>',
    'const a = <button aria-label="close" />',
    'const a = <input placeholder={x ?? \'title\'} />',
    'const a = <img alt="cover" title={t(\'x\')} />',
    'const a = <Paper label="word" />',
    'const a = { label: \'bell\', valueText: x }',
    'const a = new TextSheet([{ width: 1, text: \'tag\' }], 1)',
    'announce(\'moved\')',
    'props.announce(`${x} moved`)',
    'const a = \'Write the review here.\'',
    'const a = `${x} is on ${y}.`',
    'const a = x === 1 ? \'1 book has\' : null',
  ]) {
    const expected = code.includes('\'on\' : \'on\'') ? 2 : 1
    assert.equal(await check('catalog-only', `declare const x: number | null; declare const y: string\n${code}`), expected, code)
  }
})

void test('code, styles, and texts for developers aren\'t a problem', async () => {
  for (const code of [
    'const a = <p className="Two words here">{t(\'desk.news\')} · {x === \'one two\'}</p>',
    'throw new Error(\'The page has no root element.\')',
    'console.error(\'The room is broken.\')',
    'const a = `translate(${x}px, ${x}px) scale(${x})`',
    'const a = `600 ${x}px "EB Garamond", serif`',
    'const a = `${x} ${x}px ${x}`',
    'const a = `M 0 ${x} A ${x} ${x} 0 1 1`',
    'const a = `Vec x = 1;\nfloat shade = 2.0;\n`',
    'const a = event.key === \'Escape\'',
    'const a = <p>•••• 12 / {x}</p>',
  ]) assert.equal(await check('catalog-only', `declare const x: number\n${code}`), 0, code)
})

void test('only Formats asks the browser for the form of a date, a number, or an alphabet', async () => {
  const start = 'const day = new Date(0); const n = 1\n'
  for (const code of [
    'day.toLocaleDateString()', 'n.toLocaleString(\'de\')', '\'a\'.localeCompare(\'b\')', 'new Intl.NumberFormat()', 'new globalThis.Intl.Collator()', 'day.toDateString()', 'day.toString()', 'String(day)', '`${day}`',
  ]) assert.equal(await check('formats-only', `${start}export const a = ${code}`), 1, code)
  for (const code of ['day.toISOString()', 'n.toString()', 'String(n)', '`${n}`']) assert.equal(await check('formats-only', `${start}export const a = ${code}`), 0, code)
  assert.equal(await check('formats-only', 'export const a = new Intl.NumberFormat()', 'src/texts/Formats.ts'), 0)
})
