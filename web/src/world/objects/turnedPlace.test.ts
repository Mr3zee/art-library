import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LAMP, LENS } from '../room.ts'
import { turnedPlace } from './turnedPlace.ts'

const [WIDTH, HEIGHT, HALF, Z] = [1505, 794, 94, -184]
const EYE = { x: WIDTH / 2, z: HEIGHT / 2 / LENS }

void test('the lamp hides no part of the turned sign, wherever it hangs and wherever the reader stands', () => {
  let moved = 0
  for (const [side, rest] of [['left', 54], ['right', 1504]] as const) {
    for (let lamp = 0; lamp <= WIDTH; lamp += 5) {
      const x = turnedPlace({ width: WIDTH, height: HEIGHT, lamp: { x: lamp, top: HEIGHT + 150, rim: HEIGHT - 40 } }, side, rest, HALF, Z, EYE)
      if (Math.abs(x - rest) > (side === 'left' ? 34.5 : HALF)) moved++
      assert.ok(side === 'left' ? x > rest : x < rest, `The ${side} sign goes away from the room.`)
      const distance = HEIGHT / 2 / LENS
      for (let step = 0; step <= 10; step++) {
        const eye = WIDTH / 2 + ((lamp - WIDTH / 2) * step) / 10
        const [from, to] = [lamp - LAMP.radius, lamp + LAMP.radius].map((edge) => eye + ((edge - eye) * (distance - Z)) / (distance - LAMP.z)) as [number, number]
        assert.ok(x + HALF < from || x - HALF > to, `With the lamp at ${String(lamp)}, the ${side} sign at ${String(Math.round(x))} is behind it for a reader at ${String(Math.round(eye))}.`)
      }
    }
  }
  assert.ok(moved > 20, 'The lamp never was in the way, so this test checks nothing.')
})

void test('without a lamp in front of it, the turned sign stays near its wires', () => {
  const room = { width: WIDTH, height: HEIGHT, lamp: { x: WIDTH / 2, top: HEIGHT + 150, rim: HEIGHT - 40 } }
  assert.equal(turnedPlace(room, 'left', 54, HALF, Z, EYE), 88)
  assert.equal(turnedPlace(room, 'right', 1504, HALF, Z, EYE), WIDTH - HALF)
})

void test('a thing beside the left sign hides no part of it from the eye, and moves only this sign', () => {
  const room = { width: WIDTH, height: HEIGHT, lamp: { x: WIDTH - 200, top: HEIGHT + 150, rim: HEIGHT - 40 }, besideSign: { x: 169, z: -40 } }
  for (const eye of [{ x: 261, z: 4035 }, { x: 770, z: 2836 }]) {
    const end = turnedPlace(room, 'left', 54, HALF, Z, eye) + HALF
    const seen = eye.x + ((end - eye.x) * (eye.z - room.besideSign.z)) / (eye.z - Z)
    assert.ok(seen < room.besideSign.x && seen > room.besideSign.x - 5, `The end of the sign is at ${String(seen)}.`)
    assert.equal(turnedPlace(room, 'right', 1504, HALF, Z, eye), turnedPlace({ width: WIDTH, height: HEIGHT, lamp: room.lamp }, 'right', 1504, HALF, Z, eye))
  }
})
