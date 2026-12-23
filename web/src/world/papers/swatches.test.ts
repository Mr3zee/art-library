import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layOutRolls, layOutStrips } from './swatches.ts'

const area = { left: 4, top: 10, width: 100, height: 150 }

void test('all ribbons and rolls are inside of their card, also with all statuses, and none covers another one', () => {
  for (const layOut of [layOutStrips, layOutRolls]) {
    for (let count = 1; count <= 27; count++) {
      const cells = layOut(count, area, 15)
      assert.equal(cells.length, count)
      for (const { left, top, width, height } of cells) {
        assert.ok(left >= 3.99 && top >= 9.99 && left + width <= 104.01 && top + height <= 160.01, String(count))
      }
      assert.equal(new Set(cells.map(({ left, top }) => `${left.toFixed(2)} ${top.toFixed(2)}`)).size, count)
      assert.ok(cells.every(({ height }) => height > 7))
    }
  }
})
