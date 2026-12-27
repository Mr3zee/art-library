import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutSheet } from './sheet.ts'
import type { Recorded, Still } from './shots.ts'

const still = (state: string, view: Still['view'], light: Still['light'], height = 900): Still => ({ state, view, light, file: '', width: 1600, height, zoom: null })
const motion = (stripHeight: number): Recorded => ({ motion: '', how: '', light: 'day', sheet: '', frames: [], strip: '', width: 960, height: 540, stripWidth: 2400, stripHeight, milliseconds: 0 })

void test('each picture has its own place, and the night is beside its day', () => {
  // The shooter takes all pictures by day first.
  const stills = [still('At rest', 'front', 'day'), still('At rest', 'side', 'day'), still('At rest', 'front', 'night'), still('At rest', 'side', 'night')]
  const { stills: places, strips, height } = layoutSheet({ stills, motions: [motion(500)] })
  assert.deepEqual(places.map(({ x, y }) => [x, y]), [[0, 0], [0, 916], [1616, 0], [1616, 916]])
  assert.deepEqual(strips.map(({ y }) => y), [1832])
  assert.equal(height, 2348)
})

void test('a very long sheet still fits into a WebP', () => {
  const stills = Array.from({ length: 20 }, (_, index) => still(String(index), 'front', 'day', 1300))
  const { width, height, stills: places } = layoutSheet({ stills, motions: [] })
  assert.ok(height <= 16_383, String(height))
  assert.ok(places.every((place) => place.x + place.width <= width && place.y + place.height <= height))
})
