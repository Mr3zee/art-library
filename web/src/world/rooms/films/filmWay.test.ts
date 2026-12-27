import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { facingOut } from './facingOut.testing.ts'
import { aroundWheels, filmStrip, filmWay, looseLoop, ribbonOnRim, ROLLER, STRIP, TOOTHED } from './filmWay.ts'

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

void test('the film has one open hole for each picture, and its pictures are lighter than its edges', () => {
  const long = STRIP.pitch * 10
  const strip = filmStrip([{ x: 0, y: 0, alongX: 1, alongY: 0 }, { x: long, y: 0, alongX: 1, alongY: 0 }])
  assert.equal(facingOut(strip), 1)
  const [position, normal, shade, index] = [strip.getAttribute('position'), strip.getAttribute('normal'), strip.getAttribute('shade'), strip.getIndex()]
  let [front, pictures] = [0, 0]
  for (let first = 0; first < (index?.count ?? 0); first += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => new Vector3().fromBufferAttribute(position, index?.getX(first + each) ?? 0)) as [Vector3, Vector3, Vector3]
    const area = b.sub(a).cross(c.sub(a)).length() / 2
    if (normal.getY(index?.getX(first) ?? 0) < 0.9) continue
    front += area
    if (shade.getX(index?.getX(first) ?? 0) > 1) pictures += area
  }
  near(front, long * 2 * STRIP.edge - 10 * STRIP.hole * (STRIP.holeTo - STRIP.holeFrom), 'the film without its holes')
  near(pictures, 10 * (STRIP.pitch - STRIP.hole) * (STRIP.frameTo - STRIP.frameFrom), 'the pictures')
})

void test('a stroke of a pen lies on the rim of a can and looks outward', () => {
  const line = ribbonOnRim([[0, 6], [3, 10], [3, 6], [30, 6]], { radius: 70, from: -0.2 }, 0.6, 6)
  const position = line.getAttribute('position')
  for (let index = 0; index < position.count; index++) near(Math.hypot(position.getX(index), position.getZ(index)), 70, 'radius')
  assert.equal(facingOut(line), 1)
})
