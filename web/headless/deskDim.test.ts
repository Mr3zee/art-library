import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { tokens } = await import('../src/design/design.ts')
const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { VEIL_Z } = await import('../src/world/depths.ts')
const { DESK } = await import('../src/world/deskPlan.ts')

const FULL = tokens['light.desk-dim']
type Room = Awaited<ReturnType<typeof createHeadlessRoom>>
const dimOf = ({ engine }: Room) => engine.materials.veil.opacity

void test('the room is equally dark in each view at the desk, and light in the library', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  await room.run(1)
  assert.equal(dimOf(room), 0)
  engine.look('desk', false)
  await room.run(3)
  assert.equal(dimOf(room), FULL)
  for (const x of [-900, 760, 0]) {
    engine.objects.desk.walkTo(x)
    await room.run(6)
    assert.equal(engine.objects.desk.walk.x, x)
    assert.equal(dimOf(room), FULL, `The room has another light at ${String(x)} mm.`)
  }
  engine.look('drawer', false)
  await room.run(3)
  assert.equal(dimOf(room), FULL)
  engine.look('library', false)
  await room.run(3)
  assert.equal(dimOf(room), 0)
})

void test('the room gets dark with the motion of the desk, and a reader who turns around gets the light back from there', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  await room.run(1)
  engine.look('desk', false)
  let last = 0
  for (let frame = 0; frame < 12; frame++) {
    await room.run(1 / 60)
    const { rig } = engine
    // The desk comes up with the same share of its way.
    assert.ok(Math.abs(dimOf(room) - rig.deskShare * FULL) < 1e-6)
    assert.ok(dimOf(room) >= last && dimOf(room) - last < FULL / 5, 'The light jumps.')
    last = dimOf(room)
  }
  assert.ok(last > 0.02 && last < FULL, String(last))
  engine.look('library', false)
  await room.run(1 / 60)
  assert.ok(Math.abs(dimOf(room) - last) < FULL / 5, 'The light jumps when the reader turns around.')
  await room.run(3)
  assert.equal(dimOf(room), 0)
})

void test('the desk with its things stands in front of the shade, so it keeps its light', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  await room.run(1)
  for (const view of ['desk', 'drawer'] as const) {
    engine.look(view, false)
    await room.run(3)
    assert.ok(engine.objects.desk.group.position.z + DESK.back > VEIL_Z, `The shade goes through the desk in the view "${view}".`)
  }
})

void test('at night the room behind the desk keeps its light', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  await room.run(1)
  engine.objects.lamp.setOn(false)
  await room.run(6)
  assert.equal(engine.objects.lamp.night, 1)
  engine.look('desk', false)
  for (let frame = 0; frame < 180; frame++) {
    await room.run(1 / 60)
    assert.equal(dimOf(room), 0)
  }
})

void test('when the lamp of the room changes at the desk, the shade follows its light without a jump', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  await room.run(1)
  engine.look('desk', false)
  await room.run(3)
  for (const isOn of [false, true]) {
    let [last, between] = [dimOf(room), 0]
    engine.objects.lamp.setOn(isOn)
    for (let frame = 0; frame < 360; frame++) {
      await room.run(1 / 60)
      const now = dimOf(room)
      assert.ok(Math.abs(now - last) < FULL / 5, `The shade jumps from ${last.toFixed(3)} to ${now.toFixed(3)}.`)
      if (now > 0 && now < FULL) between++
      last = now
    }
    assert.ok(between > 5, 'The shade has no way between day and night.')
    assert.equal(last, isOn ? FULL : 0)
  }
})
