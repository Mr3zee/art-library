import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CHECKS, checkName, flapOf, lookOfLamp, reasonText, stripEntries, stripHead, testStatus } from './boxWords.ts'

const FEDERATION = new URL('../../../../../shared/api/src/commonMain/kotlin/io/github/mr3zee/artlibrary/api/federation/Federation.kt', import.meta.url)
const source = readFileSync(FEDERATION, 'utf8')
/** The values of an enum of the API, without `UNKNOWN`. */
function valuesOf(name: string): string[] {
  const body = new RegExp(`enum class ${name} \\{([^}]*)\\}`).exec(source)?.[1] ?? ''
  const values = body.replace(/\/\*\*[\s\S]*?\*\//g, '').split(/[,;\s]+/).filter((word) => /^[A-Z][A-Z0-9_]*$/.test(word))
  assert.ok(values.length > 3, `${name} has the values ${values.join(', ')}.`)
  return values.filter((value) => value !== 'UNKNOWN')
}

void test('each reason of the self-test has its own sentences, and a reason of a newer server has none', () => {
  const texts = valuesOf('SelfTestReason').map((reason) => {
    const text = reasonText(reason)
    assert.match(text ?? '', /^[A-Z].+\.$/, reason)
    return text
  })
  assert.equal(new Set(texts).size, texts.length)
  assert.equal(reasonText('A_NEW_REASON'), null)
})

void test('each check of the self-test has a lamp with its own word', () => {
  assert.deepEqual([...CHECKS].sort(), valuesOf('SelfTestCheck').sort())
  assert.equal(new Set(CHECKS.map(checkName)).size, CHECKS.length)
})

void test('only the outcome OK is good: a check that didn\'t run, and each value of a newer server, look different', () => {
  const good = flapOf('OK')
  for (const outcome of [...valuesOf('SelfTestOutcome').filter((value) => value !== 'OK'), 'UNKNOWN', 'A_NEW_OUTCOME']) {
    assert.notEqual(flapOf(outcome).word, good.word, outcome)
    assert.notEqual(flapOf(outcome).form, good.form, outcome)
  }
  assert.deepEqual(lookOfLamp({ light: 'DARK', outcome: null }), { light: 'DARK', flap: null })
})

const lamp = (check: string, outcome: string | null, reason: string | null = null) => ({ check, outcome, reason })

void test('the strip has an entry for each lamp that isn\'t green, and for each unknown check, also a good one', () => {
  const lamps = [lamp('DNS', 'OK'), lamp('CLOCK', 'FAILED', 'CLOCK_SKEW'), lamp('HTTP2', 'NOT_CHECKED', 'A_NEW_REASON'), lamp('DOCUMENT', null)]
  const entries = stripEntries(lamps, [{ outcome: 'OK' }])
  assert.deepEqual(entries.map(({ flap }) => flap), ['Fault', 'Not seen', 'Update'])
  assert.equal(entries[0]?.text, reasonText('CLOCK_SKEW'))
  for (const { name, text } of entries) assert.ok(name !== '' && text.endsWith('.'))
})

void test('in the mode "None", the strip says that no library reaches this one, also with green lamps', () => {
  assert.match(stripHead('OFF'), /None/)
  assert.match(stripHead('OFF'), /No library reaches this one/)
  assert.doesNotMatch(stripHead('OPEN'), /No library/)
})

void test('the sum of the strip counts a lamp without a result as one to look at', () => {
  assert.equal(testStatus([lamp('DNS', 'OK'), lamp('CLOCK', 'NOT_CHECKED')]), '1 good, 1 to look at')
  assert.doesNotMatch(testStatus([lamp('DNS', 'OK'), lamp('CLOCK', 'OK')]), /look/)
})
