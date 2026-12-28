import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DESK } from '../deskPlan.ts'
import { BASE, TAG } from './figurePlan.ts'
import { SLIP_REST, slipPose } from './slipFall.ts'

void test('the slip of a room that opens starts where it leaned, never goes through the base or the desk, and ends below the view', () => {
  const first = slipPose(0)
  assert.deepEqual([first.x, first.y, first.z], [SLIP_REST.x, SLIP_REST.y, SLIP_REST.z])
  assert.ok(Math.abs(first.turn + TAG.lean) < 1e-9)
  let before = first
  for (let step = 1; step <= 540; step++) {
    const pose = slipPose(step / 540)
    // The half of the height that points down, and the half that points to the front.
    const [down, front] = [Math.abs(Math.cos(pose.turn)) * TAG.height / 2, Math.abs(Math.sin(pose.turn)) * TAG.height / 2]
    if (pose.z - front < BASE.front) assert.ok(pose.y - down > BASE.height - 0.2, `The slip is in the base at ${String(step)}.`)
    else if (pose.isOverTop) assert.ok(pose.y - down > 0, `The slip is in the desk at ${String(step)}.`)
    // Ten steps are one frame.
    assert.ok(Math.abs(pose.z - before.z) < 1.8 && Math.abs(pose.y - before.y) < 9, 'The slip jumps.')
    before = pose
  }
  assert.ok(before.y < DESK.drawer.bottom - 100, 'A part of the slip stays in the view.')
})
