import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

/** Runs a change with the check of the collisions. @returns the things that passed through each other */
async function collisionsOf(room: HeadlessRoom, act: () => void): Promise<string[]> {
  const check = room.watch()
  act()
  assert.notEqual(await room.rest(), Infinity, 'The room never comes to rest.')
  return check.stop().collisions.map(({ first, second, depth, phases, at }) => `${first} | ${second}: ${depth.toFixed(1)} mm at ${at.toFixed(2)} s, ${phases}`)
}

/** The books of the boards in the view with space for a turn, board for board. */
function boardsOf({ engine }: HeadlessRoom): string[][] {
  const boards = new Map<string, { ids: string[]; right: number; end: number }>()
  for (const { place, mode } of engine.field.visible) {
    const bay = engine.room.bays.find(({ left, right }) => place.x >= left - 1 && place.x < right)
    if (place.area !== 'bookcase' || mode !== 'shelf' || !bay) continue
    const key = `${String(place.board)} ${String(bay.left)}`
    const board = boards.get(key) ?? { ids: [], right: 0, end: bay.right }
    board.ids.push(place.book.itemId)
    board.right = Math.max(board.right, engine.field.spaceOf(place).right)
    boards.set(key, board)
  }
  return [...boards.values()].filter(({ ids, right, end }) => ids.length >= 4 && end - right > 190).map(({ ids }) => ids)
}

void test('books of all sizes turn in any order, and they never touch another one', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  let state = 11
  const random = (count: number) => (state = (state * 1_103_515_245 + 12_345) % 2_147_483_648) % count
  const seen = new Set<string>()
  for (let step = 0; step < 6; step++) {
    for (const ids of boardsOf(room)) {
      for (let count = 0; count < 10; count++) {
        const id = ids[random(ids.length)] ?? ''
        assert.deepEqual(await collisionsOf(room, () => { room.model.turn(id) }), [], `${id} on the board ${ids.join()}`)
        const position = room.engine.field.placeOf(id)?.position ?? ''
        seen.add(position)
      }
    }
    room.engine.travels.bookcase.stepBy(room.engine.room.visibleRows)
    await room.rest()
  }
  assert.deepEqual([...seen].sort(), ['face-out', 'lying', 'standing'])
  await room.close()
})

void test('a book leaves each place of a high stack', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  for (let step = 0; step < 4; step++) {
    for (const ids of boardsOf(room)) {
      for (const id of ids) assert.deepEqual(await collisionsOf(room, () => { room.model.turn(id) }), [], `${id} lies down`)
      for (const id of [ids[1] ?? '', ids[0] ?? '', ids.at(-1) ?? '']) {
        assert.deepEqual(await collisionsOf(room, () => { room.model.turn(id) }), [], `${id} leaves the stack of ${ids.join()}`)
      }
    }
    room.engine.travels.bookcase.stepBy(room.engine.room.visibleRows)
    await room.rest()
  }
  await room.close()
})
