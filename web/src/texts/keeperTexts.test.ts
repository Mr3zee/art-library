import assert from 'node:assert/strict'
import { test } from 'node:test'
import { english } from './english.gen.ts'
import { t } from './keeperTexts.ts'
import { testLanguage } from './testLanguage.gen.ts'
import { addPatterns, setPatterns } from './texts.ts'

void test('the keeper\'s side has its own texts and the ones of all readers', () => {
  assert.deepEqual(Object.keys(english).filter((name) => name.startsWith('keeper.')), [])
  assert.equal(t('keeper.ledger'), 'Readers')
  assert.equal(t('desk.motion.calm'), 'Calm')
})

void test('the test language stays when the texts of a late script come', () => {
  setPatterns(testLanguage)
  addPatterns({ 'keeper.ledger': 'Readers' })
  assert.match(t('keeper.ledger'), /^\[.*~\]$/)
})
