import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, type BufferAttribute } from 'three'
import { CUP_FLAT, trolleyCup } from './trolleyCup.ts'

void test('a cup is flat only on the side of the things', () => {
  for (const up of [1, -1] as const) {
    for (const inward of [1, -1] as const) {
      const { min, max } = new Box3().setFromBufferAttribute(trolleyCup(up, inward).getAttribute('position') as BufferAttribute)
      const [inner, outer] = inward === 1 ? [max.x, -min.x] : [-min.x, max.x]
      assert.ok(Math.abs(inner - CUP_FLAT) < 1e-4, String(inner))
      assert.ok(outer >= 7.9 && max.z >= 7.9 && -min.z >= 7.9)
    }
  }
})
