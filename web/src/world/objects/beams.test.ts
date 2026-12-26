import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { parseDesign } from '../../design/validate.ts'
import { createRoom } from '../room.ts'
import { lampBeam, moonBeam } from './beams.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))
const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)
const beams = { lamp: lampBeam(room, { color: '#ffffff', power: 1, distance: 0.72 }, room.lamp.top - 130), moon: moonBeam(room, tokens) }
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
    for (const x of [0, room.width]) for (const y of [0, room.height]) for (const z of [WALL, 0]) {
      const place = placeOf(x, y, z)
      assert.ok(Math.max(...place.toArray().map(Math.abs)) <= 1, `${String(x)}, ${String(y)}, ${String(z)}: ${place.toArray().join(', ')}`)
    }
  })

  void test(`no edge of a shadow has steps that a person sees: ${name}`, () => {
    const sizes = [0, room.width / 2, room.width].flatMap((x) => [0, room.height / 2, room.height].map((y) => {
      const [from, right, up] = [placeOf(x, y, WALL), placeOf(x + 1, y, WALL), placeOf(x, y + 1, WALL)]
      return Math.max(2 / (from.distanceTo(right) * PIXELS), 2 / (from.distanceTo(up) * PIXELS))
    }))
    // The filter is five points wide, so a point of 1.6 mm gives a soft edge without a step.
    assert.ok(Math.max(...sizes) < 1.6, `${String(Math.max(...sizes))} mm`)
    assert.ok(Math.max(...sizes) / Math.min(...sizes) < 1.05, 'The points are larger at one side.')
  })
}
