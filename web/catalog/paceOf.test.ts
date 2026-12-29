import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isUneven, paceOf, tableOf, type Trail } from './paceOf.ts'

const at = (places: readonly number[]): Trail[] => places.map((x) => ({ thing: [[x, 0], [x + 10, 0]] }))

void test('A constant speed has 80 percent of its movement in 80 percent of its time', () => {
  const pace = paceOf(at(Array.from({ length: 11 }, (_, index) => index * 5)))
  assert.equal(pace.share, 0.8)
  assert.equal(pace.tail, 0)
  assert.equal(pace.fastest, 5)
  assert.equal(isUneven(pace), false)
})

void test('A jump and a long stand at the end are uneven', () => {
  const pace = paceOf(at([0, 100, 104, 104, 104, 104, 104, 104, 104, 104, 104]))
  assert.equal(pace.share, 0.1)
  assert.equal(pace.tail, 0.8)
  assert.equal(isUneven(pace), true)
})

void test('A thing that comes into the window has no way in its first frame', () => {
  assert.equal(paceOf([{}, { thing: [[50, 0]] }, { thing: [null] }, { thing: [[90, 0]] }]).fastest, 0)
})

void test('The table starts with the worst motion', () => {
  const row = (id: string, share: number) => ({ id, motion: 'Comes', seconds: 1, share, tail: 0, fastest: 1, speeds: [] })
  assert.match(tableOf([row('even', 0.7), row('uneven', 0.1)], 40).split('\n')[2] ?? '', /^! uneven/)
})
