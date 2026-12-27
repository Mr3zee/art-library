import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { CARD, createCard } from './cardGeometry.ts'

const SIZE = { width: 128, height: 182 }

void test('the card is closed: each face looks away from its middle, and nothing is outside of its size', () => {
  const geometry = createCard(SIZE)
  const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()]
  assert.ok(index)
  const middle = new Vector3(SIZE.width / 2, SIZE.height / 2, -CARD.thick / 2)
  for (let each = 0; each < index.count; each += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => new Vector3().fromBufferAttribute(position, index.getX(each + corner))) as [Vector3, Vector3, Vector3]
    assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().sub(middle)) > 0, `triangle ${String(each / 3)}`)
    for (const { x, y, z } of [a, b, c]) assert.ok(x > -1e-4 && x < SIZE.width + 1e-4 && y > -1e-4 && y < SIZE.height + 1e-4 && z < 1e-6 && z > -CARD.thick - 1e-4)
  }
})

void test('only the front of the card has the text', () => {
  const geometry = createCard(SIZE)
  const [position, normal, spread] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('spread')]
  for (let point = 0; point < position.count; point++) {
    const isFront = normal.getZ(point) > 0.5
    assert.ok(isFront ? Math.abs(spread.getY(point) - (SIZE.height - position.getY(point))) < 1e-3 : spread.getY(point) < -SIZE.height)
  }
})
