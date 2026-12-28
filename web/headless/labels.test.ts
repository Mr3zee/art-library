import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Object3D } from 'three'
import { createPlayer } from './play.ts'
import { createFilmRoom, createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const { labelSize } = await import('../src/world/objects/labelForm.ts')
const { tokens } = await import('../src/design/design.ts')

for (const wait of [0, 0.02]) {
  void test(`a label from the hand goes in front of the crate and back to its shelf, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const player = createPlayer(room, 0)
    const shelf = room.model.getSnapshot().shelves[0]
    const [label, crate] = [await player.object(`label ${shelf?.id ?? ''}`), await player.object('crate')]
    assert.ok(label && crate)
    const check = room.watch()
    await player.move(label)
    await player.press()
    for (let step = 1; step <= 8; step++) {
      await player.move({ x: label.x + ((crate.x - label.x) * step) / 8, y: label.y + ((crate.y - label.y) * step) / 8 })
      if (wait > 0) await player.wait(wait)
    }
    await player.wait(0.6)
    await player.release()
    assert.notEqual(await room.rest(), Infinity)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
}

/** The hand carries a thing of the wall or of the shelves to the middle of the wheel, holds it there, brings it back to `end`, and lets it go. */
async function carryToWheel(room: HeadlessRoom, name: string, wait: number) {
  const player = createPlayer(room, 0)
  const thing = await player.object(name)
  assert.ok(thing, name)
  const { cart, wheel } = room.engine.room
  assert.ok(wheel)
  const goal = room.screen((cart.left + cart.right) / 2, wheel.axle.y, 0)
  await player.move(thing)
  await player.press()
  for (const [from, to] of [[thing, goal], [goal, thing]] as const) {
    for (let step = 1; step <= 8; step++) {
      await player.move({ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 })
      if (wait > 0) await player.wait(wait)
    }
    // A label on the ring leaves its case first.
    await player.wait(2)
  }
  await player.release()
  assert.notEqual(await room.rest(), Infinity)
}

for (const wait of [0, 0.02]) {
  void test(`a label from the hand goes in front of the wheel and back to its shelf, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const check = room.watch()
    await carryToWheel(room, `label ${room.model.getSnapshot().shelves[0]?.id ?? ''}`, wait)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
  void test(`an old label from the ring goes in front of the wheel and back, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    room.removeLastShelf()
    await room.rest()
    const check = room.watch()
    await carryToWheel(room, 'old-labels', wait)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
}

// The counter of the lift is lower than the shelves, and it stands far in front of them.
for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) for (const wait of [0, 0.02]) {
  void test(`a label and an old label come out in front of the counter from above and from the side, in the room of the ${name}, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createRoom(0)
    await room.rest()
    room.removeLastShelf()
    await room.rest()
    const player = createPlayer(room, 0)
    const { counter } = room.engine.room.lift
    const low = counter.top / 2
    const middle = room.screen((counter.left + counter.right) / 2, low, counter.front)
    const above = room.screen((counter.left + counter.right) / 2, counter.top + 90, counter.front)
    const beside = room.screen(counter.right + 60, low, counter.front)
    const check = room.watch()
    for (const thing of [`label ${room.model.getSnapshot().shelves[0]?.id ?? ''}`, 'old-labels']) {
      const start = await player.object(thing)
      assert.ok(start, thing)
      await player.move(start)
      await player.press()
      await player.move({ x: start.x - 12, y: start.y - 12 })
      // The old label leaves its case first.
      await player.wait(2)
      let from = start
      for (const goal of [above, middle, above, beside, middle, start]) {
        for (let step = 1; step <= 8; step++) {
          await player.move({ x: from.x + ((goal.x - from.x) * step) / 8, y: from.y + ((goal.y - from.y) * step) / 8 })
          if (wait > 0) await player.wait(wait)
        }
        from = goal
        await player.wait(0.6)
      }
      await player.release()
      assert.notEqual(await room.rest(), Infinity)
    }
    const found = check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`)
    assert.deepEqual(found, [])
    await room.close()
  })
}

/** A label from a holder, or the one on the ring, in the hand beside the wheel. */
for (const thing of ['a label', 'an old label'] as const) {
  void test(`${thing} goes in front of the wheel from each place beside it, also when the hand turns back at once`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    if (thing === 'an old label') room.removeLastShelf()
    await room.rest()
    const { cart, wheel } = room.engine.room
    assert.ok(wheel)
    const player = createPlayer(room, 0)
    const start = await player.object(thing === 'a label' ? `label ${room.model.getSnapshot().shelves[0]?.id ?? ''}` : 'old-labels')
    assert.ok(start)
    const at = (x: number) => room.screen(x, wheel.axle.y, 0)
    const middle = at((cart.left + cart.right) / 2)
    let here: { x: number; y: number } = start
    const carry = async (to: { x: number; y: number }, steps: number) => {
      const from = here
      for (let step = 1; step <= steps; step++) await player.move({ x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps })
      here = to
    }
    await player.move(start)
    await player.press()
    const half = labelSize().width / 2
    // The depth for the wheel begins beside it. A label can stand on both sides of this place, and exactly at it.
    for (const [side, away] of [[cart.left - half, -1], [cart.right + half, 1]] as const) for (const beside of [-1, 0, 1, 2, 3, 40]) {
      const check = room.watch()
      await carry(at(side + away * beside), 8)
      await player.wait(1.5)
      await carry(middle, 8)
      await player.wait(1.5)
      // The label is still on its way back to its low depth when the hand turns.
      await carry(at(side + away * 60), 8)
      await player.wait(0.3)
      await carry(middle, 2)
      await player.wait(1.5)
      assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [], `${String(beside)} mm beside the ${away < 0 ? 'left' : 'right'} side`)
    }
    const back = room.watch()
    // The label comes down to its low depth in front of the crate.
    await carry(room.screen(room.engine.room.crate.x, 120, 0), 8)
    await player.wait(1)
    await carry(start, 8)
    await player.wait(1)
    await player.release()
    assert.notEqual(await room.rest(), Infinity)
    assert.deepEqual(back.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [], 'on the way back')
    await room.close()
  })
}

for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) {
  void test(`the duster in the hand goes in front of the counter and not into the floor, in the room of the ${name}`, async () => {
    const room = await createRoom(0)
    await room.rest()
    const player = createPlayer(room, 0)
    const start = await player.object('duster')
    assert.ok(start)
    const { lift: { counter }, floor } = room.engine.room
    const middle = (counter.left + counter.right) / 2
    const check = room.watch()
    await player.move(start)
    await player.press()
    await player.release()
    for (const goal of [[middle, counter.top + 90], [middle, counter.top / 2], [middle, floor], [counter.left - 120, floor], [middle, floor]] as const) {
      await player.move(room.screen(goal[0], goal[1], counter.front))
      await player.wait(1)
      assert.ok(!room.engine.objects.duster.isHome)
      const { position, rotation } = Reflect.get(room.engine.objects.duster, 'body') as Object3D
      const tip = position.y - tokens['size.duster'] * Math.cos(rotation.z)
      assert.ok(tip > floor, `the tip is ${(tip - floor).toFixed(1)} mm over the floor`)
    }
    await player.escape()
    assert.notEqual(await room.rest(), Infinity)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
}

void test('an old label swings up level near the ring and goes back, and neither its case nor its card touches the wheel', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const ring = engine.objects.oldLabels
  for (const count of [1, 5, 10]) {
    const labels = Array.from({ length: count }, (_, index) => ({ id: String(index), name: `Label ${String(index)}` }))
    ring.setLabels(labels, engine.objects.spareLabel, false, null)
    await room.rest()
    // The first label is the newest one, and the last one hangs on the shortest twine.
    for (const id of new Set(['0', String(count - 1)])) {
      const check = room.watch()
      engine.lookAtRing(ring.middleOf(id))
      ring.setLabels(labels, engine.objects.spareLabel, true, null)
      ring.choose(id)
      ring.touch()
      assert.notEqual(await room.rest(), Infinity)
      engine.lookAtRing(null)
      ring.choose(null)
      ring.setLabels(labels, engine.objects.spareLabel, false, null)
      assert.notEqual(await room.rest(), Infinity)
      assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [], `${String(count)} labels, the label ${id}`)
    }
  }
  await room.close()
})

// The way of the label to its shelf can pass in front of the low counter, so it can begin at another depth than the one of the hand.
// A label that begins only between two depths can go past them in one frame. The check changes the frames, so each way also runs without it.
for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) for (const side of ['first', 'last'] as const) {
  void test(`an old label from the ring gets to its shelf in the ${side} bay: ${name}`, async () => {
    for (const height of [0.1, 0.9]) for (const isWatched of [false, true]) {
      const room = await createRoom(0)
      await room.rest()
      const { bays, opening } = room.engine.room
      const bay = bays.at(side === 'first' ? 0 : -1)
      const { length } = room.model.getSnapshot().shelves
      room.removeLastShelf()
      await room.rest()
      const player = createPlayer(room, 0)
      const ring = await player.object('old-labels')
      assert.ok(bay && ring)
      await player.move(ring)
      await player.press()
      await player.move({ x: ring.x - 40, y: ring.y - 20 })
      await player.move(room.screen((bay.left + bay.right) / 2, opening.bottom + (opening.top - opening.bottom) * height, 0))
      // The label leaves its case first, see D-COLLISION-4.
      await player.wait(1.2)
      const check = isWatched ? room.watch() : null
      await player.release()
      assert.notEqual(await room.rest(), Infinity, `The label never arrives from the height ${String(height)}.`)
      assert.equal(room.model.getSnapshot().shelves.length, length)
      assert.deepEqual(check?.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`) ?? [], [])
      await room.close()
    }
  })
}

// Two labels at the low counter go out to the same depth, so they would go through each other there.
void test('a label from the ring waits until the labels that make place for it are at their shelves', async () => {
  const room = await createHeadlessRoom(0)
  await room.rest()
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 0)
  const ring = await player.object('old-labels')
  const { bays: [bay], opening } = room.engine.room
  assert.ok(bay && ring)
  await player.move(ring)
  await player.press()
  await player.move({ x: ring.x - 40, y: ring.y - 20 })
  // The first place of the bookcase, so all other shelves move.
  await player.move(room.screen((bay.left + bay.right) / 2, opening.bottom + (opening.top - opening.bottom) * 0.95, 0))
  await player.wait(1.2)
  await player.release()
  type Moving = { shelfId: string; isWaiting: boolean; origin: object | null; x: { isAtRest: boolean }; y: { isAtRest: boolean } }
  const both: string[] = []
  let [hasMade, hasCome] = [false, false]
  let fromRing: string | null = null
  for (let frame = 0; frame < 600; frame++) {
    room.engine.tick(1 / 60)
    const now = [...(Reflect.get(room.engine.objects.labels, 'labels') as Map<string, Moving>).values()]
    fromRing ??= now.find(({ origin }) => origin !== null)?.shelfId ?? null
    const moving = now.filter(({ isWaiting, x, y }) => !isWaiting && !(x.isAtRest && y.isAtRest))
    const isComing = moving.some(({ shelfId }) => shelfId === fromRing)
    const isMaking = moving.some(({ shelfId }) => shelfId !== fromRing)
    hasCome ||= isComing
    hasMade ||= isMaking
    if (isComing && isMaking) both.push(String(frame))
  }
  assert.ok(hasCome && hasMade, 'The label comes, and another one makes place for it.')
  assert.deepEqual(both, [])
  await room.close()
})

for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) {
  void test(`a new label on a hidden board comes at its board, and one in the opening comes from the reader: ${name}`, async () => {
    const room = await createRoom(200)
    await room.rest()
    const { labels } = room.engine.objects
    // The renderer does it in the app.
    room.engine.contents.bookcase.updateMatrixWorld(true)
    type Section = { row: { id: string } }
    type Place = { shelfId: string; y: { target: number } }
    const read = (key: string): unknown => Reflect.get(labels, key)
    const all = read('sections') as readonly Section[]
    const { opening } = room.engine.room
    const isHidden = ({ y }: Place) => {
      const height = y.target + labels.group.matrixWorld.elements[13]
      return height + labelSize().height / 2 < opening.bottom || height - labelSize().height / 2 > opening.top
    }
    /** The shelf comes new, and its labels are watched until they are at rest. */
    const bring = async (shelfId: string) => {
      const arrange = (sections: readonly Section[]) => { labels.arrange(sections as never, read('rows') as never, read('density') as number) }
      arrange(all.filter(({ row }) => row.id !== shelfId))
      await room.rest()
      arrange(all)
      const paper = read('paper') as { matrices: Float32Array; total: number; keys: string[]; count: number; keyAt: (at: number) => string }
      let [front, drawn, frames] = [0, 0, 0]
      for (; frames < 600 && room.engine.motor.isMoving; frames++) {
        room.engine.tick(1 / 60)
        room.engine.contents.bookcase.updateMatrixWorld(true)
        for (let index = 0; index < paper.total; index++) if (paper.keys[index]?.startsWith(`${shelfId} `)) front = Math.max(front, paper.matrices[index * 16 + 14] ?? 0)
        if (Array.from({ length: paper.count }, (_, at) => paper.keyAt(at)).some((key) => key.startsWith(`${shelfId} `))) drawn++
      }
      assert.ok(frames > 5, 'The label has a motion.')
      return { front, drawn }
    }
    const places = [...(read('labels') as Map<string, Place>).values()]
    const shelves = [...new Set(places.map(({ shelfId }) => shelfId))]
    const hidden = shelves.find((id) => places.filter(({ shelfId }) => shelfId === id).every(isHidden))
    const shown = shelves.find((id) => places.filter(({ shelfId }) => shelfId === id).every((place) => !isHidden(place)))
    assert.ok(hidden && shown)
    const [below, inside] = [await bring(hidden), await bring(shown)]
    assert.ok(below.front < 1, `the hidden label is ${below.front.toFixed(1)} mm in front of its board`)
    assert.equal(below.drawn, 0)
    assert.ok(inside.front > 30 && inside.drawn > 5, `the label in the opening: ${inside.front.toFixed(1)} mm in front, drawn in ${String(inside.drawn)} frames`)
    await room.close()
  })
}
