import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planCan } from './canPlan.ts'
import { leaderPoints } from './leaderPath.ts'

const SIZES = [[1150, 650], [1920, 1080], [800, 650], [390, 844], [360, 640], [844, 390]] as const

void test('the leader is one strip without a break or a fold, and its free end covers its place', () => {
  for (const [width, height] of SIZES) {
    const plan = planCan(width, height)
    const { leader } = plan
    for (const out of [0.05, 0.3, 0.6, 1]) {
      const points = leaderPoints(plan, out)
      const steps = points.slice(1).map((point, index) => {
        const before = points[index] ?? point
        assert.ok(point.across.x * before.across.x + point.across.y * before.across.y + point.across.z * before.across.z > 0.9)
        assert.ok(Math.abs(Math.hypot(point.across.x, point.across.y, point.across.z) - 1) < 1e-9)
        // In a turn, the inner edge must go on too.
        const edge = (each: typeof point, side: number) => [each.x + side * each.across.x * leader.height / 2, each.y + side * each.across.y * leader.height / 2] as const
        for (const side of [-1, 1]) {
          const [[x, y], [oldX, oldY]] = [edge(point, side), edge(before, side)]
          assert.ok((x - oldX) * (point.x - before.x) + (y - oldY) * (point.y - before.y) > -1e-6, `${String(width)}x${String(height)}`)
        }
        return Math.hypot(point.x - before.x, point.y - before.y)
      })
      assert.ok(Math.max(...steps) < Math.min(...steps) * 1.1 + 0.01)
    }
    const end = leaderPoints(plan, 1).at(-1)
    assert.ok(end && Math.abs(end.x - leader.left) < 0.01 && Math.abs(end.y - leader.top - leader.height / 2) < 0.01 && end.fromHead === 0 && end.z < 0.001)
  }
})

void test('the leader never goes over the card, and it is above the can until it is past the lip', () => {
  for (const [width, height] of SIZES) {
    const plan = planCan(width, height)
    const { can, card, leader } = plan
    for (const { x, y, z, across } of leaderPoints(plan, 1)) {
      const [wide, high] = [Math.abs(across.x) * leader.height / 2, Math.abs(across.y) * leader.height / 2]
      assert.ok(x + wide <= card.left || x - wide >= card.left + card.width || y + high <= card.top, `card at ${String(width)}x${String(height)}`)
      const fromMiddle = Math.hypot(x - can.x, y - can.y) / can.radius
      if (fromMiddle > 0.95 && fromMiddle < 1) assert.ok(z > 0.9, `lip at ${String(width)}x${String(height)}: ${String(z)}`)
    }
  }
})
