import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookView } from 'art-library-client'
import { describeWriting, linesOfCard, linesOfNote } from './writing.ts'
import { BOOK_WORDS, FILM_WORDS } from './cardKind.ts'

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
  assert.equal(describeWriting(first(lines), BOOK_WORDS), 'read of May 2024, rating 9. Text of x')
  const notes = linesOfNote('New', book({ crossedOut: [crossed('n', 'NOTES')] }).crossedOut)
  assert.deepEqual(notes.map(({ isCrossed }) => isCrossed), [false, true])
  assert.equal(describeWriting({ ...first(notes.slice(1)), rating: null, text: 'a'.repeat(100) }, BOOK_WORDS), `private note. ${'a'.repeat(80)}…`)
})

/** Each kind has its own words (P-178): a film has showings, and nobody reads it. */
void test('no text on the card of a film has a word of the books', () => {
  const messages = JSON.parse(readFileSync(new URL('../../../../shared/messages/en-US.json', import.meta.url), 'utf8')) as Record<string, string>
  const own = Object.entries(messages).filter(([name]) => name.startsWith('film.') || name.startsWith('client.film.')).map(([, text]) => text)
  const words = [FILM_WORDS.lines(), FILM_WORDS.noLines(), FILM_WORDS.date(), FILM_WORDS.line('2024'), FILM_WORDS.undatedLine()]
  assert.ok(own.length > 20)
  assert.deepEqual([...own, ...words].filter((text) => /\b(books?|reads?|reading|library card|pages?|ribbons?)\b/i.test(text)), [])
})
