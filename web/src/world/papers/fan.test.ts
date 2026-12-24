import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FAN, planFan } from './fan.ts'

void test('the labels, the ring, and the words fit into each window without a cover', () => {
  for (const [width, height] of [[1440, 900], [1150, 650], [1000, 420], [390, 844], [844, 390], [320, 568]] as const) {
    for (let count = 1; count <= 10; count++) {
      const { rect, label, cells, tag } = planFan(count, { width, height }, 270, 14, width * 0.8)
      const name = `${String(count)} in ${String(width)}x${String(height)}`
      assert.ok(rect.left >= 13.9 && rect.top >= 13.9 && rect.left + rect.width <= width - 13.9 && rect.top + rect.height <= height - 13.9, name)
      assert.ok(label.height >= FAN.leastRow - FAN.slit - 0.01, name)
      assert.equal(cells.length, count, name)
      cells.forEach((cell, index) => {
        assert.ok(cell.left >= 0 && cell.left + label.width <= rect.width + 0.01 && cell.top >= FAN.ring && cell.top + label.height + FAN.sag <= tag.top, name)
        for (const other of cells.slice(index + 1)) {
          assert.ok(Math.abs(cell.top - other.top) >= label.height || Math.abs(cell.left - other.left) >= label.width, name)
        }
      })
    }
  }
})
