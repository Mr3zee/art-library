import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3 } from 'three'
import { facingOut } from './facingOut.testing.ts'
import { HOOK, hookStrip, receiverBody, ROCK, rockAfter } from './phoneForm.ts'

const near = (actual: number, expected: number, message: string) => { assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${String(actual)} instead of ${String(expected)}`) }

void test('the receiver is one body from ear piece to ear piece, and both halves are equal', () => {
  const body = receiverBody()
  const { min, max } = new Box3().setFromBufferAttribute(body.getAttribute('position') as never)
  near(max.x, -min.x, 'half width')
  assert.ok(max.x > 58 && max.x < 63, String(max.x))
  assert.equal(facingOut(body), 1)
})

void test('a hook touches the handle from below and never goes into it', () => {
  const strip = hookStrip(20)
  const position = strip.getAttribute('position')
  const radius = HOOK.y - HOOK.low
  let least = Infinity
  // The origin of a hook is the middle of the handle, which goes along Z here.
  for (let index = 0; index < position.count; index++) least = Math.min(least, Math.hypot(position.getX(index), position.getY(index)))
  assert.ok(least >= radius && least < radius + 0.3, `${String(least)} and ${String(radius)}`)
})

void test('the ring starts and ends at rest, and one end of the receiver always lies in its hook', () => {
  for (const seconds of [-1, 0, ROCK.seconds, ROCK.seconds + 1]) assert.equal(rockAfter(seconds).lift, 0)
  let most = 0
  for (let step = 1; step < 200; step++) {
    const { angle, lift } = rockAfter((step / 200) * ROCK.seconds)
    const lower = lift - Math.abs(Math.sin(angle)) * HOOK.x
    near(lower, 0, 'the lower end')
    most = Math.max(most, lift * 2)
  }
  assert.ok(most > 2.5, `Nobody sees a move of ${String(most)} mm.`)
})

void test('the receiver comes to rest in its first place without a last jump', () => {
  const last = rockAfter(ROCK.seconds - 1 / 60)
  // At the end of the receiver, this is less than a hundredth of a millimeter.
  assert.ok(Math.abs(last.angle) * 60 < 0.01, String(last.angle))
  assert.deepEqual([rockAfter(ROCK.seconds).angle, rockAfter(ROCK.seconds).lift], [0, 0])
})
