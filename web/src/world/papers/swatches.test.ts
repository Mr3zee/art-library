import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layOutRolls, layOutStrips, shareOfStrip } from './swatches.ts'

const area = { left: 4, top: 10, width: 100, height: 150 }

void test('all rolls are inside of their card, and none covers another one', () => {
  for (let count = 1; count <= 27; count++) {
    const cells = layOutRolls(count, area, 15)
    assert.equal(cells.length, count)
    for (const { left, top, width, height } of cells) {
      assert.ok(left >= 3.99 && top >= 9.99 && left + width <= 104.01 && top + height <= 160.01, String(count))
    }
    assert.equal(new Set(cells.map(({ left, top }) => `${left.toFixed(2)} ${top.toFixed(2)}`)).size, count)
    assert.ok(cells.every(({ height }) => height > 7))
  }
})

void test('a short list shows all its rows, and a long one scrolls by whole rows', () => {
  for (let count = 1; count <= 25; count++) {
    const list = layOutStrips(count, area, 14, 9)
    assert.ok(list.row >= 12 && list.row <= 17, String(count))
    assert.ok(list.area.height <= area.height - (list.isLong ? 9 : 0) + 0.001)
    assert.ok(Math.abs(list.visible * list.row - list.area.height) < 0.001)
    assert.equal(list.visible < count, list.isLong)
  }
})

void test('a strip is complete in the visible part and gone outside of it', () => {
  const list = layOutStrips(25, area, 14, 9)
  assert.equal(shareOfStrip(list, 0, 0), 1)
  assert.equal(shareOfStrip(list, list.visible - 1, 0), 1)
  assert.equal(shareOfStrip(list, list.visible, 0), 0)
  assert.equal(shareOfStrip(list, 0, list.row), 0)
})
