import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Euler, Vector3 } from 'three'
import './fakeBrowser.ts'

const { HANG, holdKey } = await import('../src/world/keeper/holdKey.ts')
const { buildKey, KEY } = await import('../src/world/keeper/keyForm.ts')

const position = buildKey().getAttribute('position')
const corners = Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))

void test('the key is 60 mm long, and all its metal is in the given sizes', () => {
  const ends = corners.map(({ x }) => x)
  assert.ok(Math.abs(Math.max(...ends) - Math.min(...ends) - KEY.length) < 0.3)
  assert.ok(Math.max(...corners.map(({ y }) => Math.abs(y))) <= KEY.bowHalf)
  assert.ok(Math.max(...corners.map(({ z }) => Math.abs(z))) <= KEY.thickHalf + 0.01)
  // The bit doesn't touch the desk top.
  assert.ok(Math.min(...corners.map(({ y }) => y)) + HANG.y > 0)
})

void test('the hand turns the key by a quarter, and the metal never goes into the tag', () => {
  assert.ok(Math.abs(holdKey(1).turn) === Math.PI / 2 && holdKey(0).turn === 0)
  for (let lift = 0; lift <= 1; lift += 0.02) {
    const { away, turn } = holdKey(lift)
    const nearest = Math.min(...corners.map((corner) => corner.clone().applyEuler(new Euler(turn, 0, 0)).z))
    assert.ok(nearest + away > 0.2, `At ${lift.toFixed(2)}, the key is ${(nearest + away).toFixed(2)} mm in front of the paper.`)
  }
})
