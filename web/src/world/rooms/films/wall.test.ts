import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../../design/validate.ts'
import { frameRoom } from '../../framing.ts'
import { CASE, CASE_END, WINDOW } from '../../objects/caseForm.ts'
import { WALL_Z } from '../../objects/parts.ts'
import { freeBelow, hookOf } from '../../objects/ringPlace.ts'
import { planCases, RING_CASES } from '../../objects/ringPlan.ts'
import { TOOTH_MM } from '../../objects/wheelForm.ts'
import { ACROSS, FILM_WHEEL } from '../../objects/wheelPlan.ts'
import { behind, LENS } from '../../room.ts'
import { SET } from './friendsSetPlan.ts'
import { layOutFilmRoom, RECEIVER } from './layout.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../../design/warm-study.design.json', import.meta.url), 'utf8')))
const room = layOutFilmRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)
const WINDOWS = [[390, 844], [600, 900], [834, 1112], [1000, 600], [1150, 650], [1440, 900], [1920, 1080], [2560, 1100], [844, 390], [667, 375]] as const
/** The upper end of the cans in a full crate, and the depths of the crate. */
const CANS = { top: room.floor + 9 + 200, back: -122, front: 80 }
/** The right side of the long plate of the lever, from its axis. */
const LEVER_SIDE = 49

type Seen = readonly [x: number, y: number]

/** What the reader sees in a window, at the stop of the wheel. */
function look(width: number, height: number) {
  const { scale, y, stops } = frameRoom(width, height, room, tokens)
  const [distance, x] = [height / scale / 2 / LENS, stops.at(-1) ?? 0]
  const see = (place: { x: number; y: number; z: number }): Seen => {
    const share = distance / (distance - place.z)
    return [x + (place.x - x) * share, y + (place.y - y) * share]
  }
  const { axle, rim } = FILM_WHEEL
  // The right wheel has teeth.
  const rims = ACROSS.wheels.map((left, wheel) => Array.from({ length: 360 }, (_, degree) => (degree * Math.PI) / 180).flatMap((angle) =>
    [left, left + ACROSS.wheel].map((side) => see({ x: room.cart.left + side, y: axle.y + (rim + wheel * TOOTH_MM) * Math.sin(angle), z: axle.z + (rim + wheel * TOOTH_MM) * Math.cos(angle) }))))
  return { see, rims, first: stops[0] ?? 0, distance, top: y + height / scale / 2 }
}

void test('the names of all ten old labels are free between the lever, the wheel, and a crate full of cans', () => {
  const hook = hookOf(room)
  const { places } = planCases(RING_CASES, freeBelow(room, CANS))
  for (const [width, height] of WINDOWS) {
    const { see, rims } = look(width, height)
    const cans = Math.max(...[CANS.back, CANS.front].map((z) => see({ x: 0, y: CANS.top, z })[1]))
    const plate = see({ x: room.lever.x + LEVER_SIDE, y: room.lever.y - room.lever.below, z: room.lever.z })
    places.forEach(({ x, y, z, turn }, index) => {
      const corner = (across: number, up: number) => see({ x: hook.x + x + across * Math.cos(turn) - up * Math.sin(turn), y: hook.y + y + across * Math.sin(turn) + up * Math.cos(turn), z: hook.z + z })
      // The letters are smaller than the window of the case, and only its edge can be behind a thing.
      const side = tokens['size.label-text'] / 2
      const [low, high] = [WINDOW.y - WINDOW.height / 2, WINDOW.y + WINDOW.height / 2]
      const name = [corner(-side, low), corner(side, low), corner(side, high), corner(-side, high)]
      const heights = name.map(([, at]) => at)
      const wheel = Math.min(...(rims[0] ?? []).filter(([, at]) => at >= Math.min(...heights) && at <= Math.max(...heights)).map(([at]) => at))
      const text = `${String(width)}x${String(height)}, label ${String(index + 1)}`
      assert.ok(Math.max(...name.map(([at]) => at)) < wheel, `${text}: the wheel`)
      if (Math.max(...heights) > plate[1]) assert.ok(Math.min(...name.map(([at]) => at)) > plate[0], `${text}: the lever`)
      assert.ok(Math.min(corner(-CASE.width / 2, CASE_END)[1], corner(CASE.width / 2, CASE_END)[1]) > cans, `${text}: the cans`)
    })
  }
})


/** The phone from its place: the half width of the receiver, its depth, and its upper end while the pointer lifts it. */
const PHONE = { ...RECEIVER, high: 100 }
/** The right end of the sign to the books, from the left side of the cabinet. */
const SIGN_RIGHT = 44 + 102 + 2.4

void test('the phone stands free on the cabinet: below the edge of the window, right of the sign to the books, and 200 mm beside the television', () => {
  assert.ok(room.bell.x + PHONE.side <= room.bookcase.right + SET.left - 200)
  for (const [width, height] of WINDOWS) {
    const { distance, first, top } = look(width, height)
    const text = `${String(width)}x${String(height)}`
    const from = frameRoom(width, height, room, tokens).y
    assert.ok(from + ((room.bell.y + PHONE.high - from) * distance) / (distance - PHONE.z) < top, `${text}: the upper edge`)
    // From the first place of the camera, which shows the left end of the cabinet.
    const seen = (x: number, z: number) => first + ((x - first) * distance) / (distance - z)
    assert.ok(seen(room.bell.x - PHONE.side, PHONE.z) > seen(behind(room, room.bookcase.left + SIGN_RIGHT, room.bookcase.top, WALL_Z).x, WALL_Z), `${text}: the sign`)
  }
})

/** The duster from its hook: its lower end, and the upper end of the round plate of the hook. */
const DUSTER = { low: 161, high: 16 }

void test('the duster, the spare label, and the ring hang one below the other, and the hook of the duster is in each window', () => {
  // Half of the height of a label holder.
  const holder = 8.5
  assert.ok(room.duster.y - DUSTER.low > room.spare.y + holder + 5, 'The duster hangs in front of the label.')
  assert.ok(room.spare.y - holder > hookOf(room).y + 20, 'The label hangs in front of the ring.')
  for (const [width, height] of WINDOWS) {
    const { see, top } = look(width, height)
    assert.ok(see(behind(room, room.duster.x, room.duster.y + DUSTER.high, WALL_Z))[1] < top, `${String(width)}x${String(height)}`)
  }
})
