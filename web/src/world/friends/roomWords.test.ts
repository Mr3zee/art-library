import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alwaysSeen, datesOf, progressOf, seenRooms } from './roomWords.ts'

const roomsOf = (...wings: string[]) => wings.map((wing) => ({ wing, isShared: true }))
const closed = (wing: string) => ({ wing, isShared: false })

void test('the box for the progress is there only for a room where it means something', () => {
  assert.equal(progressOf([]), null)
  assert.equal(progressOf(roomsOf('BOOKS')), null)
  assert.equal(progressOf(roomsOf('BOOKS', 'VIDEO')), 'episodes')
  assert.equal(progressOf(roomsOf('GAMES')), 'hours')
  assert.equal(progressOf(roomsOf('BOOKS', 'VIDEO', 'GAMES')), 'other')
  // A closed room can open again, so its box stays.
  assert.equal(progressOf([...roomsOf('BOOKS'), closed('VIDEO')]), 'episodes')
})

void test('the sentence about the rooms follows the open ones', () => {
  const seen = (wings: Parameters<typeof seenRooms>[0]['wings'], isLoaded = true) => seenRooms({ isLoaded, wings })
  assert.equal(seen(roomsOf('BOOKS')), 'books')
  assert.equal(seen(roomsOf('VIDEO')), 'films')
  assert.equal(seen(roomsOf('GAMES')), 'games')
  assert.equal(seen(roomsOf('BOOKS', 'VIDEO')), 'all')
  assert.equal(seen([...roomsOf('BOOKS'), closed('VIDEO')]), 'some')
  assert.equal(seen([closed('BOOKS'), closed('VIDEO')]), 'none')
  assert.equal(seen([]), 'none')
  assert.equal(seen([], false), 'other')
})

void test('the dates and the small print name what the rooms have', () => {
  assert.deepEqual([datesOf(roomsOf('BOOKS')), datesOf(roomsOf('BOOKS', 'VIDEO', 'GAMES')), datesOf(roomsOf('BOOKS', 'GAMES'))], ['books', 'films', 'other'])
  assert.deepEqual([alwaysSeen(roomsOf('BOOKS')), alwaysSeen(roomsOf('BOOKS', 'VIDEO')), alwaysSeen(roomsOf('VIDEO', 'GAMES'))], ['books', 'other', 'stores'])
})
