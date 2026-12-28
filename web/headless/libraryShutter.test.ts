import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

const { createFilmRoom, createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { RoomsSide } = await import('../src/world/figures/RoomsSide.ts')
const { shutterDepth } = await import('../src/world/figures/RoomShutter.ts')
const { BoxGeometry, Group, Mesh, MeshBasicMaterial } = await import('three')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { FIGURES } = await import('../src/world/figures/figurePlan.ts')

const DEAF = { onHere: () => undefined, onAsk: () => undefined, onLeft: () => undefined }
/** Longer than the way of the shutter, down and up. */
const LONG = 6

/** The reader is in the library, and has only this room. */
async function enter(create: () => Promise<HeadlessRoom>) {
  const room = await create()
  const { engine } = room
  const side = new RoomsSide(engine)
  engine.addExtra('rooms', side)
  side.join(DEAF)
  engine.setRow([engine.description.id])
  room.takeSlip()
  await room.run(LONG)
  const wall = JSON.stringify(engine.room.ends)
  return { room, engine, side, hasNewWall: () => JSON.stringify(engine.room.ends) !== wall }
}

for (const [name, create] of [['books', () => createHeadlessRoom(40)], ['films', () => createFilmRoom(40)]] as const) {
  void test(`a room opens while the reader is in the library of the ${name}: the wall changes only behind the closed shutter, and then the sign comes`, async () => {
    const { room, engine, side, hasNewWall } = await enter(create)
    const { waySign } = engine.objects
    const way = name === 'books' ? 'right' : 'left'
    const covers: boolean[] = []
    let changes = 0
    engine.setRow(FIGURES, { onCover: (isCovered) => { covers.push(isCovered) }, onChange: () => { changes++ } })
    let [wasDown, hasChanged] = [false, false]
    for (let frames = 0; frames < 600 && waySign.hotspotOf(way) === null; frames++) {
      const before = side.probe().isShutterDown
      await room.run(1 / 60)
      wasDown ||= side.probe().isShutterDown
      if (hasNewWall() && !hasChanged) assert.ok(before, 'The reader sees how the wall changes.')
      hasChanged = hasNewWall()
      if (side.probe().isShutterMoving) assert.equal(waySign.hotspotOf(way), null, 'The sign takes a press behind the shutter.')
    }
    assert.ok(wasDown && hasChanged)
    assert.notEqual(waySign.hotspotOf(way), null)
    assert.deepEqual([covers, changes], [[true, false], 1])
    await room.close()
  })
}

void test('the shutter waits while something is open or in the hand of the reader, and the old wall stays', async () => {
  const { room, engine, side, hasNewWall } = await enter(() => createHeadlessRoom(40))
  let isFree = false
  engine.setRow(FIGURES, { isFree: () => isFree })
  await room.run(LONG)
  assert.ok(!side.probe().isShutterMoving && !hasNewWall())
  isFree = true
  await room.run(0.1)
  assert.ok(side.probe().isShutterMoving)
  await room.run(LONG)
  assert.ok(hasNewWall())
  await room.close()
})

void test('the shutter waits while a paper is in front of the room', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  const side = new RoomsSide(engine)
  engine.addExtra('rooms', side)
  side.join(DEAF)
  await room.run(LONG)
  engine.setRow(FIGURES)
  await room.run(LONG)
  assert.ok(!side.probe().isShutterMoving)
  room.takeSlip()
  await room.run(0.1)
  assert.ok(side.probe().isShutterMoving)
  await room.close()
})

/** What the hand can hold. */
const HELD = {
  'a book of a shelf': (player) => player.book(0.1),
  'a book of the crate': (player) => player.crated(0.1),
  'a label': (player, room) => player.object(`label ${room.model.getSnapshot().shelves[0]?.id ?? ''}`),
  'an old label': (player) => player.object('old-labels'),
  'the duster': (player) => player.object('duster'),
} satisfies Record<string, (player: ReturnType<typeof createPlayer>, room: HeadlessRoom) => unknown>

for (const [name, find] of Object.entries(HELD)) {
  // The test fails as soon as the repair works, and then this mark goes.
  void test(`the shutter waits while the hand holds ${name} still`, { expectFailure: name === 'an old label' ? 'D-FIRSTROOM-2' : false }, async () => {
    const { room, engine, side, hasNewWall } = await enter(() => createHeadlessRoom(40, 4))
    room.removeLastShelf()
    await room.rest()
    const player = createPlayer(room, 0)
    const start = await find(player, room)
    assert.ok(start)
    await player.move(start)
    await player.press()
    await player.move({ x: start.x - 40, y: start.y - 30 })
    assert.notEqual(await room.rest(), Infinity)
    engine.setRow(FIGURES)
    await room.run(LONG)
    assert.ok(!side.probe().isShutterMoving && !hasNewWall())
    await player.release()
    await player.escape()
    await room.run(LONG * 3)
    assert.ok(hasNewWall(), 'The shutter never comes.')
    await room.close()
  })
}

void test('the shutter waits while the reader reads the back of a sign', async () => {
  const { room, engine, side } = await enter(() => createHeadlessRoom(40))
  engine.setRow(FIGURES)
  await room.run(LONG)
  assert.ok(engine.objects.waySign.hotspotOf('right'))
  engine.objects.waySign.refuse('right', 'paper')
  await room.run(1)
  assert.ok(!engine.motor.isMoving && engine.objects.waySign.isTurned)
  engine.setRow(['books'])
  await room.run(0.5)
  assert.ok(!side.probe().isShutterMoving)
  await room.close()
})

void test('the shutter waits for the motions of the room', async () => {
  const { room, engine, side, hasNewWall } = await enter(() => createHeadlessRoom(400))
  engine.travels.bookcase.goTo(2)
  await room.run(0.1)
  engine.setRow(FIGURES)
  assert.ok(engine.motor.isMoving && !side.probe().isShutterMoving)
  await room.run(LONG * 2)
  assert.ok(hasNewWall())
  await room.close()
})

void test('a room that is gone again before the shutter comes changes nothing', async () => {
  const { room, engine, side, hasNewWall } = await enter(() => createHeadlessRoom(40))
  let isFree = false
  engine.setRow(FIGURES, { isFree: () => isFree })
  await room.run(0.5)
  let changes = 0
  engine.setRow(['books'], { onChange: () => { changes++ } })
  isFree = true
  for (let time = 0; time < 1; time += 0.1) {
    await room.run(0.1)
    assert.ok(!side.probe().isShutterMoving)
  }
  assert.ok(!hasNewWall() && changes > 0)
  await room.close()
})

void test('at the start of the page, the wall changes behind the shutter of the page, and no second one comes', async () => {
  const { room, engine, side, hasNewWall } = await enter(() => createHeadlessRoom(40))
  engine.setRow(FIGURES, { isHidden: () => true })
  assert.ok(hasNewWall())
  // The texts of the room can be there before the rooms of the account. A sign without its texts can't turn.
  engine.objects.waySign.refuse('right', 'paper')
  assert.ok(engine.objects.waySign.isTurned, 'The new sign has no words.')
  await room.run(1)
  assert.ok(!side.probe().isShutterMoving)
  await room.close()
})

void test('a book and a room come from another device at the same time: the book comes up with the lift when the shutter is up again', async () => {
  const { room, engine, side, hasNewWall } = await enter(() => createHeadlessRoom(40))
  engine.setRow(FIGURES)
  await room.run(0.2)
  assert.ok(side.probe().isShutterMoving)
  await room.addElsewhere(['9780142410370'], null)
  let wasLifted = false
  for (let time = 0; time < 40; time += 1 / 60) {
    await room.run(1 / 60)
    const isLifted = engine.objects.lift.run.load !== null
    if (side.probe().isShutterMoving) assert.ok(!isLifted, 'The book comes up where nobody sees it.')
    wasLifted ||= isLifted
  }
  assert.ok(hasNewWall() && wasLifted)
  await room.close()
})

const touchesOf = (check: ReturnType<HeadlessRoom['watch']>) => check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`)

void test('the collision check finds a thing in the way of the shutter', async () => {
  const { room, engine } = await enter(() => createHeadlessRoom(40))
  const sheet = new Mesh(new BoxGeometry(80, 40, 20), new MeshBasicMaterial())
  sheet.userData[SOLID] = true
  const group = new Group().add(sheet)
  group.position.set(engine.room.width / 2, engine.room.bookcase.top, shutterDepth(engine.room))
  const remove = engine.addExtra('sheet', { group, kind: 'thing', dispose: () => undefined })
  const check = room.watch()
  engine.setRow(FIGURES)
  await room.run(LONG)
  assert.deepEqual(touchesOf(check), ['sheet | shutter: 10.0 mm'])
  remove()
  await room.close()
})

for (const [name, create] of [['books', () => createHeadlessRoom(400, 4)], ['films', () => createFilmRoom(200, 4)]] as const) {
  void test(`the shutter touches nothing in the room of the ${name}, from the library and from the desk`, async () => {
    const { room, engine, side } = await enter(create)
    const check = room.watch()
    let ways = 0
    const change = async (row: readonly string[]) => {
      engine.setRow(row)
      let wasDown = false
      for (let time = 0; time < LONG; time += 0.1) {
        await room.run(0.1)
        wasDown ||= side.probe().isShutterDown
      }
      ways += Number(wasDown)
    }
    // The wheel stands at another place each time.
    for (const row of [0, 1, 2]) {
      engine.travels.cart.goTo(row)
      await room.rest()
      await change(FIGURES)
      await change([name])
    }
    // At the desk, the shutter doesn't wait for a book on the lift.
    await room.addElsewhere(['9780142410370'], null)
    await room.run(1.2)
    engine.look('desk', false)
    await room.run(0.5)
    await change(FIGURES)
    assert.equal(ways, 7)
    assert.deepEqual(touchesOf(check), [])
    await room.close()
  })
}
