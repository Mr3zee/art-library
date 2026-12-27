import assert from 'node:assert/strict'
import { test } from 'node:test'
import { punchedPrint, type StripPrint } from './stripPunch.ts'

const season = (number: number, seen: number, offer = '') => ({ number, label: String(number), count: 14, seen, hasDial: false, counter: '', date: '', offer, hasReview: false, rating: null })
const printOf = (...seasons: StripPrint['seasons'][number][]): StripPrint => ({ title: 'A series', subtitle: '', hasReview: false, seasons, current: 0 })

void test('the punch makes one hole after the other, and the pen writes the words after the last one', () => {
  const [from, to] = [printOf(season(1, 0), season(2, 3)), printOf(season(1, 14, 'Finished today?'), season(2, 3))]
  const seen: number[] = []
  const written: number[] = []
  for (let time = 0; time < 2; time += 1 / 60) {
    const { print, isAtEnd } = punchedPrint(from, to, time)
    const [first, second] = print.seasons
    if (seen.at(-1) !== first.seen) seen.push(first.seen)
    assert.equal(first.offer !== '', first.seen === 14)
    if (first.written !== undefined) written.push(first.written)
    assert.equal(isAtEnd, first.seen === 14 && first.written === undefined)
    assert.equal(second.seen, 3)
  }
  assert.ok(written.length > 10)
  assert.deepEqual(written, [...written].sort((one, other) => one - other))
  assert.deepEqual(seen, Array.from({ length: 14 }, (_, index) => index + 1))
})

void test('one hole, a hole that goes away, and a first print come at once', () => {
  for (const [from, to] of [[printOf(season(1, 2)), printOf(season(1, 3))], [printOf(season(1, 5)), printOf(season(1, 4))], [null, printOf(season(1, 9))]] as const) {
    assert.deepEqual(punchedPrint(from, to, 0), { print: to, isAtEnd: true })
  }
})
