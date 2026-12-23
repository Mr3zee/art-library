import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createProgress, isFastLoad, STAGES, type Stage } from './progress.ts'

const stages = Object.keys(STAGES) as Stage[]

function start() {
  const shown: number[] = []
  return { shown, progress: createProgress((share) => { shown.push(share) }) }
}

void test('the shares of all stages are the whole way', () => {
  assert.equal(Object.values(STAGES).reduce((sum, share) => sum + share, 0), 100)
})

void test('each stage moves the progress forward by its share, in any order', () => {
  for (const order of [stages, stages.toReversed(), [...stages.slice(3), ...stages.slice(0, 3)]]) {
    const { shown, progress } = start()
    order.forEach(progress.reach)
    let sum = 0
    assert.deepEqual(shown, order.map((stage) => (sum += STAGES[stage]) / 100))
    assert.equal(shown.at(-1), 1)
  }
})

void test('the progress never goes backward or counts a stage two times', () => {
  const { shown, progress } = start()
  progress.reach('script')
  progress.reach('script')
  progress.finish()
  progress.reach('scene')
  progress.finish()
  assert.deepEqual(shown, [STAGES.script / 100, 1])
})

void test('a load is fast when the room is ready soon after the first paint, or before it', () => {
  assert.equal(isFastLoad(500, null), true)
  assert.equal(isFastLoad(500, 250), true)
  assert.equal(isFastLoad(550, 250), false)
})
