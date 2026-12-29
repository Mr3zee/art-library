import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3, type BufferGeometry } from 'three'
import { boxesOf } from '../../objects/plainShadow.ts'
import { piecesOf } from '../../solids.ts'
import { buildCartridge, buildGlass, buildKnob, buildLetterBands, buildMetal, buildPrinted, buildReel, buildWood, KNOB, WHEEL } from './friendsSetForms.ts'
import { CARTRIDGE, FRONT_Z, LANE_Z, PLACES, placeX, planStep, RACK, SET, SLOT, type LanePoint } from './friendsSetPlan.ts'
import { PartsMesh } from '../../objects/PartsMesh.ts'

const trianglesOf = (geometry: BufferGeometry) => (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
const wood = buildWood()
const metal = buildMetal()
/** The real space of a cartridge. The labels are thinner than the gap around it. */
const spaceOf = ({ x, z }: LanePoint, y: number = CARTRIDGE.above) =>
  new Box3(new Vector3(x - CARTRIDGE.width / 2, y, z - CARTRIDGE.depth / 2), new Vector3(x + CARTRIDGE.width / 2, y + CARTRIDGE.height, z + CARTRIDGE.depth / 2)).expandByScalar(-0.05)
const furniture = [...boxesOf(wood.form).slice(1), ...boxesOf(metal.fixed)]
/** The panel is the first piece of the brass. */
const panelEnd = (metal.fixed.userData['parts'] as { end: number }[])[0]?.end ?? 0
const inTheWay = (space: Box3) => furniture.filter((box) => box.intersectsBox(space)).map(({ min, max }) => [min.toArray(), max.toArray()])

void test('nothing is in the way of the row while it moves', () => {
  for (const direction of ['left', 'right'] as const) {
    for (let time = 0; time <= 1; time += 1 / 60) {
      const { row, closed } = planStep(direction, time, false)
      for (const place of [{ x: placeX(0), z: LANE_Z.open }, ...row, ...closed, { x: placeX(PLACES - 1), z: LANE_Z.open }]) assert.deepEqual(inTheWay(spaceOf(place)), [], JSON.stringify([direction, time, place]))
    }
  }
})

void test('a cartridge goes through the tunnel behind the slot, and the space for the next letter is free', () => {
  const y = SLOT.bottom + (SLOT.height - CARTRIDGE.height) / 2
  // The panel is one piece around the slot, so its box doesn't count. The rim of the slot counts with each of its triangles.
  const [, ...others] = boxesOf(metal.fixed)
  const position = metal.fixed.getAttribute('position')
  const order = [...(metal.fixed.index?.array ?? [])]
  const triangles = Array.from({ length: order.length / 3 }, (_, at) => order.slice(at * 3, at * 3 + 3)).filter(([corner = 0]) => corner >= panelEnd)
    .map((corners) => new Box3().setFromPoints(corners.map((corner) => new Vector3().fromBufferAttribute(position, corner))))
  for (let z = FRONT_Z + CARTRIDGE.depth; z >= FRONT_Z - CARTRIDGE.depth / 2; z -= 1) {
    const space = spaceOf({ x: SLOT.x, z }, y)
    assert.deepEqual(triangles.filter((box) => box.intersectsBox(space)).map(({ min, max }) => [min.toArray(), max.toArray()]), [], String(z))
  }
  const deepest = Math.max(...others.filter((box) => box.min.x < SLOT.x && box.max.x > SLOT.x && box.max.y > y + 10 && box.min.y < y + 10 && box.max.z < FRONT_Z - 40).map((box) => box.max.z))
  assert.ok(FRONT_Z - CARTRIDGE.depth - deepest >= 52, String(deepest))
})

void test('the set and the rack stay in their places on the cabinet, and nothing is so far in front that a cartridge on its way touches it', () => {
  const all = [...boxesOf(wood.form), ...boxesOf(metal.fixed), ...boxesOf(buildGlass()), ...buildPrinted().flatMap(({ geometry }) => boxesOf(geometry))].reduce((sum, box) => sum.union(box), new Box3())
  assert.ok(all.min.x >= SET.left - 0.01 && all.max.x <= RACK.left + RACK.width + 0.01, JSON.stringify(all))
  assert.ok(all.min.y >= -0.01 && all.max.y <= SET.height + 0.01, JSON.stringify(all))
  assert.ok(all.max.z < -14 && all.min.z > -167, JSON.stringify(all))
  const knob = new Box3().setFromArray([...buildKnob().getAttribute('position').array])
  assert.ok(knob.max.z + KNOB.z < -14, String(knob.max.z + KNOB.z))
  const wheel = new Box3().setFromArray([...metal.wheel.getAttribute('position').array])
  assert.ok(wheel.max.z + WHEEL.z < -14 && wheel.max.y + WHEEL.y < CARTRIDGE.above)
})

void test('the case of a letter shows at both edges of its band', () => {
  const bands = buildLetterBands().filter(({ slot }) => slot === 'wrap' || slot === 'ring')
  assert.equal(bands.length, 2)
  for (const { geometry, slot } of bands) {
    const position = geometry.getAttribute('position')
    const corners = Array.from({ length: position.count }, (_, at) => new Vector3().fromBufferAttribute(position, at))
    const reachOf = (axis: 'x' | 'z', half: number) => Math.max(...corners.filter((corner) => Math.abs(corner[axis]) < half).map((corner) => Math.abs(corner[axis])))
    assert.ok(corners.every(({ x, z }) => Math.abs(x) <= CARTRIDGE.width / 2 - 1 || Math.abs(z) <= CARTRIDGE.depth / 2 - 1), slot)
    // It is still a band and not a small label.
    assert.ok(reachOf('x', CARTRIDGE.width / 2) > CARTRIDGE.width / 2 - 1.3 && reachOf('z', CARTRIDGE.depth / 2) > CARTRIDGE.depth / 2 - 2, slot)
  }
})

void test('the flat front of the brass panel has one light', () => {
  const { fixed } = metal
  const [position, normal, { start, end }] = [fixed.getAttribute('position'), fixed.getAttribute('normal'), (fixed.userData['parts'] as { start: number; end: number }[])[0] ?? { start: 0, end: 0 }]
  const front = Math.max(...Array.from({ length: end - start }, (_, at) => position.getZ(start + at)))
  let flat = 0
  for (let first = start; first < end; first += 3) {
    const corners = [first, first + 1, first + 2]
    if (!corners.every((corner) => position.getZ(corner) > front - 1e-3)) continue
    flat++
    assert.ok(corners.every((corner) => normal.getZ(corner) > 0.9999))
  }
  assert.ok(flat > 40, String(flat))
})

void test('the triangles stay in the budget of the room: the book and its rack had 6,608 of them', () => {
  const cartridge = () => buildCartridge().reduce((sum, { geometry }) => sum + trianglesOf(geometry), 0)
  const sums = {
    wood: trianglesOf(wood.form), metal: trianglesOf(metal.fixed), wheel: trianglesOf(metal.wheel), glass: trianglesOf(buildGlass()), knob: trianglesOf(buildKnob()),
    printed: [...buildPrinted(), ...buildReel()].reduce((sum, { geometry }) => sum + trianglesOf(geometry), 0), cartridges: 17 * cartridge(),
  }
  const all = Object.values(sums).reduce((sum, each) => sum + each, 0)
  assert.ok(all < 10_700, JSON.stringify({ ...sums, all }))
})

void test('the collision check finds the pieces of the brass, and each cartridge', () => {
  const mesh = new PartsMesh([[{ geometry: buildMetal().fixed, slot: 'fixed' }], buildCartridge()])
  assert.ok(piecesOf(mesh.geometry).length > 20)
})
