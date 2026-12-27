import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3 } from 'three'
import { facingOut } from './facingOut.testing.ts'
import { HOOK, hookStrip, liftOf, receiverBody, ROCK, rockAfter } from './phoneForm.ts'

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

void test('the ring starts and ends at rest, and everyone sees it', () => {
  for (const seconds of [-1, 0, ROCK.seconds, ROCK.seconds + 1]) assert.equal(rockAfter(seconds), 0)
  const highest = Math.max(...Array.from({ length: 200 }, (_, step) => liftOf(rockAfter((step / 200) * ROCK.seconds)) * 2))
  assert.ok(highest > 2.5, `Nobody sees a move of ${String(highest)} mm.`)
})

void test('one end of the receiver lies in its hook at each angle', () => {
  for (const angle of [-0.07, -0.02, 0, 0.03, 0.07]) near(Math.min(...[1, -1].map((side) => liftOf(angle) + Math.sin(angle) * HOOK.x * side)), 0, 'the lower end')
})

void test('the ring begins and stops without a jump', () => {
  // The first frame of 50 ms, and the last one of the screen, at the end of the receiver.
  const start = Math.max(...Array.from({ length: 11 }, (_, step) => Math.abs(rockAfter(step * 0.005)))) * 60
  const largest = Math.max(...Array.from({ length: 200 }, (_, step) => Math.abs(rockAfter((step / 200) * ROCK.seconds)))) * 60
  assert.ok(start < largest * 0.25, `${String(start)} of ${String(largest)} mm`)
  assert.ok(Math.abs(rockAfter(ROCK.seconds - 1 / 60)) * 60 < 0.02)
})
