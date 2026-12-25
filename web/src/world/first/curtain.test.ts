import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FOLDS, LEAN, liftOf, moveFold, NARROWER, OVERLAP } from './curtain.ts'

const numbersOf = (frame: Keyframe) => (String(frame['transform']).match(/-?[\d.]+/g) ?? []).map(Number)

void test('two folds beside each other have the same height at their seam', () => {
  const width = 96
  const folds = Array.from({ length: FOLDS }, (_, index) => moveFold(index, 700, width, false))
  let slopes = 0
  for (let step = 0; step < (folds[0]?.length ?? 0); step++) {
    const sides = folds.map((frames) => {
      const [middle = 0, slope = 0] = numbersOf(frames[step] ?? {})
      const half = (Math.tan((slope * Math.PI) / 180) * width) / 2
      slopes = Math.max(slopes, Math.abs(slope))
      return { left: middle - half, right: middle + half }
    })
    for (let index = 1; index < FOLDS; index++) assert.ok(Math.abs((sides[index]?.left ?? 0) - (sides[index - 1]?.right ?? 99)) < 0.02, `The hem has a step at fold ${String(index)}.`)
  }
  assert.ok(slopes > 3, 'The curtain makes a wave.')
})

void test('the curtain goes down a little and then completely out of the window', () => {
  for (const isCalm of [false, true]) {
    for (let seam = 0; seam <= FOLDS; seam++) {
      assert.equal(Math.abs(liftOf(seam, 0, 700, isCalm)), 0)
      assert.equal(liftOf(seam, 1, 700, isCalm), 700)
    }
  }
})

void test('the folds are wide enough for their lean and their smaller width', () => {
  // Two neighbors lean to different sides. The axis is at the half of the height.
  for (const [width, height] of [[390, 844], [1150, 650], [1920, 1080]] as const) {
    const strip = width / FOLDS
    const overlap = OVERLAP.height * height + OVERLAP.width * width + OVERLAP.pixels
    const lost = ((strip + 2 * overlap) * NARROWER) / 2 + (height / 2) * Math.tan((LEAN * Math.PI) / 180)
    assert.ok(lost <= overlap, `${String(width)} × ${String(height)}: a fold loses ${lost.toFixed(1)} px at a side, and it has ${overlap.toFixed(1)}.`)
  }
})

void test('with the calm setting, the curtain goes up as one plain piece', () => {
  for (let index = 0; index < FOLDS; index++) assert.deepEqual(moveFold(index, 700, 96, true), moveFold(0, 700, 96, true))
})
