import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3 } from 'three'
import { facingOut } from './facingOut.testing.ts'
import { THREAD, weave } from './weave.ts'

void test('the weave shows one piece of a thread at each crossing, and all of them look to the reader', () => {
  const cloth = weave(6, 5)
  assert.equal(cloth.getIndex()?.count, 6 * 5 * 2 * 3 * 6)
  assert.equal(facingOut(cloth), 1)
  const { max } = new Box3().setFromBufferAttribute(cloth.getAttribute('position') as never)
  assert.ok(max.x < 7 * THREAD.warp && max.y < 6 * THREAD.weft)
})
