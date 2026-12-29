import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFilmRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const { Box3 } = await import('three')
const { TableObject } = await import('../src/world/rooms/films/table/TableObject.ts')

const FRAME = 1 / 60
/** No point of the table goes further than this in one frame, so nothing jumps. */
const MOST_STEP_MM = 45

/** A room with the table. @param right how far the place near the reader is right of the lift: beside a case, the table is in front of the wheel */
async function createRoom(films: number, right = 40) {
  const room = await createFilmRoom(films)
  await room.rest()
  const { engine } = room
  const { counter } = engine.objects.lift.place
  // The headless room can't open a can, so the lid is always alone here.
  const host = {
    makeRoom: () => true, isAside: true, brightness: 1, setBright: () => undefined, tablePicture: null, showPicture: () => undefined, chooseParts: () => undefined,
    planTable: () => ({ table: { x: 0, y: 0, unit: 1 }, tag: { left: 0, top: 0, width: 1, height: 1 } }),
    tablePlace: () => ({ x: (counter.left + counter.right) / 2 + right, y: counter.top + 230, scale: 2, edge: -300 }),
  }
  const { materials, motor, objects: { lift, lamp } } = engine
  const table = new TableObject({ materials, lift, lamp, motor, host, wheelLeft: engine.room.cart.left })
  engine.addExtra('light-table', table)
  table.loaded()
  return { room, table, check: room.watch() }
}
type Table = Awaited<ReturnType<typeof createRoom>>['table']

/** Runs until `isDone`, and checks that the table never jumps. @returns the seconds */
async function follow(room: HeadlessRoom, table: Table, isDone: () => boolean, most = 20): Promise<number> {
  let last = table.group.visible ? table.group.position.clone() : null
  for (let time = 0; time < most; time += FRAME) {
    await room.run(FRAME)
    if (table.group.visible) {
      if (last) assert.ok(last.distanceTo(table.group.position) < MOST_STEP_MM, `The table jumps in the phase "${table.phase}".`)
      last = table.group.position.clone()
    } else last = null
    if (isDone()) return time
  }
  throw new Error(`The table is still in the phase "${table.phase}" after ${String(most)} s: ${JSON.stringify(table.probe())}`)
}

for (const films of [0, 300]) void test(`the light table comes up through the lift and goes back, and touches nothing, among ${String(films)} films`, async () => {
  const { room, table, check } = await createRoom(films)
  const { lift } = room.engine.objects
  assert.equal(table.group.visible, false)
  table.come()
  const seconds = [await follow(room, table, () => table.isNear)]
  assert.ok(await room.rest() < Infinity)
  assert.ok(lift.run.isShut, 'The flaps are shut while the table is near the reader.')
  assert.equal(lift.run.load, null)
  table.goHome()
  seconds.push(await follow(room, table, () => table.phase === 'home'))
  assert.ok(await room.rest() < Infinity)
  assert.deepEqual([lift.run.isShut, lift.run.load, lift.run.isSinking, table.group.visible], [true, null, false, false])
  assert.deepEqual(check.stop().collisions, [])
  if (process.env['BUDGET_LOG']) console.log('light table, seconds there and back', seconds)
  await room.close()
})

void test('the table passes in front of the wheel, wherever its place near the reader is', async () => {
  const deepest: string[] = []
  for (const right of [-200, 200, 300, 400, 500, 542]) {
    const { room, table, check } = await createRoom(300, right)
    table.come()
    await follow(room, table, () => table.isNear)
    table.goHome()
    await follow(room, table, () => table.phase === 'home')
    deepest.push(...check.stop().collisions.map(({ first, second, depth }) => `${String(right)}: ${first} | ${second}: ${depth.toFixed(1)}`))
    await room.close()
  }
  assert.deepEqual(deepest, [])
})

void test('the table fits below the shut flaps', async () => {
  const { room, table } = await createRoom(0)
  const { lift } = room.engine.objects
  table.come()
  await follow(room, table, () => table.phase === 'rising')
  const box = new Box3().setFromObject(table.group)
  const { counter, hole, way } = lift.place
  assert.ok(box.max.y < counter.top - 5, `The top of the table is ${(counter.top - box.max.y).toFixed(1)} mm below the counter.`)
  assert.ok(box.min.y >= counter.top - way - 0.01, 'The feet are on the platform.')
  assert.ok(box.min.x > hole.left && box.max.x < hole.right && box.min.z > hole.back && box.max.z < hole.front, JSON.stringify(box))
  await room.close()
})

void test('the reader can send the table back and call it again at each point of its way', async () => {
  const { room, table, check } = await createRoom(300)
  const { lift } = room.engine.objects
  for (const wait of [0, 0.3, 0.8, 1.3, 1.8, 2.3, 3]) {
    table.come()
    await room.run(wait)
    table.goHome()
    await room.run(wait * 0.7)
    table.come()
    await follow(room, table, () => table.isNear)
    table.goHome()
    await room.run(wait)
    table.come()
    await room.run(wait * 0.5)
    table.goHome()
    await follow(room, table, () => table.phase === 'home')
    assert.ok(lift.run.isShut)
    assert.equal(lift.run.load, null)
  }
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the table waits until a new film left the lift', async () => {
  const { room, table, check } = await createRoom(300)
  const { lift } = room.engine.objects
  assert.ok(await room.addFilm('Fog over the Long Pier', 0, room.model.getSnapshot().shelves[0]?.id ?? null))
  for (let time = 0; time < 10 && lift.run.load === null; time += FRAME) await room.run(FRAME)
  assert.notEqual(lift.run.load, null)
  table.come()
  await room.run(0.5)
  assert.deepEqual([table.phase, table.group.visible, lift.run.isGuest], ['waiting', false, false])
  await follow(room, table, () => table.isNear)
  table.goHome()
  await follow(room, table, () => table.phase === 'home')
  assert.notEqual(await room.rest(), Infinity)
  assert.ok(room.engine.field.places.some(({ book }) => book.title === 'Fog over the Long Pier'))
  assert.equal(lift.run.load, null)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the light of the room stays while the table is out, and it changes when the table is home', async () => {
  const { room, table } = await createRoom(0)
  const { lamp } = room.engine.objects
  const [before, isOn] = [lamp.night, lamp.isLampOn]
  table.come()
  await follow(room, table, () => table.phase === 'rising')
  lamp.setOn(!isOn)
  await follow(room, table, () => { assert.equal(lamp.night, before); return table.isNear })
  await room.run(1)
  table.goHome()
  await follow(room, table, () => { if (table.phase !== 'home') assert.equal(lamp.night, before); return table.phase === 'home' })
  for (let time = 0; time < 20 && !lamp.isSteady; time += FRAME) await room.run(FRAME)
  assert.deepEqual([lamp.isSteady, lamp.isLampOn, lamp.night], [true, !isOn, Number(isOn)])
  await room.close()
})

void test('the table waits until the light of the room stopped to change', async () => {
  const { room, table } = await createRoom(0)
  const { lamp } = room.engine.objects
  lamp.setOn(!lamp.isLampOn)
  await room.run(0.1)
  assert.equal(lamp.isSteady, false)
  table.come()
  await follow(room, table, () => { if (!lamp.isSteady) assert.equal(table.phase, 'waiting'); return table.isNear })
  table.goHome()
  await follow(room, table, () => table.phase === 'home')
  await room.close()
})

void test('a table that leaves the room in the middle of its way gives the light and the lift back', async () => {
  const { room, table } = await createRoom(0)
  const { lamp, lift } = room.engine.objects
  table.come()
  await follow(room, table, () => table.phase === 'rising')
  table.dispose()
  assert.equal(lift.run.load, null)
  const { isLampOn } = lamp
  lamp.setOn(!isLampOn)
  for (let time = 0; time < 20 && !lamp.isSteady; time += FRAME) await room.run(FRAME)
  assert.equal(lamp.night, Number(isLampOn))
  await room.close()
})
