import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawnOut, type Drawn, type SheetPose } from './drawnOut.ts'

/** The strip of the crate in a low window: books up to `over`, and the lever above their way. */
const strip = (over: number): Drawn => ({ height: 98, from: { x: 1068, y: 80, z: -98 }, to: { x: 1000, y: 400, z: 1180 }, over, under: { y: 373, z: -2 }, free: 324, eye: { x: 753, z: 3026 } })
const STEPS = 2000
const each = (drawn: Drawn, look: (pose: SheetPose, value: number) => void) => { for (let step = 0; step <= STEPS; step++) look(drawnOut(drawn, step / STEPS), step / STEPS) }
/** The points of the sheet from its lower to its upper edge: [height, depth]. */
const pointsOf = ({ y, z, tilt }: SheetPose, height: number) => Array.from({ length: 99 }, (_, index) => (index / 98 - 0.5) * height).map((along): [number, number] => [y + along * Math.cos(tilt), z + along * Math.sin(tilt)])

for (const over of [230, 290, 305, 330]) {
  void test(`the strip goes between the books and the lever, books up to ${String(over)} mm`, () => {
    const drawn = strip(over)
    each(drawn, (pose, value) => {
      for (const [y, z] of pointsOf(pose, drawn.height)) {
        // The lever is 16 mm deep.
        assert.ok(z < drawn.under.z - 16 || z > drawn.under.z || y <= drawn.under.y + 0.1, `In the lever at ${String(value)}: ${y.toFixed(1)}, ${z.toFixed(1)}`)
        // The books stand in front of the strip up to the depth of 61 mm.
        assert.ok(z <= drawn.from.z + 0.1 || z > 61 || y >= over - 0.1, `In the books at ${String(value)}: ${y.toFixed(1)}, ${z.toFixed(1)}`)
        assert.ok(z > drawn.from.z - 17, `In the back of the crate at ${String(value)}: ${y.toFixed(1)}, ${z.toFixed(1)}`)
      }
    })
  })
}

void test('the strip starts and ends upright at its places, its upper edge comes first, and it never jumps', () => {
  const drawn = strip(290)
  assert.deepEqual(drawnOut(drawn, 0), { ...drawn.from, tilt: 0 })
  assert.deepEqual(drawnOut(drawn, 1), { ...drawn.to, tilt: 0 })
  let last = drawnOut(drawn, 0)
  each(drawn, (pose) => {
    assert.ok(pose.tilt >= 0)
    assert.ok(Math.hypot(pose.x - last.x, pose.y - last.y, pose.z - last.z) < 5)
    assert.ok(Math.abs(pose.tilt - last.tilt) < 0.02)
    last = pose
  })
})

void test('the strip goes to the side of the wheel only when all of it is in front of the wheel', () => {
  for (const x of [1000, 1200]) {
    const drawn = { ...strip(290), to: { x, y: 400, z: 1180 } }
    each(drawn, (pose, value) => {
      if (pointsOf(pose, drawn.height).some(([, z]) => z < drawn.free - drawn.height)) assert.ok(pose.x <= drawn.from.x + 1e-6, `At ${String(value)}`)
    })
  }
})

void test('on the window, the strip never goes past its place to the side', () => {
  // The places on the window in millimeters at the depth 0. The strip starts a little to the left or to the right of its place.
  for (const x of [925, 935, 945, 960]) {
    const drawn = { ...strip(290), to: { x, y: 400, z: 1180 } }
    const { eye } = drawn
    const across = (pose: Pick<SheetPose, 'x' | 'z'>) => ((pose.x - eye.x) * eye.z) / (eye.z - pose.z)
    let farthest = -Infinity
    each(drawn, (pose) => { farthest = Math.max(farthest, across(pose)) })
    // The strip slides up between the posts of the crate, so it comes a little nearer there without a way to the side.
    const above = across({ x: drawn.from.x, z: 90 })
    assert.ok(farthest <= Math.max(above, across(drawn.to)) + 1, `The strip goes to ${farthest.toFixed(0)}, and its place is at ${across(drawn.to).toFixed(0)}.`)
  }
})

void test('a sheet in front of a board never swings back into it', () => {
  const [height, z] = [200, 29.5]
  // The board ends 6 mm behind the sheet, 3 mm below the line that the sheet goes through.
  const drawn: Drawn = { height, from: { x: 0, y: 150, z }, to: { x: 40, y: 380, z: 700 }, over: 310, under: { y: 370, z: z + 60 }, free: 400, eye: { x: 0, z: 3000 }, hasBack: true }
  each(drawn, ({ y, z: middle, tilt }, value) => {
    for (const along of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const point = { y: y + along * height * Math.cos(tilt), z: middle + along * height * Math.sin(tilt) }
      assert.ok(point.y >= drawn.over - 0.01 || point.z >= z - 0.01, `At ${String(value)}, the sheet is ${(z - point.z).toFixed(1)} mm behind its slot.`)
    }
  })
})
