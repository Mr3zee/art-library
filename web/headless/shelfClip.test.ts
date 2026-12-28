import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, type Object3D } from 'three'
import { createFilmRoom, createHeadlessRoom } from './HeadlessRoom.ts'

const { reachOf } = await import('../src/world/picture/reach.ts')
const { ShelfInstances } = await import('../src/world/objects/ShelfInstances.ts')

// The opening of the shelves cuts a thing with a material of the shelves. The hand takes a label off its board, so `ShelfInstances` knows when a thing is in front.
for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) {
  void test(`the opening of the shelves cuts no object that isn't on the boards, in the room of the ${name}`, async () => {
    const room = await createRoom(20)
    await room.rest()
    const cut: string[] = []
    let onBoards = 0
    for (const [object, body] of Object.entries(room.engine.objects) as [string, { group: Object3D; area?: string }][]) {
      body.group.traverse((each) => {
        if (!(each instanceof Mesh)) return
        const { material } = each as Mesh
        if (![material].flat().some((one) => reachOf(one)?.range)) return
        if (each instanceof ShelfInstances) onBoards++
        else if (!body.area) cut.push(object)
      })
    }
    assert.ok(onBoards > 1, 'The labels and the doors are on the boards.')
    assert.deepEqual(cut, [])
    await room.close()
  })
}
