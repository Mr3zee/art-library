import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { armsOf, buildDoorShades, buildRail, HANGERS, MOUNT, placeArmShades, RAIL, WHEEL } = await import('../src/world/visit/doorParts.ts')
const { DOOR } = await import('../src/world/visit/doorPlan.ts')

const [first = 0] = HANGERS
/** The part of the door that stays in the window during a visit, 28 CSS pixels, in a usual and in a high window. */
const seenIn = (height: number) => (28 * DOOR.height) / height

void test('during a visit, the reader sees what carries the edge of the door', () => {
  // At least the half of the wheel is in view, and the wheel doesn't come out of the door.
  assert.ok(first < seenIn(650) && first - WHEEL.radius < seenIn(900) / 2)
  assert.ok(first - WHEEL.radius - WHEEL.rim >= 0)
  // The mounted rail goes on below the wheel and out of the window, also of a low one.
  assert.ok(MOUNT.length - MOUNT.out > Math.max(first + WHEEL.radius, seenIn(320)))
})

void test('the first arm of the mounted rail is beside the door, and it goes up out of the window', () => {
  const position = buildRail(MOUNT.length, null, 'left', MOUNT.arm).getAttribute('position')
  const high = Array.from({ length: position.count }, (_, index) => ({ x: position.getX(index), y: position.getY(index) })).filter(({ y }) => y > RAIL.bottom + RAIL.height + 1)
  const near = high.filter(({ x }) => x < MOUNT.arm + 40)
  assert.ok(near.length > 0)
  assert.ok(near.every(({ x }) => x >= 0 && x <= MOUNT.out))
  // Also at its highest place, the arm hangs from above.
  assert.ok(Math.max(...near.map(({ y }) => y)) > DOOR.height / 2)
})

void test('both parts of the rail have a collar at their joint, below the way of the wheels', () => {
  const length = 400
  const belowRail = (joint: 'left' | 'right') => {
    const position = buildRail(length, null, joint).getAttribute('position')
    return Array.from({ length: position.count }, (_, index) => ({ x: position.getX(index), y: position.getY(index) })).filter(({ y }) => y < RAIL.bottom - 1)
  }
  const [left, right] = [belowRail('left'), belowRail('right')]
  assert.ok(left.length > 0 && left.every(({ x }) => x >= 0 && x < 6))
  assert.ok(right.length > 0 && right.every(({ x }) => x <= length && x > length - 6))
})

void test('the shadow of an arm stays below its arm while the door goes past, and it ends at the edge of the door', () => {
  const shades = buildDoorShades()
  const position = shades.getAttribute('position')
  const before = Array.from({ length: position.count }, (_, index) => position.getX(index))
  const [arm = 0] = armsOf(400)
  placeArmShades(shades, [arm + 200, -3])
  const moved = before.flatMap((x, index) => (position.getX(index) === x ? [] : [position.getX(index)]))
  assert.ok(moved.some((x) => x > arm + 190 && x < arm + 210))
  assert.ok(moved.every((x) => x >= 0))
  // Without arms, no shadow stays behind.
  placeArmShades(shades, [])
  assert.deepEqual(Array.from({ length: position.count }, (_, index) => position.getX(index)), before)
})
