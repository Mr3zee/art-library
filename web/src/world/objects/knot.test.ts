import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KNOT_SIDES, knotOf } from './knot.ts'

const board = { left: 0, right: 1080, back: 0, front: 90 }
const knots = Array.from({ length: 600 }, (_, seed) => knotOf(board, seed)).flatMap((knot) => knot ?? [])

void test('about a third of the boards has a knot, and it lies inside of its board', () => {
  assert.ok(knots.length > 150 && knots.length < 260, String(knots.length))
  for (const { parts, place } of knots) {
    assert.ok(place.left >= 0 && place.right <= 1080 && place.back >= 0 && place.front <= 90)
    for (const { x, z } of parts.flat(2)) assert.ok(x > place.left && x < place.right && z > place.back && z < place.front, `${String(x)}, ${String(z)}`)
  }
})

void test('the knots differ in size, form, direction, and darkness', () => {
  const looks = knots.map(({ parts: [branch] }) => {
    const bark = branch.at(-1) ?? []
    const [middleX, middleZ] = [bark.reduce((sum, { x }) => sum + x, 0) / bark.length, bark.reduce((sum, { z }) => sum + z, 0) / bark.length]
    const far = bark.map(({ x, z }) => ({ way: Math.hypot(x - middleX, z - middleZ), angle: Math.atan2(z - middleZ, x - middleX) })).sort((a, b) => b.way - a.way)
    const [longest, shortest] = [far[0]?.way ?? 0, far.at(-1)?.way ?? 1]
    return { size: longest, form: longest / shortest, angle: Math.abs(Math.sin(far[0]?.angle ?? 0)), shade: branch[2]?.[0]?.shade ?? 1 }
  })
  for (const [key, ratio] of [['size', 5], ['form', 3], ['shade', 2]] as const) {
    const sorted = looks.map((look) => look[key]).sort((a, b) => a - b)
    assert.ok((sorted.at(-1) ?? 0) / (sorted[0] ?? 1) > ratio, key)
  }
  assert.ok(looks.some(({ angle }) => angle > 0.9) && looks.some(({ angle }) => angle < 0.2), 'Some lie along the board, and some across it.')
})

void test('the grain goes around a knot and is straight again at its end', () => {
  for (const { parts: [branch, around] } of knots) {
    const middle = branch[0]?.[0]?.z ?? 0
    for (const { x, z, grain, shade } of around.at(-1) ?? []) {
      assert.ok(Math.abs(shade - 1) < 1e-9)
      assert.ok(Math.abs(grain[0] - x) < 1e-6 && Math.abs(grain[1] - z) < 1e-6)
    }
    // Above and below the branch, a point shows a line of the grain that is closer to the middle of the board on both sides of the knot.
    const beside = (around[1] ?? []).filter(({ z }) => Math.abs(z - middle) > 1)
    const moved = beside.filter(({ z, grain }) => Math.abs(grain[1] - z) > 0.4)
    assert.ok(moved.length > beside.length / 2, `${String(moved.length)} of ${String(beside.length)}`)
  }
})

void test('two lines of the grain never cross', () => {
  for (const { parts: [, around] } of knots) {
    const columns = Array.from({ length: KNOT_SIDES }, (_, side) => around.map((ring) => ring[side]))
    const upper = columns.find((column) => Math.abs((column.at(-1)?.x ?? 0) - (column[0]?.x ?? 9)) < 6)
    if (!upper) continue
    const lines = upper.map((point) => Math.abs((point.grain[1]) - (upper.at(-1)?.z ?? 0)))
    assert.deepEqual(lines, [...lines].sort((a, b) => b - a))
  }
})
