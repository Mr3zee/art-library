import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Euler, Vector3, type BufferGeometry } from 'three'
import './fakeBrowser.ts'

const { BOARD, buildFelt, buildFittings, buildFrame, buildString, buildTag, HANG, HOOK, TAG } = await import('../src/world/keeper/boardForm.ts')
const { holdKey } = await import('../src/world/keeper/holdKey.ts')
const { buildKey, KEY } = await import('../src/world/keeper/keyForm.ts')

const cornersOf = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}
const key = cornersOf(buildKey())
const fittings = cornersOf(buildFittings())
/** The metal of the key in the frame of the board. */
const keyAt = (lift: number) => {
  const { up, z, turn } = holdKey(lift)
  return key.map((corner) => corner.clone().applyEuler(new Euler(0, turn, 0)).add(new Vector3(HANG.x, HANG.y + up, z)))
}
const TIP = HOOK.tip.z + HOOK.tip.radius

void test('the key is 60 mm long, and all its metal is in the given sizes', () => {
  const ends = key.map(({ y }) => y)
  assert.ok(Math.abs(Math.max(...ends) - Math.min(...ends) - KEY.length) < 0.1)
  assert.ok(Math.max(...key.map(({ x }) => Math.abs(x))) <= KEY.bowHalf)
  assert.ok(Math.max(...key.map(({ z }) => Math.abs(z))) <= KEY.thickHalf)
})

void test('the ring of the bow lies on the arm of the hook, so the hook carries the key', () => {
  const inner = HANG.y + KEY.ring.y + KEY.ring.hole
  assert.ok(Math.abs(inner - (HOOK.y + HOOK.arm)) < 0.01)
  // The tip of the hook is in front of the ring and higher than its wire, so the ring can't slide off.
  assert.ok(HOOK.tip.y + HOOK.tip.radius > HOOK.arm + 1)
})

void test('the ring never goes through the hook, on each part of the way off', () => {
  const arm = fittings.filter(({ x, y, z }) => Math.abs(x - HOOK.x) < 1.2 && Math.abs(y - HOOK.y) < 3 && z > 1.2)
  assert.ok(arm.length > 100)
  for (let lift = 0; lift <= 1.0001; lift += 0.01) {
    const { up, z, turn } = holdKey(lift)
    // The distance of each point of the hook from the wire of the ring, in the frame of the key.
    const wire = KEY.length / 2 - KEY.ring.y - KEY.ring.hole
    for (const point of arm) {
      const own = point.clone().sub(new Vector3(HANG.x, HANG.y + up, z)).applyEuler(new Euler(0, -turn, 0))
      const fromWire = Math.hypot(Math.hypot(own.x, own.y - KEY.ring.y) - KEY.ring.hole - wire / 2, own.z)
      assert.ok(fromWire > wire / 2 - 0.12, `At ${lift.toFixed(2)}, the hook is ${(wire / 2 - fromWire).toFixed(2)} mm in the ring.`)
    }
  }
})

void test('the key turns only in front of the hook, and it never goes into the felt, the frame, or the tag', () => {
  assert.equal(holdKey(0).turn, 0)
  assert.equal(holdKey(1).turn, Math.PI / 2)
  const [left, right] = [-BOARD.width / 2 + BOARD.rim, TAG.x - TAG.width / 2]
  for (let lift = 0; lift <= 1.0001; lift += 0.02) {
    const metal = keyAt(lift)
    assert.ok(Math.min(...metal.map(({ z }) => z)) > 0, `At ${lift.toFixed(2)}, the key is in the felt.`)
    const isBeside = metal.every(({ x, y }) => x > left && x < right && y > BOARD.rim)
    assert.ok(isBeside || Math.min(...metal.map(({ z }) => z)) > BOARD.proud, `At ${lift.toFixed(2)}, the key is in the frame or in the tag.`)
    if (holdKey(lift).turn > 0.6) assert.ok(Math.min(...metal.map(({ z }) => z)) > TIP, `At ${lift.toFixed(2)}, the key turns against the hook.`)
  }
})

void test('the flat board with the key goes through the card slot', () => {
  const parts = [buildFrame(), buildFelt(), buildString(), buildTag()].flatMap(cornersOf)
  const front = Math.max(...[...parts, ...fittings, ...keyAt(0)].map(({ z }) => z))
  const depth = front + BOARD.back + BOARD.strut
  assert.ok(depth <= 9, `The board is ${depth.toFixed(2)} mm deep.`)
  assert.ok(Math.max(...parts.map(({ y }) => y)) <= BOARD.height + 0.01)
})
