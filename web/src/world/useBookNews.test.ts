import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OpenBookView } from 'art-library-client'
import { newsOf } from './useBookNews.ts'

const read = (id: string, review: string) => ({ id, date: '2020', rating: null, review, isSaving: false })
const line = (id: string, text: string, kind = 'READ') => ({ id, kind, date: kind === 'READ' ? '2020' : null, rating: null, text, readsAbove: 0, isSaving: false })
const view = (reads: object[], crossedOut: object[], more: object = {}) =>
  ({ book: { itemId: 'a', reads, opinion: null, crossedOut, ribbon: null, format: null, isHidden: false }, entry: null, notesDraft: null, privateNotes: null, crossedOutNotes: [], rubbingId: null, problem: null, ...more }) as unknown as OpenBookView

void test('a reader hears what happens to a crossed-out line', () => {
  const written = view([read('1', 'Calm.')], [])
  const crossed = view([], [line('x', 'Calm.')])
  assert.equal(newsOf(written, crossed), 'Crossed out: read of 2020. Calm.')
  // The server gives the line its ID.
  assert.equal(newsOf(crossed, view([], [line('y', 'Calm.')])), null)
  assert.equal(newsOf(crossed, view([], [line('x', 'Calm.')], { rubbingId: 'x' })), 'Press “Rub all of it out” to remove the line for good, or leave it.')
  assert.equal(newsOf(crossed, written), 'It is written again: read of 2020. Calm.')
  assert.equal(newsOf(crossed, view([], [])), 'The line is rubbed out. It is gone for good.')
})

void test('a reader hears that a text of another device stays', () => {
  const mine = view([read('1', 'Mine.')], [])
  assert.equal(newsOf(mine, view([read('1', 'Mine.')], [line('x', 'Theirs.')])), 'A text from another device stays, crossed out: read of 2020. Theirs.')
  assert.equal(newsOf(view([], []), view([], [], { crossedOutNotes: [line('n', 'Theirs.', 'NOTES')] })), 'A text from another device stays, crossed out: private note. Theirs.')
})

void test('a reader hears the side of the bookplate', () => {
  const shown = view([], [])
  const hidden = { ...shown, book: { ...shown.book, isHidden: true } } as OpenBookView
  assert.equal(newsOf(shown, hidden), 'The bookplate says “Only for me” now.')
  assert.equal(newsOf(hidden, shown), 'The bookplate says “Friends see this book” now.')
  assert.equal(newsOf(hidden, { ...shown, problem: { text: 'No.' } } as OpenBookView), null)
})
