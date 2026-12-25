import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openCanPose } from './openCanPose.ts'

/** The check for contacts doesn't compare the parts of one item, so the order of the stages is the only thing that keeps them apart. */
void test('the lid goes down only beside the can, and the card and the leader come only after the lid is up', () => {
  for (let step = 0; step <= 1000; step++) {
    const value = step / 1000
    const { lift, aside, down, rise, leader } = openCanPose(value)
    if (down > 0) assert.equal(aside, 1, `the lid goes down at ${String(value)}`)
    if (rise > 0) assert.equal(lift, 1, `the card rises at ${String(value)}`)
    if (leader > 0) assert.ok(aside === 1 && rise === 1, `the leader comes at ${String(value)}`)
  }
})
