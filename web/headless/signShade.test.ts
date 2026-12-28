import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Object3D } from 'three'
import { createRenderer } from './fakeBrowser.ts'

const { Engine } = await import('../src/world/Engine.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
interface Turning { board: Object3D; rest: { x: number; z: number }; near: { jump: (value: number) => void }; shade: Object3D & { material: { uniforms: { uStrength: { value: number } } } } }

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
