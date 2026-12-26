import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FELT_MM, rollAt, RolledHood } from './rolledHood.ts'

const SHARES = [0, 0.2, 0.4, 0.6, 0.8, 1]

/** The outline of the hood at one side: the mean radius of each ring of points and its height. */
function outlineOf(share: number) {
  const hood = new RolledHood()
  hood.set(share)
  const place = hood.geometry.getAttribute('position')
  const rows = new Map<number, { radius: number; count: number }>()
  for (let index = 0; index < place.count; index++) {
    const y = Math.round(place.getY(index) * 1e4) / 1e4
    const row = rows.get(y) ?? { radius: 0, count: 0 }
    rows.set(y, { radius: row.radius + Math.hypot(place.getX(index), place.getZ(index)), count: row.count + 1 })
  }
  return [...rows].map(([y, { radius, count }]) => ({ y, radius: radius / count }))
}

void test('the roll of the hood gets thinner on its way down, and its middle only goes down', () => {
  const rolls = SHARES.map(rollAt)
  rolls.slice(1).forEach(({ radius, middle }, index) => {
    const before = rolls.at(index)
    assert.ok(before && radius < before.radius && middle.y < before.middle.y, String(index))
  })
})

void test('the roll lies on the side of the bell and never goes into it', () => {
  const full = outlineOf(1)
  for (const share of SHARES) {
    for (const { y, radius } of outlineOf(share)) {
      const near = full.toSorted((one, two) => Math.abs(one.y - y) - Math.abs(two.y - y)).at(0)
      if (!near || Math.abs(near.y - y) > 0.6 || y < -30) continue
      assert.ok(radius > near.radius - 2 * FELT_MM - 1, `${String(share)}: ${String(radius)} at ${String(y)}, ${String(near.radius)}`)
    }
  }
})
