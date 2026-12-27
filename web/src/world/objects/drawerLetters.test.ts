import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lettersOf } from './drawerLetters.ts'

void test('the six drawers of the book room have these letters', () => {
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => lettersOf(index, 6)), ['A – D', 'E – H', 'I – M', 'N – Q', 'R – U', 'V – Z'])
})

void test('the drawers share the alphabet without a gap', () => {
  for (const count of [1, 4, 6, 8, 12]) {
    const labels = Array.from({ length: count }, (_, index) => lettersOf(index, count).split(' – '))
    assert.equal(labels[0]?.[0], 'A')
    assert.equal(labels.at(-1)?.at(-1), 'Z')
    labels.slice(1).forEach(([first = ''], index) => {
      assert.equal(first.charCodeAt(0), (labels[index]?.at(-1) ?? '').charCodeAt(0) + 1)
    })
  }
})
