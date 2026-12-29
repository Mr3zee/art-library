import assert from 'node:assert/strict'
import { test } from 'node:test'
import { breakLines } from '../../books/textFit.ts'
import { HOOKS, INSIDE, LETTER, TAG } from './cabinetPlan.ts'
import { inGroups } from './cabinetWords.ts'

/** A letter of the typewriter has this part of its size as its width, and a paper keeps this part free at its two sides, see `TextSheet`. */
const [ADVANCE, SIDES] = [0.6, 0.8]
const LINE = 1.16

void test('the ID of a key has three lines on its tag, and no group of letters is alone', () => {
  const measure = (text: string) => text.length * ADVANCE * LETTER
  const lines = breakLines(inGroups('abcdefghijklmnopqrstuvwxyz'), TAG.width - SIDES * LETTER, TAG.lines, measure)
  assert.deepEqual(lines, ['abcd efgh', 'ijkl mnop', 'qrst uvwx yz'])
  assert.ok(lines.length * LETTER * LINE < TAG.height)
})

void test('a tag touches neither the side of the cabinet nor the key beside it', () => {
  for (const x of [HOOKS.IN_USE, HOOKS.NEXT]) {
    assert.ok(Math.abs(x) + TAG.width / 2 < INSIDE.half)
    assert.ok(Math.abs(x) - TAG.width / 2 > 12)
  }
})
