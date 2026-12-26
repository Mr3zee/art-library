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

/** The books of the boards in the view, board for board. @param least the millimeters that are free on each one */
function boardsOf({ engine }: HeadlessRoom, least = 190, most = Infinity): string[][] {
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
  return [...boards.values()].filter(({ ids, right, end }) => ids.length >= 4 && end - right > least && end - right < most).map(({ ids }) => ids)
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

void test('a turn on a full board pushes the last books to the next board, and they never touch another one', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const { field } = room.engine
  const boardOf = (id: string) => field.placeOf(id)?.board ?? NaN
  let [pushed, followed] = [0, 0]
  for (let step = 0; step < 5; step++) {
    for (const ids of boardsOf(room, 0, 60)) {
      for (const id of [ids[0] ?? '', ids[1] ?? '', ids[ids.length >> 1] ?? '', ids.at(-1) ?? '']) {
        // Lying, with its front to the room, and standing again. The books come back with the last turn.
        for (let count = 0; count < 3; count++) {
          const before = new Map(ids.map((each) => [each, boardOf(each)]))
          assert.deepEqual(await collisionsOf(room, () => { room.model.turn(id) }), [], `${id} on the full board ${ids.join()}`)
          const moved = ids.filter((each) => boardOf(each) > (before.get(each) ?? NaN))
          pushed = Math.max(pushed, moved.length)
          if (!moved.includes(id)) continue
          followed++
          assert.ok(field.visible.some(({ place }) => place.book.itemId === id) && room.engine.travels.bookcase.shelf + room.engine.room.visibleRows > boardOf(id), `The view follows ${id}.`)
        }
      }
    }
    room.engine.travels.bookcase.stepBy(room.engine.room.visibleRows)
    await room.rest()
  }
  assert.ok(pushed >= 3, `At most ${String(pushed)} books went to the next board.`)
  assert.ok(followed > 0, 'No turned book went to the next board itself.')
  await room.close()
})

void test('a turn pushes a stack to the next board as a whole, and brings it back', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const { field } = room.engine
  let stacks = 0
  for (let step = 0; step < 4; step++) {
    for (const [a = '', b = '', ...others] of boardsOf(room, 0, 60).filter(({ length }) => length > 6)) {
      const stack = others.slice(0, 3)
      // The stack of three is at the right of a stack of two. One of the two then shows its front between them.
      for (const id of [...stack, a, b]) assert.deepEqual(await collisionsOf(room, () => { room.model.turn(id) }), [], `${id} lies down`)
      const board = field.placeOf(stack[0] ?? '')?.board ?? NaN
      assert.deepEqual(await collisionsOf(room, () => { room.model.turn(a) }), [], `${a} shows its front beside the stack of ${stack.join()}`)
      const places = stack.map((id) => field.placeOf(id))
      if (places.every((place) => place?.board === board + 1 && place.stack?.id === stack[0])) stacks++
      assert.deepEqual(await collisionsOf(room, () => { room.model.turn(a) }), [], `${a} stands, and the stack comes back`)
    }
    room.engine.travels.bookcase.stepBy(room.engine.room.visibleRows)
    await room.rest()
  }
  assert.ok(stacks > 0, 'No stack went to the next board.')
  await room.close()
})
