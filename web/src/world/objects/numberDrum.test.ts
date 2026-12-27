import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NumberDrum } from './numberDrum.ts'

const FORM = { x: 0, y: 5, z: -10, radius: 14, half: 0.7 }
const rectOf = (number: number) => [number, 0, 1, 1] as const
const values = (drum: NumberDrum, name: string, item: number) => {
  const attribute = drum.geometry.getAttribute(name)
  return Array.from({ length: attribute.count }, (_, index) => attribute.getComponent(index, item))
}

void test('at rest, one number fills the window and the next one has no height', () => {
  const drum = new NumberDrum(FORM, 36)
  drum.turn(3, rectOf)
  const [y, picture, share] = [values(drum, 'position', 1), values(drum, 'pictureRect', 0), values(drum, 'uv', 1)]
  const shown = y.filter((_, index) => picture[index] === 3)
  assert.ok(Math.abs(Math.max(...shown) - Math.min(...shown) - 2 * FORM.radius * Math.sin(FORM.half)) < 1e-4)
  const next = y.filter((_, index) => picture[index] === 4)
  assert.ok(Math.max(...next) - Math.min(...next) < 1e-4)
  assert.deepEqual([Math.min(...share), Math.max(...share)], [0, 1])
})

void test('on the way, the next number comes from below, and nothing stands out of the window', () => {
  const drum = new NumberDrum(FORM, 36)
  drum.turn(3.25, rectOf)
  const [y, picture] = [values(drum, 'position', 1), values(drum, 'pictureRect', 0)]
  const [old, next] = [3, 4].map((number) => y.filter((_, index) => picture[index] === number)) as [number[], number[]]
  assert.ok(Math.abs(Math.min(...old) - Math.max(...next)) < 1e-4, 'the two papers touch')
  assert.ok(Math.max(...next) < FORM.y)
  const edge = FORM.radius * Math.sin(FORM.half) + 1e-4
  for (const each of y) assert.ok(Math.abs(each - FORM.y) <= edge)
})

void test('a small step of the shelves is a small step of the numbers', () => {
  const drum = new NumberDrum(FORM, 36)
  let last: number | null = null
  for (let place = 0; place < 2; place += 0.01) {
    drum.turn(place, rectOf)
    const [y, picture] = [values(drum, 'position', 1), values(drum, 'pictureRect', 0)]
    const low = Math.min(...y.filter((_, index) => picture[index] === 1))
    if (last !== null && place > 0.02 && place < 1.98 && low > FORM.y - 8.9 && last > FORM.y - 8.9) assert.ok(Math.abs(low - last) < 0.4, String(place))
    last = low
  }
})
