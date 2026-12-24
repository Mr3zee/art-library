import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookView } from 'art-library-client'
import { describeWriting, linesOfCard, linesOfNote } from './writing.ts'

const read = (id: string) => ({ id, date: '2020', rating: null, review: id, isSaving: false })
const crossed = (id: string, kind: string, readsAbove = 0) => ({ id, kind, date: kind === 'READ' ? '2024-05' : null, rating: { text: '9', quarters: 36 }, text: `Text of ${id}`, readsAbove, isSaving: false })
const book = (parts: object) => ({ reads: [], opinion: null, crossedOut: [], ...parts }) as unknown as BookView

const first = <T>(all: readonly T[]): T => {
  const [each] = all
  assert.ok(each)
  return each
}

void test('a crossed-out line stands at its place between the reads, and the line "Not finished" is below them', () => {
  const lines = linesOfCard(
    book({ reads: [read('a'), read('b')], opinion: { rating: null, review: 'Slow' }, crossedOut: [crossed('x', 'READ', 0), crossed('y', 'READ', 1), crossed('z', 'READ', 2), crossed('o', 'OPINION')] }),
    false,
  )
  assert.deepEqual(lines.map(({ id }) => id), ['x', 'a', 'y', 'b', 'z', 'opinion', 'o'])
  assert.deepEqual(lines.filter(({ isCrossed }) => isCrossed).map(({ id }) => id), ['x', 'y', 'z', 'o'])
})

void test('the text tells a screen reader the complete line', () => {
  const lines = linesOfCard(book({ crossedOut: [crossed('x', 'READ')] }), false)
  assert.equal(describeWriting(first(lines)), 'read of May 2024, rating 9. Text of x')
  const notes = linesOfNote('New', book({ crossedOut: [crossed('n', 'NOTES')] }).crossedOut)
  assert.deepEqual(notes.map(({ isCrossed }) => isCrossed), [false, true])
  assert.equal(describeWriting({ ...first(notes.slice(1)), rating: null, text: 'a'.repeat(100) }), `private note. ${'a'.repeat(80)}…`)
})
