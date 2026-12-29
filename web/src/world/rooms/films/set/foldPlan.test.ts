import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLEAR, LEAF_STEP, LEAVES, middleInCase, planLeaves } from './foldPlan.ts'
import { INSIDE } from './leafletPlan.ts'

const LENGTH = 440

void test('the flat sheet has its three leaves one after the other', () => {
  assert.equal(LEAVES.reduce<number>((sum, leaf) => sum + leaf, 0), 1)
  const [first, second, third] = planLeaves(LENGTH, 1)
  assert.deepEqual([first.along, second.along, third.along].map(Math.round), [0, LEAVES[0], LEAVES[0] + LEAVES[1]].map((share) => Math.round(share * LENGTH)))
  assert.deepEqual([first, second, third].map(({ up, turn }) => [Math.round(up * 1e6), Math.round(turn * 1e6)]), [[0, 0], [0, 0], [0, 0]])
})

void test('the folded sheet is as long as its first leaf', () => {
  const [, second, third] = planLeaves(LENGTH, 0)
  assert.equal(second.turn, Math.PI)
  assert.ok(third.along >= 0 && third.along + LEAVES[2] * LENGTH <= LEAVES[0] * LENGTH)
  assert.ok(second.up > 0 && third.up > second.up && third.up < 2.1 * LEAF_STEP)
})

void test('no leaf goes back into the case while the sheet unfolds, from the smallest window on', () => {
  for (const length of [340, 440, 488, 580]) {
    for (let open = 0; open <= 1; open += 1 / 60) {
      const [, second, third] = planLeaves(length, open)
      const ends = [second.along, second.along + LEAVES[1] * length * Math.cos(second.turn), third.along, third.along + LEAVES[2] * length]
      // The last part of its way out isn't done yet.
      assert.ok(Math.min(...ends) - INSIDE - (1 - CLEAR) * 0.8 * length > -0.6, JSON.stringify([length, open, ends]))
      assert.ok(third.up >= second.up && second.up >= 0)
    }
  }
})

void test('the folded leaves start in the middle of the case', () => {
  const slot = { left: 100, top: 400, width: 500, height: 400 }
  const beside = { left: 592, top: 424, width: 440, height: 352 }
  assert.equal(middleInCase(slot, beside, 'right').x - beside.width / 2 + (LEAVES[0] * beside.width) / 2, 350)
  assert.equal(middleInCase(slot, beside, 'right').y, 600)
  const above = { left: 130, top: 0, width: 440, height: 408 }
  assert.equal(middleInCase(slot, above, 'top').y + above.height / 2 - (LEAVES[0] * above.height) / 2, 600)
  assert.equal(middleInCase(slot, above, 'top').x, 350)
})
