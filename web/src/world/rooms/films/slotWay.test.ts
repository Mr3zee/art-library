import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3 } from 'three'
import { buildKnob, buildMetal, KNOB } from './friendsSetForms.ts'
import { boxesOf } from '../../objects/plainShadow.ts'
import { CARTRIDGE, FRONT_Z, LANE_Z, PLACES, placeX, RACK, SLOT } from './friendsSetPlan.ts'
import { DEEPEST, outOfSlot, planSlotWay, PUSHED, SLOT_Y, type WayPoint } from './slotWay.ts'

const spaceOf = ({ x, y, z }: WayPoint) =>
  new Box3(new Vector3(x - CARTRIDGE.width / 2, y, z - CARTRIDGE.depth / 2), new Vector3(x + CARTRIDGE.width / 2, y + CARTRIDGE.height, z + CARTRIDGE.depth / 2)).expandByScalar(-0.05)
const places = Array.from({ length: PLACES }, (_, place) => place)

void test('the way starts at the place in the row and ends in the slot, with the name level with the panel', () => {
  for (const place of places) {
    const way = planSlotWay(place)
    assert.deepEqual(way.at(0), { x: placeX(place), y: CARTRIDGE.above, z: LANE_Z.open })
    const end = way.at(way.length)
    assert.ok(Math.abs(end.x - SLOT.x) < 1e-9 && Math.abs(end.y - SLOT_Y) < 1e-9)
    assert.ok(Math.abs(end.z + CARTRIDGE.depth / 2 - FRONT_Z) < 1)
  }
})

void test('on its way, a cartridge touches no neighbor, no wall of the rack, and nothing of the set', () => {
  const knob = new Box3().setFromArray([...buildKnob().getAttribute('position').array]).translate(new Vector3(KNOB.x, KNOB.y, KNOB.z))
  // The panel and the rim of the slot are around the way, and the tests of the forms measure the slot.
  const metal = boxesOf(buildMetal().fixed).filter((box) => box.min.x > SLOT.x + SLOT.width / 2 || box.max.x < SLOT.x - SLOT.width / 2)
  const walls = [RACK.left, RACK.left + RACK.width - RACK.wall].map((x) => new Box3(new Vector3(x, CARTRIDGE.above, FRONT_Z - RACK.depth), new Vector3(x + RACK.wall, RACK.height, FRONT_Z)))
  for (const place of places) {
    const way = planSlotWay(place)
    const others = places.filter((other) => other !== place).map((other) => spaceOf({ x: placeX(other), y: CARTRIDGE.above, z: LANE_Z.open }))
    for (let along = 0; along <= way.length; along += 1) {
      const space = spaceOf(way.at(along))
      assert.ok(![...others, ...walls, ...metal, knob].some((box) => box.intersectsBox(space)), JSON.stringify([place, along, way.at(along)]))
    }
  }
})

void test('the way has no jump, and its measure is the real one', () => {
  const way = planSlotWay(3)
  let last = way.at(0)
  for (let along = 1; along <= way.length; along += 1) {
    const { x, y, z } = way.at(along)
    const step = Math.hypot(x - last.x, z - last.z)
    assert.ok(step > 0.95 && step < 1.001, `${String(along)}: ${String(step)}`)
    assert.ok(Math.abs(y - last.y) < 0.5)
    last = { x, y, z }
  }
})

void test('the push of the spring only goes out, and nothing of it is left on the way home', () => {
  let last = -Infinity
  for (let carried = 0; carried <= 120; carried += 0.5) {
    const out = outOfSlot(carried, PUSHED.ready)
    assert.ok(out > last, String(carried))
    last = out
  }
  assert.equal(outOfSlot(0, PUSHED.ready), PUSHED.ready)
  assert.equal(outOfSlot(120, PUSHED.ready), 120)
  assert.equal(outOfSlot(0, -5), -DEEPEST)
})

void test('the spring pushes a cartridge straight out of the slot, and it still stands in it', () => {
  const way = planSlotWay(0)
  for (const out of Object.values(PUSHED)) {
    const { x, y, z } = way.at(way.length - out)
    assert.ok(Math.abs(x - SLOT.x) < 1e-9 && Math.abs(y - SLOT_Y) < 1e-9)
    assert.ok(Math.abs(z - way.at(way.length).z - out) < 1e-6)
    assert.ok(z - CARTRIDGE.depth / 2 < FRONT_Z - 20)
  }
})
