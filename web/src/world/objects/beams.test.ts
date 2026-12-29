import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DataUtils, MathUtils, Vector3, type DataTexture } from 'three'
import { parseDesign } from '../../design/validate.ts'
import { createRoom } from '../room.ts'
import { lampBeam, lightOnTrays, MOON_WIDE, moonBeam } from './beams.ts'
import { ACROSS, BOOK_WHEEL, FILM_WHEEL, trayAt } from './wheelPlan.ts'
import { LIGHT_COMES_MM } from '../depths.ts'
import { WALL_Z } from './parts.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))
const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens, BOOK_WHEEL)
const beamOf = { lamp: () => lampBeam(room, { color: '#ffffff', power: 1, distance: 0.72 }, room.lamp.top - 130), moon: () => moonBeam(room, tokens) }
const beams = { lamp: beamOf.lamp(), moon: beamOf.moon() }
/** The pixels of the picture of the shadows at the best quality. */
const PIXELS = 2048
const WALL = -230

for (const [name, beam] of Object.entries(beams)) {
  beam.updateMatrixWorld()
  beam.target.updateMatrixWorld()
  beam.shadow.updateMatrices(beam)
  const { camera } = beam.shadow
  const placeOf = (x: number, y: number, z: number) => new Vector3(x, y, z).project(camera)

  void test(`the picture of the shadows covers the room: ${name}`, () => {
    for (const [x, y, z] of [0, room.width].flatMap((x) => [[x, 0, WALL], [x, room.height, WALL], [x, 0, 0], [x, room.height, 0], [x, room.lamp.top, WALL_Z]] as const)) {
      const place = placeOf(x, y, z)
      assert.ok(Math.max(...place.toArray().map(Math.abs)) <= 1, `${String(x)}, ${String(y)}, ${String(z)}: ${place.toArray().join(', ')}`)
    }
  })

  void test(`only things in the cone of the light are in the picture of its shadows: ${name}`, () => {
    const { position, target, angle } = beam
    const forward = target.position.clone().sub(position)
    const side = new Vector3(0, 1, 0).cross(forward).normalize()
    const axis = new Vector3().crossVectors(forward, side).normalize()
    // The near and the far plane come from the depth of the room.
    const sides = beam.shadow.getFrustum().planes.slice(0, 4)
    const isIn = (turn: number) => sides.every((plane) => plane.distanceToPoint(forward.clone().applyAxisAngle(axis, turn).add(position)) > 0)
    for (const part of [-0.98, 0, 0.98]) assert.ok(isIn(angle * part), `${String(part)} of the angle`)
    for (const part of [-1.05, 1.05]) assert.ok(!isIn(angle * part), `${String(part)} of the angle`)
  })

  void test(`a wall behind one thing alone still gets its shadow: ${name}`, () => {
    // The catalog of elements puts its wall there.
    for (const x of [0, room.width]) for (const y of [0, room.height]) assert.ok(Math.max(...placeOf(x, y, -400).toArray().map(Math.abs)) <= 1)
  })

  void test(`the light beside the room has no step at the edge of its cone: ${name}`, () => {
    const own = beamOf[name as keyof typeof beamOf]()
    own.reachTo({ ...room, ends: { left: -900, right: room.width + 900 } })
    own.updateMatrixWorld()
    own.shadow.updateMatrices(own)
    const { data, width, height } = (own.map as DataTexture).image as unknown as { data: Uint16Array; width: number; height: number }
    const forward = own.target.position.clone().sub(own.position).normalize()
    let step = 0
    for (let row = 0; row < height; row++) {
      let before = { passes: 1, light: 0 }
      for (let column = 0; column < width; column++) {
        const direction = new Vector3(((column + 0.5) / width) * 2 - 1, ((row + 0.5) / height) * 2 - 1, 0.5).unproject(own.shadow.camera).sub(own.position).normalize()
        const passes = MathUtils.smoothstep(direction.dot(forward), Math.cos(own.angle), Math.cos(own.angle * (1 - own.penumbra)))
        const light = passes * DataUtils.fromHalfFloat(data[(row * width + column) * 4] ?? 0)
        if (Math.min(passes, before.passes) < 0.03) step = Math.max(step, Math.abs(light - before.light))
        before = { passes, light }
      }
    }
    assert.ok(step < 0.1, String(step))
  })

  void test(`no edge of a shadow has steps that a person sees: ${name}`, () => {
    const sizes = [0, room.width / 2, room.width].flatMap((x) => [0, room.height / 2, room.height].map((y) => {
      const [from, right, up] = [placeOf(x, y, WALL), placeOf(x + 1, y, WALL), placeOf(x, y + 1, WALL)]
      return Math.max(2 / (from.distanceTo(right) * PIXELS * (name === 'moon' ? MOON_WIDE : 1)), 2 / (from.distanceTo(up) * PIXELS))
    }))
    // The filter is five points wide, so a point of 1.6 mm gives a soft edge without a step.
    assert.ok(Math.max(...sizes) < 1.6, `${String(Math.max(...sizes))} mm`)
    assert.ok(Math.max(...sizes) / Math.min(...sizes) < 1.05, 'The points are larger at one side.')
  })
}

// The trays stand far in front of the shelves. Without this, their spines had nearly twice the light, and a pale title was gone.
for (const [wheelName, wheel] of [['books', BOOK_WHEEL], ['films', FILM_WHEEL]] as const) {
  const shape = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
  // With its trays at the wall, a wheel needs no other light.
  const atWall = { ...wheel, axle: { ...wheel.axle, z: wheel.axle.z - trayAt(wheel, 0, 0).z } }
  const [withWheel, without] = [createRoom(shape, tokens, wheel), createRoom(shape, tokens, atWall)]
  const lights = {
    lamp: (each: typeof withWheel) => lampBeam(each, { color: '#ffffff', power: 1, distance: tokens['light.lamp-distance'] }, each.lamp.rim),
    moon: (each: typeof withWheel) => moonBeam(each, tokens),
  }
  for (const [name, make] of Object.entries(lights)) void test(`a row on a tray has the light of a row at the wall: ${name}, ${wheelName}`, () => {
    const [beam, plain] = [make(withWheel), make(without)]
    /** The light in the direction of a place, at another depth on the same way. */
    const lightAt = (light: typeof beam, [x, y, z]: readonly [number, number, number], depth: number) => {
      light.updateMatrixWorld()
      light.shadow.updateMatrices(light)
      const { data, width, height } = (light.map as DataTexture).image as unknown as { data: Uint16Array; width: number; height: number }
      const at = new Vector3(x, y, z).project(light.shadow.camera)
      const [column, row] = [Math.floor(((at.x + 1) / 2) * width), Math.floor(((at.y + 1) / 2) * height)]
      const way = new Vector3(x, y, z).sub(light.position)
      return DataUtils.fromHalfFloat(data[(row * width + column) * 4] ?? 0) / way.multiplyScalar((depth - light.position.z) / way.z).lengthSq()
    }
    // The two pictures have different frames, so their points are not at the same places.
    const assertSame = (place: readonly [number, number, number], depth: number) => {
      const part = lightAt(beam, place, depth) / lightAt(plain, place, depth)
      assert.ok(Math.abs(part - 1) < 0.01, `${place.map(Math.round).join()}: ${part.toFixed(3)} of the light without trays`)
    }
    for (const tray of [0, 1]) for (const across of [0.1, 0.5, 0.9]) for (const up of [0.1, 0.5, 0.8]) {
      const { y, z } = trayAt(wheel, tray, 0)
      const place = [withWheel.cart.left + ACROSS.board + across * ACROSS.boardWidth, y + up * wheel.load, z] as const
      const part = lightAt(beam, place, z) / lightAt(plain, place, 0)
      assert.ok(Math.abs(part - 1) < 0.02, `tray ${String(tray)}, ${place.map(Math.round).join()}: ${part.toFixed(2)} of the light at the wall`)
      // An open thing in front of the wheel has the whole light.
      for (const light of [beam, plain]) light.comeNear(LIGHT_COMES_MM)
      assertSame(place, z)
      for (const light of [beam, plain]) light.comeNear(0)
    }
    // The bookcase and the crate keep their light.
    for (const [x, y, z] of [[400, 500, 0], [900, 300, 0], [withWheel.crate.x, withWheel.floor + 100, 0]] as const) assertSame([x, y, z], z)
    // The duster hangs beside the shadow of the wheel, where the weaker light ends softly.
    const duster = [withWheel.duster.x, withWheel.duster.y - 80, WALL_Z] as const
    assert.ok(lightAt(beam, duster, WALL_Z) / lightAt(plain, duster, WALL_Z) > 0.65, 'The duster is too dark.')
  })
}

void test('the weaker light on the trays has no edge on the wall at the left of the wheel and above it', () => {
  const { position } = beams.lamp
  const { shareOf, part } = lightOnTrays(room, position)
  /** The light on the wall, as a part of the light without a wheel. */
  const lightAt = (x: number, y: number) => 1 - shareOf(new Vector3(x, y, WALL_Z).sub(position).normalize()) * (1 - part)
  const step = 5
  let least = 1
  const check = (from: readonly [number, number], to: readonly [number, number]) => {
    least = Math.min(least, lightAt(...from), lightAt(...to))
    assert.ok(Math.abs(lightAt(...from) - lightAt(...to)) < 0.04, `The light changes too much at ${from.join(', ')}.`)
  }
  for (let y = 100; y < room.height; y += 20) for (let x = room.cart.left - 300; x < room.cart.left; x += step) check([x, y], [x + step, y])
  const middle = room.cart.left + ACROSS.board + ACROSS.boardWidth / 2
  for (let y = room.wheel.axle.y; y < room.height; y += step) check([middle, y], [middle, y + step])
  assert.ok(least < part + 0.01, 'The light never gets weaker, so this test checks nothing.')
})
