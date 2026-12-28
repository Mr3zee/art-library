import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sheetWordsOf } from './sheetWords.ts'

const SECRET = 'k3JxQz81vTnB7wLrPq5sYd2mAcEhGf9u'
const sheet = (change: Partial<Parameters<typeof sheetWordsOf>[0]> = {}) => ({ link: `https://books.example/password#code=${SECRET}`, expiresAtMillis: 1, isCopied: false, isCloseRefused: false, ...change })

void test('the words that stay on the sheet have only the last four letters of the secret', () => {
  const words = sheetWordsOf(sheet(), null)
  assert.equal(words.short, 'books.example/\u2026Gf9u')
  assert.ok(!JSON.stringify(words).includes(SECRET.slice(0, -4)) && !JSON.stringify(words).includes(SECRET.slice(-5)))
})

void test('equal words stay the same object, so the sheet renders only after a change', () => {
  const words = sheetWordsOf(sheet(), null)
  assert.equal(sheetWordsOf(sheet(), words), words)
  assert.notEqual(sheetWordsOf(sheet({ isCopied: true }), words), words)
})
