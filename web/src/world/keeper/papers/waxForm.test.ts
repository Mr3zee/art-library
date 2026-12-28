import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DROP, edgeOf, SEAL, sealOf } from './waxForm.ts'

const SEEDS = [1, 23, 58, 96]
const pointsOf = (seed: number, now: { crack: number; size: number; pressed: number }) => sealOf(seed, now).map((patch) => Array.from({ length: patch.rows }, (_, row) => Array.from({ length: patch.columns }, (_, column) => {
  const spot = { x: 0, y: 0, z: 0, tint: 1 }
  patch.at(column, row, spot)
  return spot
})))

void test('a whole seal has no gap: its halves have the same points along the line where it breaks', () => {
  for (const seed of SEEDS) {
    const [upper = [], , lower = []] = pointsOf(seed, { crack: 0, size: 1, pressed: 1 })
    for (const [row, points] of upper.entries()) for (const column of [0, points.length - 1]) {
      const [a, b] = [points[column], lower[row]?.[column]]
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-9, `seed ${String(seed)}, row ${String(row)}`)
    }
  }
})

void test('the halves of a broken seal don\'t touch each other', () => {
  for (const seed of SEEDS) {
    const [upper = [], , lower = []] = pointsOf(seed, { crack: 1, size: 1, pressed: 1 })
    for (const [row, points] of upper.entries()) for (const column of [0, points.length - 1]) assert.ok((points[column]?.y ?? 0) > (lower[row]?.[column]?.y ?? 0), `seed ${String(seed)}, row ${String(row)}`)
  }
})

void test('the outline of a seal is round, and it is never far from its circle', () => {
  for (const seed of SEEDS) {
    const edge = Array.from({ length: 180 }, (_, step) => edgeOf(seed, (step / 90) * Math.PI))
    assert.ok(Math.max(...edge) < 1.08 && Math.min(...edge) > 0.92)
    const outline = pointsOf(seed, { crack: 0, size: 1, pressed: 1 })[0]?.at(-1) ?? []
    for (const { x, y, z } of outline) {
      assert.equal(z, 0)
      assert.ok(Math.abs(Math.hypot(x, y) - SEAL.radius) < 0.08 * SEAL.radius)
    }
  }
})

void test('no wax lies below the paper, also while the stamp comes', () => {
  for (const size of [0, 0.4, 1]) for (const pressed of [0, 0.5, 1]) for (const { z } of pointsOf(7, { crack: 0, size, pressed }).flat(2)) assert.ok(z >= 0 && z <= DROP)
})

void test('the face of the seal has no fold: the points go from its middle to its edge in order', () => {
  for (const seed of SEEDS) {
    const [upper = [], , lower = []] = pointsOf(seed, { crack: 0, size: 1, pressed: 1 })
    for (const [half, sign] of [[upper, 1], [lower, -1]] as const) {
      const middle = half[0][0]
      assert.ok(half[0].every(({ x, y }) => Math.hypot(x - middle.x, y - middle.y) < 1e-6), 'The middle is one point.')
      // Straight above and below the middle, each ring is further out than the one before it.
      const line = half.map((ring) => sign * (ring[Math.floor(ring.length / 2)]?.y ?? 0))
      assert.ok(line.every((y, index) => index === 0 || y > (line[index - 1] ?? 0)))
    }
  }
})
