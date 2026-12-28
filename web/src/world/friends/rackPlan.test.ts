import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLOSED_CARTRIDGES, fillClosed, keepStart, lastStart, lettersOn, MOST_STEPS, OPEN_PLACES, orderRow, paceOf, planSteps, startFor } from './rackPlan.ts'

const compare = new Intl.Collator('en').compare
const windowAt = (start: number) => Array.from({ length: OPEN_PLACES }, (_, at) => start + at)

/** Plays the steps on the open places. */
function play(from: number, to: number) {
  const row = windowAt(from)
  const { direction, entering } = planSteps(from, to)
  for (const index of entering) {
    if (direction === 'left') { row.shift(); row.push(index) } else { row.pop(); row.unshift(index) }
    assert.equal(new Set(row).size, OPEN_PLACES, 'a cartridge is there two times')
  }
  return { row, steps: entering.length }
}

void test('the friends stand by name in each alphabet, and the invites stand behind them, the newest first', () => {
  const friends = [{ id: 'z', sortName: 'Zoe' }, { id: 'ya', sortName: 'Яна' }, { id: 'a', sortName: 'ada' }, { id: 'b', sortName: 'Борис' }]
  assert.deepEqual(orderRow(friends, [{ id: 'old', createdAtMillis: 1 }, { id: 'new', createdAtMillis: 2 }], compare), ['a', 'z', 'b', 'ya', 'new', 'old'])
})

void test('two equal names always have the same order', () => {
  const [one, two] = [{ id: '1', sortName: 'Kim' }, { id: '2', sortName: 'Kim' }]
  assert.deepEqual(orderRow([one, two], [], compare), orderRow([two, one], [], compare))
})

void test('the row moves only with more cartridges than open places', () => {
  assert.deepEqual([0, 7, 8, 9, 500].map(lastStart), [0, 0, 0, 1, 492])
  assert.deepEqual([keepStart(-1, 40), keepStart(99, 40), keepStart(3, 8)], [0, 32, 0])
})

void test('a cartridge comes to the open places on the shortest way', () => {
  assert.equal(startFor(3, 0, 40), 0)
  assert.equal(startFor(8, 0, 40), 1)
  assert.equal(startFor(4, 10, 40), 4)
  assert.equal(startFor(39, 0, 40), 32)
})

void test('each way ends at its row, and a far jump has at most 16 steps', () => {
  for (const [from, to] of [[0, 1], [1, 0], [0, 16], [16, 0], [0, 17], [0, 492], [492, 0], [200, 190], [5, 5]] as const) {
    const { row, steps } = play(from, to)
    assert.deepEqual(row, windowAt(to), `${String(from)} to ${String(to)}`)
    assert.equal(steps, Math.min(MOST_STEPS, Math.abs(to - from)))
  }
})

void test('each step is shorter than the one before, but the eye can still follow the last one', () => {
  assert.equal(paceOf(0), 1)
  for (let step = 1; step < MOST_STEPS; step++) assert.ok(paceOf(step) < paceOf(step - 1) || paceOf(step) === 0.4)
  assert.equal(paceOf(MOST_STEPS - 1), 0.4)
})

void test('the closed half has the next names beside each opening', () => {
  assert.deepEqual(fillClosed([9, 8, 7, 6], [18, 19, 20, 21]), [9, 8, 7, 21, 20, 19, 18])
  assert.deepEqual(fillClosed([], [8]), [null, null, null, null, null, null, 8])
  assert.deepEqual(fillClosed([0], []), [0, null, null, null, null, null, null])
  assert.equal(fillClosed([], []).length, CLOSED_CARTRIDGES)
})

void test('one step changes the name of only the middle cartridge of the closed half', () => {
  const at = (start: number) => fillClosed([1, 2, 3, 4].map((back) => start - back), [0, 1, 2, 3].map((on) => start + OPEN_PLACES + on))
  const [before, after] = [at(10), at(11)]
  // The last one went out, and the one that left the row came in at the other end.
  assert.deepEqual([10, ...before.slice(0, 3)], after.slice(0, 3).concat(before[2] ?? null))
  assert.deepEqual(before.slice(4, 6), after.slice(5))
})

void test('the plate has the first and the last letter of the open places', () => {
  assert.deepEqual(lettersOn(['ida', 'Jan', 'Lin']), { first: 'I', last: 'L' })
  assert.equal(lettersOn([]), null)
})
