import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { InstancedMesh, Mesh, type Object3D } from 'three'
import type { ButtonItem } from '../src/world/objects/RoomObject.ts'
import type { FigureName } from '../src/world/figures/figurePlan.ts'

const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { BASE, FIGURE_PLACE, FIGURES } = await import('../src/world/figures/figurePlan.ts')
const { FigureRow } = await import('../src/world/figures/FigureRow.ts')
const { RoomsSide } = await import('../src/world/figures/RoomsSide.ts')
const { describeRooms } = await import('../src/world/figures/describeRooms.ts')

const SWAPPED = ['films', 'books'] as const
const FRAME = 1 / 60

/** The bases touch when they are nearer to each other than their size in both directions. */
function assertApart(row: Pick<InstanceType<typeof FigureRow>, 'placeOf'>) {
  const [books, films] = FIGURES.map((name) => row.placeOf(name))
  assert.ok(books && films)
  assert.ok(Math.abs(books.x - films.x) >= BASE.width || Math.abs(books.z - films.z) >= BASE.front - BASE.back, `One figure is in the other one: ${JSON.stringify([books, films])}`)
}

/** Runs until the figures rest. Returns the seconds. */
function settle(row: InstanceType<typeof FigureRow>, movable = 2): number {
  let frames = 0
  for (; row.isMoving; frames++) {
    assert.ok(frames < 600, 'The figures never rest.')
    row.step(FRAME, movable)
    assertApart(row)
  }
  return frames * FRAME
}

void test('a new order is one motion: a figure passes the other one in front of it, and both end at their places', () => {
  for (const front of FIGURES) {
    const row = new FigureRow()
    row.arrange(SWAPPED, front)
    let most = 0
    for (let frame = 0; row.isMoving && frame < 600; frame++) {
      row.step(FRAME, 2)
      assertApart(row)
      most = Math.max(most, row.placeOf(front).z)
      for (const name of FIGURES) if (name !== front) assert.equal(row.placeOf(name).z, 0)
    }
    assert.ok(!row.isMoving && most > 80)
    assert.deepEqual(SWAPPED.map((name) => row.placeOf(name)), [{ x: -80, z: 0 }, { x: 80, z: 0 }])
  }
})

void test('the order can change at each moment of a motion, and no figure goes through the other one', () => {
  for (let at = 1; at < 110; at += 3) {
    const row = new FigureRow()
    row.arrange(SWAPPED, 'films')
    for (let frame = 0; frame < at; frame++) {
      row.step(FRAME, 2)
      assertApart(row)
    }
    row.arrange(FIGURES, 'books')
    settle(row)
    assert.deepEqual(FIGURES.map((name) => row.placeOf(name)), [{ x: -80, z: 0 }, { x: 80, z: 0 }], `After ${String(at)} frames`)
  }
})

void test('the hand takes a figure over the other one, also with a fast move, and a hand that is still costs no frames', () => {
  for (const [name, to, order] of [['books', 80, SWAPPED], ['books', 500, SWAPPED], ['films', -80, SWAPPED], ['films', 40, FIGURES]] as const) {
    const row = new FigureRow()
    row.hold(name, to)
    settle(row)
    assert.equal(row.held, name)
    assert.deepEqual(row.order, order)
    assert.ok(Math.abs(row.placeOf(name).x - Math.min(to, 104)) < 0.1)
    // The other figure is at its new place already.
    for (const other of FIGURES) if (other !== name) assert.deepEqual(row.placeOf(other), { x: row.slotOf(other), z: 0 })
    row.release(2)
    settle(row)
    assert.deepEqual(row.placeOf(name), { x: row.slotOf(name), z: 0 })
  }
})

void test('the second figure waits until the first one is back in the row', () => {
  const row = new FigureRow()
  row.hold('books', 80)
  settle(row)
  row.release(2)
  row.step(FRAME, 2)
  row.hold('films', 80)
  assert.equal(row.held, null)
  settle(row)
  row.hold('films', 80)
  assert.equal(row.held, 'films')
  settle(row)
  assert.deepEqual(row.order, FIGURES)
})

const DEAF = { onHere: () => undefined, onAsk: () => undefined, onLeft: () => undefined, onOrder: () => undefined }

/** The reader is at the figures in a wide window, and has both rooms. */
async function atFigures(opened: readonly FigureName[] = FIGURES) {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  room.takeSlip()
  const orders: (readonly FigureName[])[] = []
  const side = new RoomsSide(engine)
  engine.addExtra('rooms', side)
  const state = { isFirst: false, isAtRooms: false, order: FIGURES as readonly FigureName[], opened }
  const show = (change: Partial<typeof state>) => {
    Object.assign(state, change)
    side.update({ ...state })
  }
  side.join({ ...DEAF, onOrder: (order) => {
    orders.push(order)
    show({ order })
  } })
  side.setStops([FIGURE_PLACE.x], false)
  show({})
  await room.run(3)
  engine.look('desk', false)
  await room.run(3)
  show({ isAtRooms: true })
  await room.run(4)
  assert.ok(side.probe().isHere)
  const items = () => {
    const [group] = describeRooms(side, { view: 'desk', isAtKeeper: false, isAtRooms: true, setAtRooms: () => undefined, takeCard: () => undefined }, { ...state, open: () => undefined, reorder: (order) => {
      orders.push(order)
      show({ order })
    } })
    assert.ok(group?.role === 'group')
    return group.items
  }
  const item = (name: string): ButtonItem => {
    const found = items().find((each) => each.name === name)
    assert.ok(found, name)
    return found
  }
  return { room, engine, side, orders, show, items, item }
}

const meshesOf = (thing: Object3D) => {
  const meshes: Mesh[] = []
  thing.traverseVisible((object) => { if (object instanceof Mesh) meshes.push(object as Mesh) })
  return meshes
}

void test('the reader drags a figure to the other side: the page gets the new order once, and the figures touch nothing on the desk', async () => {
  const { room, engine, side, orders, item } = await atFigures()
  const check = room.watch()
  const grip = item('rooms-films').grab?.({ x: 0, y: 0 })
  assert.ok(grip)
  for (let x = 0; x >= -260; x -= 20) {
    grip.move?.({ x, y: 0 })
    await room.run(0.05)
  }
  assert.notEqual(await room.rest(), Infinity, 'A hand that is still costs frames.')
  assert.deepEqual([orders, side.probe().order], [[], SWAPPED], 'The order goes to the page before the hand lets go.')
  grip.end({ x: -260, y: 0 }, false)
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(orders, [SWAPPED])
  assert.deepEqual(side.probe().now, [{ x: -80, z: 0 }, { x: 80, z: 0 }])
  assert.equal(engine.objects.desk.walk.wanted, FIGURE_PLACE.x, 'The drag moves the desk.')
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})

void test('a quick hand that lets go before the figure is in front changes the order too', async () => {
  for (const seconds of [0, 0.05, 0.2]) {
    const { room, side, orders, item } = await atFigures()
    const grip = item('rooms-films').grab?.({ x: 0, y: 0 })
    grip?.move?.({ x: -260, y: 0 })
    if (seconds > 0) await room.run(seconds)
    grip?.end({ x: -260, y: 0 }, false)
    assert.notEqual(await room.rest(), Infinity)
    assert.deepEqual([orders, side.probe().now], [[SWAPPED], [{ x: -80, z: 0 }, { x: 80, z: 0 }]], `After ${String(seconds)} s`)
    await room.close()
  }
})

void test('a drag that ends early, or that the browser stops, changes nothing', async () => {
  const { room, side, orders, item } = await atFigures()
  const pull = async (x: number) => {
    const grip = item('rooms-books').grab?.({ x: 0, y: 0 })
    grip?.move?.({ x, y: 0 })
    await room.run(1.5)
    return grip
  }
  ;(await pull(30))?.end({ x: 30, y: 0 }, false)
  await room.rest()
  const far = await pull(260)
  assert.deepEqual(side.probe().order, SWAPPED)
  far?.cancel?.()
  await room.rest()
  assert.deepEqual([orders, side.probe().order, side.probe().now], [[], FIGURES, [{ x: -80, z: 0 }, { x: 80, z: 0 }]])
  await room.close()
})

void test('a press on a figure still brings it to the middle, and a room that isn\'t open can\'t change its place', async () => {
  const both = await atFigures()
  both.item('rooms-films').grab?.({ x: 0, y: 0 }).end({ x: 1, y: 0 }, true)
  await both.room.rest()
  assert.equal(both.engine.objects.desk.walk.x, FIGURE_PLACE.x + 80)
  await both.room.close()

  const one = await atFigures(['books'])
  assert.deepEqual(one.items().map(({ name }) => name), ['rooms-books', 'rooms-films', 'rooms-sign'])
  const grip = one.item('rooms-books').grab?.({ x: 0, y: 0 })
  grip?.move?.({ x: 260, y: 0 })
  await one.room.run(2)
  grip?.end({ x: 260, y: 0 }, false)
  await one.room.rest()
  assert.deepEqual([one.orders, one.side.probe().now], [[], [{ x: -80, z: 0 }, { x: 80, z: 0 }]])
  await one.room.close()
})

void test('the keyboard moves the figure that it names, and the button keeps its name for the way back', async () => {
  const { room, side, orders, items, item } = await atFigures()
  assert.deepEqual(items().map(({ name, label }) => `${name}: ${label}`), [
    'rooms-books: Books, open', 'rooms-books-move: Move Books to the right', 'rooms-films: Films, open', 'rooms-films-move: Move Films to the left', 'rooms-sign: Back to your card',
  ])
  item('rooms-books-move').use()
  await room.run(0.6)
  assert.ok((side.probe().now[1]?.z ?? 0) > 80, 'The other figure passes.')
  await room.rest()
  assert.equal(item('rooms-books-move').label, 'Move Books to the left')
  item('rooms-books-move').use()
  await room.rest()
  assert.deepEqual([orders, side.probe().order], [[SWAPPED, FIGURES], FIGURES])
  await room.close()
})

void test('an order from another device and an order that the server refuses are motions too', async () => {
  const { room, side, show } = await atFigures()
  for (const order of [SWAPPED, FIGURES]) {
    show({ order })
    await room.run(0.3)
    assert.ok(side.probe().now.some(({ z }) => z > 0), 'The figures jump.')
    await room.rest()
    assert.deepEqual(side.probe().order, order)
  }
  await room.close()
})

void test('a motion draws each figure from the buffers that are there, and the desk that comes again has one mesh of each material', async () => {
  const { room, engine, side, show } = await atFigures()
  const group = side.figures.group
  const whole = meshesOf(group)
  const buffers = new Set(whole.flatMap(({ geometry }) => [...Object.values(geometry.attributes), geometry.index]))
  const versions = [...buffers].map((buffer) => (buffer && 'version' in buffer ? buffer.version : 0))
  show({ order: SWAPPED })
  await room.run(0.5)
  const apart = meshesOf(group)
  assert.equal(apart.length, 2 * whole.length)
  assert.equal(apart.filter((mesh) => mesh instanceof InstancedMesh).length, 2)
  assert.ok(apart.every(({ geometry }) => [...Object.values(geometry.attributes), geometry.index].every((buffer) => buffers.has(buffer))), 'The graphics card gets a new buffer.')
  assert.deepEqual([...buffers].map((buffer) => (buffer && 'version' in buffer ? buffer.version : 0)), versions)
  const corners = (meshes: readonly Mesh[]) => meshes.reduce((sum, { geometry }) => sum + Math.min(geometry.drawRange.count, geometry.index?.count ?? 0), 0)
  assert.equal(corners(apart), corners(whole), 'A figure has a part of the other one.')
  await room.rest()
  engine.look('library', false)
  await room.run(3)
  engine.look('desk', false)
  await room.run(3)
  assert.equal(meshesOf(group).length, whole.length)
  assert.deepEqual([side.figures.order, side.probe().now], [SWAPPED, [{ x: -80, z: 0 }, { x: 80, z: 0 }]])
  await room.close()
})
