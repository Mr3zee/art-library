import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeWords } from './wordPlaces.ts'

const edgesOf = (widths: number[], { places, scale }: ReturnType<typeof placeWords>) => places.map((place, index) => [place - ((widths[index] ?? 0) * scale) / 2, place + ((widths[index] ?? 0) * scale) / 2] as const)

void test('words with enough space stay at their places', () => {
  assert.deepEqual(placeWords([{ width: 20, x: 21 }, { width: 53, x: 76 }, { width: 25, x: 131 }], 150, 4), { places: [21, 76, 131], scale: 1 })
})

void test('long words never touch, and never leave the line', () => {
  for (const widths of [[40, 70, 30], [90, 20, 20], [10, 20, 100], [80, 80, 80], [1, 200, 1]]) {
    const edges = edgesOf(widths, placeWords(widths.map((width, index) => ({ width, x: 21 + index * 55 })), 150, 4))
    assert.ok((edges[0]?.[0] ?? -1) >= -1e-9 && (edges[2]?.[1] ?? 999) <= 150 + 1e-9, String(widths))
    for (const index of [1, 2]) assert.ok((edges[index]?.[0] ?? 0) - (edges[index - 1]?.[1] ?? 0) >= 4 - 1e-9, String(widths))
  }
})
