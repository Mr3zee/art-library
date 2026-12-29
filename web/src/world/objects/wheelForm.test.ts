import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Box3, BufferGeometry } from 'three'
import { boxesOf } from './plainShadow.ts'
import { buildCrank, buildPinion, buildStand, buildTray, buildWheels, CRANK, pinionAt, PINION_TEETH, pinionPitchOf, pitchOf, RIM_TEETH, STAND, TOOTH_MM } from './wheelForm.ts'
import { VEIL_Z } from '../depths.ts'
import { ACROSS, BOOK_WHEEL, FILM_WHEEL, reachOf, trayAt, type WheelSize } from './wheelPlan.ts'

const FLOOR = 34
const STEPS = 720
const AIR_MM = 1
const boxOf = (geometry: BufferGeometry) => { geometry.computeBoundingBox(); return geometry.boundingBox as Box3 }

for (const [name, size] of [['books', BOOK_WHEEL], ['films', FILM_WHEEL]] as [string, WheelSize][]) {
  void test(`no tray touches a still part in a full turn: ${name}`, () => {
    // The pins go into the rims. All other parts of a tray stay between the wheels.
    const tray = boxOf(buildTray(size).wood)
    const { wood, brass, rubber } = buildStand(size, -ACROSS.board, FLOOR)
    const still = [wood, brass, rubber].flatMap(boxesOf).filter(({ min, max }) => max.x > tray.min.x - AIR_MM && min.x < tray.max.x + AIR_MM)
    assert.equal(still.length, 1, 'only the axle is between the wheels')
    for (let step = 0; step < STEPS; step++) {
      const { y, z } = trayAt(size, 0, (step / STEPS) * size.trays)
      for (const { min, max } of still) {
        const air = Math.max(min.y - tray.max.y - y, y + tray.min.y - max.y, min.z - tray.max.z - z, z + tray.min.z - max.z)
        assert.ok(air >= 5, `${air.toFixed(1)} to the axle at step ${String(step)}`)
      }
    }
  })

  void test(`the wheels turn between the trays and the legs, and the crank turns free: ${name}`, () => {
    const wheels = [buildWheels(size).wood, buildWheels(size).brass].map(boxOf)
    const legs = boxesOf(buildStand(size, 0, FLOOR).wood).filter(({ max, min }) => max.y > size.axle.y - size.rim && (max.x < ACROSS.board || min.x > ACROSS.wheels[1]))
    const [low, high] = [Math.min(...wheels.map(({ min }) => min.x)), Math.max(...wheels.map(({ max }) => max.x))]
    for (const { min, max } of legs) assert.ok(max.x < low || min.x > high, `a leg from ${min.x.toFixed(1)} to ${max.x.toFixed(1)} is in the way of the wheels from ${low.toFixed(1)} to ${high.toFixed(1)}`)
    const { wood, brass } = buildStand(size, 0, FLOOR)
    const foot = boxesOf(wood).filter(({ max }) => max.y <= FLOOR + STAND.over + STAND.height + 0.1)
    const gearBox = boxesOf(brass).find(({ min, max }) => Math.abs(max.x - min.x - CRANK.box.width) < 0.1)
    assert.ok(gearBox && foot.length > 0 && foot.every((piece) => !piece.intersectsBox(gearBox)), 'the box is not in the foot')
    const gear = boxOf(buildPinion(size))
    assert.ok(gear.min.x > ACROSS.board + ACROSS.boardWidth + ACROSS.end + ACROSS.wing + AIR_MM && gear.max.x < ACROSS.rightLeg, 'the small gear is between the trays and the leg')
  })

  void test(`the shade behind an open thing is in front of the complete wheel at rest: ${name}`, () => {
    // A part in front of the shade stays bright in the dark room, and an open thing goes through it on its way.
    const tray = trayAt(size, 0, 0).z + Math.max(...Object.values(buildTray(size)).flat().map((part) => boxOf(part).max.z))
    const wheels = size.axle.z + Math.max(...Object.values(buildWheels(size)).flat().map((part) => boxOf(part).max.z))
    assert.ok(Math.max(tray, wheels) < VEIL_Z - 2, `a tray comes to ${tray.toFixed(1)}, and the wheels to ${wheels.toFixed(1)}`)
  })

  void test(`the plain shadow of the wheels is inside of them, and each spoke has its own: ${name}`, () => {
    const { wood, brass, shadows } = buildWheels(size)
    const real = [wood, brass].map(boxOf)
    const [reach, sides] = [Math.max(...real.map(({ max }) => max.y)), real.map(({ min, max }) => [min.x, max.x])]
    const [from, to] = [Math.min(...sides.map(([low = 0]) => low)), Math.max(...sides.map(([, high = 0]) => high))]
    const forms = shadows.map(boxOf)
    for (const { min, max } of forms) assert.ok(min.x > from && max.x < to && max.y < reach && max.z < reach, 'a form stands out of the wheels')
    assert.ok(Math.max(...forms.map(({ max }) => max.y)) > reach - TOOTH_MM, 'the shadow is as large as the wheel')
    // A spoke is the only piece of wood that is longer than it is wide and doesn't go around the axle.
    const middles = (boxes: Box3[]) => boxes.filter(({ min, max }) => Math.hypot(min.y + max.y, min.z + max.z) > 100).map(({ min, max }) => [min.y + max.y, min.z + max.z])
    const [seen, thrown] = [middles(boxesOf(wood).filter(({ min, max }) => max.x - min.x > 5)), middles(forms)]
    assert.equal(thrown.length, size.trays * 4)
    for (const [y = 0, z = 0] of thrown) assert.ok(seen.some(([otherY = 0, otherZ = 0]) => Math.hypot(y - otherY, z - otherZ) < 6), 'the shadow of a spoke is beside it')
  })

  void test(`the shadow of the band has each tooth where the room asks for it: ${name}`, () => {
    // The points of the outline: near the teeth, on the side of the crank.
    const radiiOf = (forms: BufferGeometry[]) => forms.flatMap((form) => {
      const at = form.getAttribute('position')
      return Array.from({ length: at.count }, (_, index) => Math.hypot(at.getY(index), at.getZ(index))).filter((radius) => radius > size.rim + TOOTH_MM / 2)
    })
    const { brass, shadows } = buildWheels(size, { hasToothedShadow: true })
    assert.ok(radiiOf(shadows).length >= RIM_TEETH * 2, 'a tooth has no shadow')
    assert.ok(Math.abs(Math.max(...radiiOf(shadows)) - Math.max(...radiiOf([brass]))) < 0.01, 'the teeth of the shadow have another height')
    assert.equal(radiiOf(buildWheels(size).shadows).length, 0)
  })

  void test(`nothing is in the circle of the crank: ${name}`, () => {
    const parts = Object.values(buildCrank())
    const corners = parts.flatMap((part) => { const at = part.getAttribute('position'); return Array.from({ length: at.count }, (_, index) => Math.hypot(at.getX(index), at.getY(index))) })
    const reach = Math.max(...corners)
    const { box, x, y, out } = CRANK
    // Only the ends of the trays come as near to the reader as the crank. The backs stay behind the box.
    assert.ok(x - reach > ACROSS.board + ACROSS.boardWidth + ACROSS.end + AIR_MM, 'the trays go past its left side')
    assert.ok(reachOf(size) - size.board.depth + 3 < box.back, 'the backs stay behind the box')
    const { wood, brass } = buildStand(size, 0, FLOOR)
    // The arm and the grip turn in front of the box.
    for (const piece of [...boxesOf(wood), ...boxesOf(brass)]) assert.ok(piece.max.z < box.front + out - AIR_MM || piece.min.y > y + reach || piece.max.y < y - reach, 'a still part is in front of the box')
    const wheel = boxOf(buildWheels(size).brass)
    const small = boxOf(buildPinion(size))
    const round = [
      { name: 'the rim', side: wheel.max.x, radius: wheel.max.y, ...size.axle },
      { name: 'the small gear', side: small.max.x, radius: small.max.y, ...pinionAt(size) },
    ]
    for (const { name: part, side, radius, y: middle, z } of round) {
      const half = Math.sqrt(reach ** 2 - (x - side) ** 2)
      for (let step = 0; step <= 40; step++) {
        const height = y - half + (step / 40) * 2 * half - middle
        const front = Math.abs(height) < radius ? z + Math.sqrt(radius ** 2 - height ** 2) : z
        assert.ok(front < box.front + out - AIR_MM, `${part} comes to ${front.toFixed(1)}`)
      }
    }
  })

  void test(`the small gear rolls on the rim without a slip: ${name}`, () => {
    const { y, z } = pinionAt(size)
    assert.ok(Math.abs(Math.hypot(y - size.axle.y, z - size.axle.z) - pitchOf(size) - pinionPitchOf(size)) < 1e-9)
    assert.ok(Math.abs(pitchOf(size) / RIM_TEETH - pinionPitchOf(size) / PINION_TEETH) < 1e-9)
    // The same teeth are at the small gear at each whole tray.
    assert.equal(RIM_TEETH % size.trays, 0)
  })
}
