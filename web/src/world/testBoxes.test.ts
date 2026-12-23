import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPose, writePose, type Pose } from './books/pose.ts'
import { boxFrom, depthOfOverlap } from './testBoxes.ts'

function box(pose: Partial<Pose>, size: readonly [number, number, number] = [20, 200, 130]) {
  const matrix = new Float32Array(16)
  writePose(matrix, 0, { ...createPose(), ...pose }, 1, 0, 0, 0)
  return boxFrom(matrix, size)
}

void test('two books side by side touch, and a closer one overlaps by its distance', () => {
  assert.ok(Math.abs(depthOfOverlap(box({}), box({ x: 20 }))) < 1e-4)
  assert.ok(Math.abs(depthOfOverlap(box({}), box({ x: 17 })) - 3) < 1e-4)
  assert.ok(depthOfOverlap(box({}), box({ x: 25 })) < 0)
})

void test('the depth counts: a book in front of another one is not in it', () => {
  assert.ok(depthOfOverlap(box({}), box({ z: 131 })) < 0)
  assert.ok(depthOfOverlap(box({}), box({ z: 120 })) > 9)
})

void test('a leaning, a tipped, and a turned book overlap only where they really are', () => {
  assert.ok(depthOfOverlap(box({}), box({ x: 21, lean: 0.1 })) > 10)
  assert.ok(depthOfOverlap(box({}), box({ x: 21, lean: -0.1 })) < 0)
  assert.ok(depthOfOverlap(box({}), box({ x: 20.1, tip: 0.2 })) < 0)
  assert.ok(depthOfOverlap(box({}), box({ x: 21, yaw: 0.2 })) > 5 || depthOfOverlap(box({}), box({ x: 21, yaw: -0.2 })) > 5)
})
