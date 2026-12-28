import assert from 'node:assert/strict'
import { test } from 'node:test'
import { joinSheets, layoutSheet } from './sheet.ts'
import type { Still } from './shots.ts'

const still = (state: string, view: Still['view'], light: Still['light'], height = 900): Still => ({ state, view, light, file: '', width: 1600, height, zoom: null, look: '', mask: null })

void test('each picture has its own place, and the night is beside its day', () => {
  // The shooter takes all pictures by day first.
  const stills = [still('At rest', 'front', 'day'), still('At rest', 'side', 'day'), still('At rest', 'front', 'night'), still('At rest', 'side', 'night')]
  const { stills: places, height } = layoutSheet(stills)
  assert.deepEqual(places.map(({ x, y }) => [x, y]), [[0, 0], [0, 928], [1616, 0], [1616, 928]])
  assert.equal(height, 1856)
})

void test('a very long sheet still fits into a WebP', () => {
  const stills = Array.from({ length: 20 }, (_, index) => still(String(index), 'front', 'day', 1300))
  const { width, height, stills: places } = layoutSheet(stills)
  assert.ok(height <= 16_383, String(height))
  assert.ok(places.every((place) => place.x + place.width <= width && place.y + place.height <= height))
})

void test('small sheets beside each other share a file, and none lies on another one', () => {
  const sheets = [3000, 2800, 3000, 9000, 1, 2000].map((height, index) => ({ width: 1600 + index, height }))
  const files = joinSheets(sheets)
  assert.deepEqual(files.map(({ parts }) => parts.map(({ sheet }) => sheets.indexOf(sheet))), [[0, 1], [2], [3], [4, 5]], 'The order of the page stays.')
  for (const { width, height, parts } of files) {
    for (const [index, { sheet, top }] of parts.entries()) {
      assert.ok(top + sheet.height <= (parts[index + 1]?.top ?? height), 'The next sheet starts below it.')
      assert.ok(sheet.width <= width)
    }
    assert.ok(parts.length === 1 || height <= 8000, 'A phone has little memory.')
  }
})

void test('an element with motions only has a sheet too', () => {
  assert.deepEqual(layoutSheet([]), { width: 1, height: 1, stills: [] })
})
