import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, type BufferAttribute } from 'three'
import design from '../../../design/warm-study.design.json' with { type: 'json' }
import { trolleyCup } from './trolleyCup.ts'

/** The post stands in the middle of its place, and the things begin where this place ends. */
const WAY = design.tokens['size.cart-post'] / 2

void test('there is air between a cup and the things that go past it, and its other sides are round', () => {
  for (const up of [1, -1] as const) {
    for (const inward of [1, -1] as const) {
      const { min, max } = new Box3().setFromBufferAttribute(trolleyCup(up, inward, WAY).getAttribute('position') as BufferAttribute)
      const [inner, outer] = inward === 1 ? [max.x, -min.x] : [-min.x, max.x]
      assert.ok(WAY - inner > 0.25, `The air is ${String(WAY - inner)} mm.`)
      assert.ok(outer >= 7.9 && max.z >= 7.9 && -min.z >= 7.9)
    }
  }
})
