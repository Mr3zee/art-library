import assert from 'node:assert/strict'
import { test } from 'node:test'
import { facingOut } from './facingOut.testing.ts'
import { aroundWheels, filmWay, handwriting, looseLoop, ROLLER, TOOTHED } from './filmWay.ts'

const near = (actual: number, expected: number, message: string) => { assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${String(actual)} instead of ${String(expected)}`) }

void test('the film goes tight around wheels, and touches each one', () => {
  const wheels = [{ x: 0, y: 0, radius: 10, turn: 'right' }, { x: 40, y: 5, radius: 6, turn: 'left' }, { x: 60, y: -30, radius: 8, turn: 'right' }] as const
  const way = aroundWheels(wheels)
  for (const { x, y, radius } of wheels) near(Math.min(...way.map((point) => Math.hypot(point.x - x, point.y - y))), radius, 'distance')
  way.slice(1).forEach((point, index) => {
    const before = way[index] ?? point
    const length = Math.hypot(point.x - before.x, point.y - before.y)
    if (length > 0.01) assert.ok(((point.x - before.x) * point.alongX + (point.y - before.y) * point.alongY) / length > 0.98, `corner at ${String(index)}`)
  })
})

void test('the film of the projector has no corner, and stays outside of its wheels', () => {
  const way = filmWay()
  way.slice(1).forEach((point, index) => {
    const before = way[index] ?? point
    assert.ok(before.alongX * point.alongX + before.alongY * point.alongY > 0.94, `corner at ${String(point.x)}, ${String(point.y)}`)
  })
  for (const [x, y, radius] of [...TOOTHED.places.map(([x, y]) => [x, y, TOOTHED.radius] as const), ...[...ROLLER.guides, ...ROLLER.pressers].map(([x, y]) => [x, y, ROLLER.radius] as const)]) {
    const least = Math.min(...way.map((point) => Math.hypot(point.x - x, point.y - y)))
    assert.ok(least > radius, `${String(least)} mm from the axis of the wheel at ${String(x)}, ${String(y)}`)
  }
})

void test('a loose loop goes on in the direction of its two ends', () => {
  const loop = looseLoop({ x: 0, y: 0, alongX: 1, alongY: 0 }, { x: 10, y: -10, alongX: 0, alongY: -1 }, [5, 5])
  assert.ok((loop[0]?.alongX ?? 0) > 0.9 && (loop.at(-1)?.alongY ?? 0) < -0.9)
})

void test('the handwriting lies on the rim and looks outward', () => {
  const line = handwriting([5, 3], { radius: 70, y: 8, from: -0.2 }, 1.2, 4)
  const position = line.getAttribute('position')
  for (let index = 0; index < position.count; index++) near(Math.hypot(position.getX(index), position.getZ(index)), 70, 'radius')
  assert.ok(facingOut(line) > 0.9, String(facingOut(line)))
})
