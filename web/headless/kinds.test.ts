import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

const { createCanRoom } = await import('../scale/cans/canRoom.ts')
const { CAN } = await import('../scale/cans/canShape.ts')

type Cans = ReturnType<typeof createCanRoom>

/** A room with cans. It is ready when nothing moves. */
async function createRoom() {
  let cans: Cans | undefined
  const room = await createHeadlessRoom(0, 0, (first) => (cans = createCanRoom(first)).description)
  assert.ok(cans)
  await room.rest()
  const { put } = cans
  return { room, put: (changes: Parameters<Cans['put']>[1]) => { put(room.engine, changes) } }
}

const seen = ({ engine }: HeadlessRoom) => engine.field.visible
const one = (room: HeadlessRoom, itemId: string) => {
  const found = seen(room).find(({ place }) => place.book.itemId === itemId)
  assert.ok(found, itemId)
  return found
}
/** The IDs of the cans on the first visible board that isn't empty, from the left to the right. */
function rowOf(room: HeadlessRoom): string[] {
  const all = seen(room).filter(({ place: { area, x }, mode }) => area === 'bookcase' && mode === 'shelf' && x < (room.engine.room.bays[0]?.right ?? 0))
  const board = Math.min(...all.map(({ place }) => place.board))
  return all.filter(({ place }) => place.board === board).sort((a, b) => a.pose.x - b.pose.x).map(({ place }) => place.book.itemId)
}
/** Runs a change with the check of the collisions. @returns the things that passed through each other */
async function collisionsOf(room: HeadlessRoom, act: () => Promise<void> | void): Promise<string[]> {
  const check = room.watch()
  await act()
  assert.notEqual(await room.rest(), Infinity, 'The room never comes to rest.')
  return check.stop().collisions.map(({ first, second, depth, phases }) => `${first} | ${second}: ${depth.toFixed(1)} mm, ${phases}`)
}

void test('cans stand in a groove, lie in a stack that keeps its order, and show their fronts', async () => {
  const { room, put } = await createRoom()
  const ids = rowOf(room)
  assert.ok(ids.length >= 8, String(ids.length))
  const [a = '', b = '', c = '', d = '', e = '', f = ''] = ids
  assert.deepEqual(await collisionsOf(room, () => { put({ [e]: { position: 'face-out' } }) }), [])
  const front = one(room, e)
  assert.ok(Math.abs(front.pose.yaw + Math.PI / 2) < 1e-6)
  const { left, right } = room.engine.field.spaceOf(front.place)
  assert.equal(Math.round(right - left), 190)
  for (const { place, front: other, mode } of seen(room)) {
    if (place.book.itemId === e || mode !== 'shelf' || place.area !== 'bookcase' || place.board !== front.place.board) continue
    assert.ok(other.right <= left + 0.5 || other.left >= right - 0.5, 'Nothing is beside or behind the can that shows its front.')
  }
  assert.deepEqual(await collisionsOf(room, () => { put({ [a]: { position: 'lying', stack: 's' }, [b]: { position: 'lying', stack: 's' }, [c]: { position: 'lying', stack: 's' } }) }), [])
  const heights = () => [a, b, c].map((id) => Math.round(one(room, id).pose.y - room.engine.field.floorOf(one(room, id).place)))
  assert.deepEqual(heights(), [3, 3 + CAN.thickness, 3 + 2 * CAN.thickness])
  // Another can goes into the middle, and the ones above it make room.
  assert.deepEqual(await collisionsOf(room, () => { put({ [d]: { position: 'lying', stack: 's', after: a } }) }), [])
  assert.deepEqual(heights(), [3, 3 + 2 * CAN.thickness, 3 + 3 * CAN.thickness])
  // The lowest one stands up again.
  assert.deepEqual(await collisionsOf(room, () => { put({ [a]: { position: 'standing', after: f } }) }), [])
  assert.equal(one(room, a).pose.lean, 0)
  assert.deepEqual([d, b, c].map((id) => Math.round(one(room, id).pose.y - room.engine.field.floorOf(one(room, id).place))), [3, 22, 41])
  assert.deepEqual(await collisionsOf(room, () => { put({ [e]: { position: 'standing' } }) }), [])
  await room.close()
})

void test('a can comes out of each position to the reader, and goes back', async () => {
  const { room, put } = await createRoom()
  const [a = '', b = '', c = '', d = '', e = ''] = rowOf(room)
  put({ [a]: { position: 'lying', stack: 's' }, [b]: { position: 'lying', stack: 's' }, [c]: { position: 'lying', stack: 's' }, [d]: { position: 'face-out' } })
  await room.rest()
  for (const id of [a, b, d, e]) {
    const before = { ...one(room, id).pose }
    const found = await collisionsOf(room, async () => {
      const book = room.engine.field.bookOf(id)
      assert.ok(book)
      room.engine.open(book)
      for (let time = 0; time < 6 && room.engine.pulled.progress < 0.99; time += 0.1) await room.run(0.1)
      assert.ok(room.engine.pulled.progress > 0.99, 'The can never comes out.')
      await room.run(0.5)
      room.engine.close()
    })
    assert.deepEqual(found, [], one(room, id).position)
    assert.equal(room.engine.pulled.awayId, null)
    for (const key of ['x', 'y', 'z', 'lean', 'yaw'] as const) assert.ok(Math.abs(one(room, id).pose[key] - before[key]) < 0.2, key)
  }
  await room.close()
})

void test('the hand carries a can out of each position, and puts it back', async () => {
  const { room, put } = await createRoom()
  const [a = '', b = '', c = '', d = '', e = ''] = rowOf(room)
  put({ [a]: { position: 'lying', stack: 's' }, [b]: { position: 'lying', stack: 's' }, [c]: { position: 'lying', stack: 's' }, [d]: { position: 'face-out' } })
  await room.rest()
  const player = createPlayer(room, 0)
  for (const id of [a, b, d, e]) {
    const found = await collisionsOf(room, async () => {
      const { front, position } = one(room, id)
      await player.move(room.screen((front.left + front.right) / 2, (front.bottom + front.top) / 2, 0))
      await player.press()
      await player.move(room.screen((front.left + front.right) / 2 + 60, front.bottom + 260, 0))
      await room.run(1.5)
      assert.equal(one(room, id).mode, 'hand', position)
      await player.escape()
      await player.release()
    })
    assert.deepEqual(found, [], one(room, id).position)
    assert.equal(one(room, id).mode, 'shelf')
  }
  await room.close()
})
