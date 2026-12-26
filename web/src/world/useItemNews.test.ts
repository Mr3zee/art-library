import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BOOK_WORDS, FILM_WORDS, SERIES_WORDS, type CardState } from './papers/cardKind.ts'
import { newsOf } from './useItemNews.ts'

const read = (id: string, review: string) => ({ id, date: '2020', rating: null, review, isSaving: false })
const line = (id: string, text: string, kind = 'READ') => ({ id, kind, date: kind === 'READ' ? '2020' : null, rating: null, text, readsAbove: 0, isSaving: false })
const view = (reads: object[], crossedOut: object[], more: object = {}, isHidden = false) =>
  ({ item: { itemId: 'a', kind: 'BOOK', reads, opinion: null, crossedOut, ribbon: null, format: null, isHidden, media: [] }, entry: null, notesDraft: null, privateNotes: null, crossedOutNotes: [], rubbingId: null, hasProblem: false, ...more }) as unknown as CardState
const heard = (before: CardState, now: CardState) => newsOf(before, now, BOOK_WORDS)

void test('a reader hears what happens to a crossed-out line', () => {
  const written = view([read('1', 'Calm.')], [])
  const crossed = view([], [line('x', 'Calm.')])
  assert.equal(heard(written, crossed), 'Crossed out: read of 2020. Calm.')
  // The server gives the line its ID.
  assert.equal(heard(crossed, view([], [line('y', 'Calm.')])), null)
  assert.equal(heard(crossed, view([], [line('x', 'Calm.')], { rubbingId: 'x' })), 'Press “Rub all of it out” to remove the line for good, or leave it.')
  assert.equal(heard(crossed, written), 'It is written again: read of 2020. Calm.')
  assert.equal(heard(crossed, view([], [])), 'The line is rubbed out. It is gone for good.')
})

void test('a reader hears that a text of another device stays', () => {
  const mine = view([read('1', 'Mine.')], [])
  assert.equal(heard(mine, view([read('1', 'Mine.')], [line('x', 'Theirs.')])), 'A text from another device stays, crossed out: read of 2020. Theirs.')
  assert.equal(heard(view([], []), view([], [], { crossedOutNotes: [line('n', 'Theirs.', 'NOTES')] })), 'A text from another device stays, crossed out: private note. Theirs.')
})

void test('a reader hears the side of the bookplate', () => {
  const [shown, hidden] = [view([], []), view([], [], {}, true)]
  assert.equal(heard(shown, hidden), 'The bookplate says “Only for me” now.')
  assert.equal(heard(hidden, shown), 'The bookplate says “Friends see this book” now.')
  assert.equal(heard(hidden, view([], [], { hasProblem: true })), null)
})

void test('a reader of a film hears words of a film', () => {
  const film = (more: object, state: object = {}) => {
    const card = view([], [], state)
    return Object.assign(card, { item: Object.assign(card.item, { kind: 'FILM', ...more }) })
  }
  const says = (before: CardState, now: CardState) => newsOf(before, now, FILM_WORDS)
  assert.equal(says(film({}), film({ media: ['DVD', 'DIGITAL'] })), 'Your copies: DVD and Digital.')
  assert.equal(says(film({ media: ['DVD'] }), film({})), 'You own no copy.')
  assert.equal(says(film({}), film({ isHidden: true })), 'The label says “Only for me” now.')
  assert.equal(says(film({ isHidden: true }), film({})), 'The label says “Friends see this film” now.')
  // The card of a series has no label.
  assert.equal(newsOf(film({}), film({ isHidden: true }), SERIES_WORDS), null)
  assert.equal(newsOf(film({}), film({ media: ['DVD'] }), SERIES_WORDS), 'Your copies: DVD.')
  const entry = { isSaving: true, isOpinion: false, lineId: null, understoodDate: null }
  assert.equal(says(film({}, { entry }), film({ reads: [read('1', '')] })), 'The line of 2020 is on the card.')
  assert.equal(says(film({}, { entry }), film({}, { hasProblem: true })), null)
})
