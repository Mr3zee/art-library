import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Object3D } from 'three'
import { createRenderer } from './fakeBrowser.ts'

const { Vector3 } = await import('three')
const { buildSignShade, PIN, RINGS } = await import('../src/world/objects/WaySigns.ts')

const { Engine } = await import('../src/world/Engine.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
interface Turning { wires: Object3D; board: Object3D; rest: { x: number; z: number }; near: { jump: (value: number) => void }; shade: Object3D & { material: { uniforms: { uStrength: { value: number } } } } }

for (const { id, load } of ROOMS) {
  const { room: description } = await load()
  void test(`the shadow of a way sign in the room "${id}" gets paler and wider with its distance from the wall, and it comes back`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    engine.setRow(['a', id, 'b'])
    const { signs, step } = engine.objects.waySign as unknown as { signs: Turning[]; step: (seconds: number) => boolean }
    const full = (engine.materials.shade.uniforms['uStrength'] as { value: number }).value
    assert.ok(full > 0)
    for (const [index, sign] of signs.entries()) {
      const other = signs[1 - index]
      const at = (near: number) => {
        sign.near.jump(near)
        step(0)
        const { shade, board, rest } = sign
        assert.equal(shade.position.x, board.position.x, 'The shadow is behind the sign.')
        return { distance: board.position.z - rest.z, strength: shade.visible ? shade.material.uniforms.uStrength.value : 0, width: shade.scale.x }
      }
      const moments = [0, 0.1, 0.25, 0.5, 0.75, 0.9].map(at)
      assert.deepEqual(moments[0], { distance: 0, strength: full, width: 1 }, 'At rest, it is as dark as before.')
      for (const [place, moment] of moments.entries()) {
        const before = moments[place - 1]
        if (!before) continue
        assert.ok(moment.distance > before.distance && moment.strength < before.strength && moment.width > before.width, `At ${String(moment.distance)} mm from the wall, it isn't paler and wider than before.`)
      }
      // The spring goes a little too far before it comes to rest.
      for (const near of [1, 1.04]) assert.equal(at(near).strength, 0, 'The sign is in front of the reader, and something dark is left on the wall.')
      assert.equal(other?.shade.material.uniforms.uStrength.value, full, 'The other sign hangs on the wall, and its shadow changed too.')
      assert.deepEqual([0.5, 0].map(at), [moments[3], moments[0]], 'It comes back with the sign.')
    }
    engine.dispose()
  })
}

for (const { id, load } of ROOMS) {
  const { room: description } = await load()
  void test(`a way sign in the room "${id}" never leaves the rings of its wires while it turns`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    engine.setRow(['a', id, 'b'])
    const { signs, step } = engine.objects.waySign as unknown as { signs: Turning[]; step: (seconds: number) => boolean }
    assert.equal(signs.length, 2)
    for (const { near, board, wires } of signs) {
      // The spring goes a little too far before it comes to rest.
      for (let share = 0; share <= 1.04; share += 0.02) {
        near.jump(share)
        step(0)
        board.updateWorldMatrix(true, false)
        wires.updateWorldMatrix(true, false)
        for (const ring of RINGS) {
          const [pin, middle] = [board, wires].map((part) => part.localToWorld(new Vector3(ring, 0, PIN.z)))
          assert.ok(pin && middle && pin.distanceTo(middle) < 0.01, `At ${share.toFixed(2)} of the motion, the pin isn't in its ring.`)
        }
      }
      near.jump(1)
      step(0)
      assert.ok(Math.abs(board.rotation.x - Math.PI) < 1e-6 && wires.rotation.x === 0, 'The sign turned, and the wires still go up.')
    }
    engine.dispose()
  })
}

void test('the shadow of a way sign on the wall gets soft over the same width at each edge', () => {
  const shade = buildSignShade()
  const [place, uv] = [shade.getAttribute('position'), shade.getAttribute('uv')]
  /** The way from the edge to the full strength, in millimeters. The material needs these parts of the patch for it. */
  const ramp = (axis: 0 | 1, full: number) => {
    const steps = Array.from({ length: place.count }, (_, index) => [uv.getComponent(index, axis), place.getComponent(index, axis)] as const).toSorted(([a], [b]) => a - b)
    const at = (share: number) => steps.find(([value]) => Math.abs(value - share) < 1e-6)?.[1] ?? NaN
    return [at(full) - at(0), at(1) - at(1 - full)]
  }
  const ways = [...ramp(0, 0.09), ...ramp(1, 0.07)]
  assert.ok(ways.every((way) => Math.abs(way - (ways[0] ?? 0)) < 0.01 && way >= 12), `The soft edges are ${ways.map((way) => way.toFixed(1)).join(', ')} mm wide.`)
})
