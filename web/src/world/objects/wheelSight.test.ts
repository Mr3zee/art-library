import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../design/validate.ts'
import { frameRoom } from '../framing.ts'
import { createRoom, LENS } from '../room.ts'
import { boxHeights, CRANK, STAND } from './wheelForm.ts'
import { ACROSS, BOOK_WHEEL, endHeightAt, FILM_WHEEL, FRONT_TRAYS, SIGN_MM, trayAt, type WheelSize } from './wheelPlan.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))
const shape = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
const WINDOWS = [[390, 844], [600, 900], [834, 1112], [1000, 600], [1024, 768], [1150, 650], [1440, 900], [1920, 1080], [2560, 1100], [3440, 1440]] as const
/** The width of the scale on the post. */
const SCALE_MM = 6.4
/** The room of the books, and the planned place of the wheel in the room of the films. */
const books = createRoom(shape, tokens, BOOK_WHEEL)
const ROOMS = [['books', BOOK_WHEEL, books.cart.left, books.width], ['films', FILM_WHEEL, 1179, 1530]] as const
type Point = readonly [number, number, number]
/** The things stand at least so far behind the front edge of their board. */
const INSET_MM = 4
/** A flat piece: the axis that it stands across, its place there, and its ranges on the two other axes. */
interface Screen { axis: 0 | 1 | 2; at: number; from: readonly [number, number]; to: readonly [number, number]; topAt?: (z: number) => number }

function screensOf(size: WheelSize, left: number): Screen[] {
  const start = left + ACROSS.board
  const [low, high] = [start - ACROSS.end, start + ACROSS.boardWidth + ACROSS.end]
  const trays = Array.from({ length: size.trays }, (_, tray) => trayAt(size, tray, 0)).flatMap(({ y, z }, tray): Screen[] => {
    const back = z - size.board.depth
    // An end is solid: its outer side and its front edge.
    const ends = [low, high].flatMap((at, side): Screen[] => [
      { axis: 0, at, from: [y - size.board.thickness, back], to: [y + size.back, z], topAt: (depth) => y + endHeightAt(size, (depth - back) / size.board.depth) },
      { axis: 2, at: z, from: [at - side * ACROSS.end, y - size.board.thickness], to: [at + (1 - side) * ACROSS.end, y + endHeightAt(size, 1)] },
    ])
    // The board and the back of a hidden tray are never in front of its own load.
    return tray < FRONT_TRAYS ? [...ends, { axis: 1, at: y, from: [low, back], to: [high, z] }, { axis: 2, at: back, from: [low - ACROSS.wing, y - size.board.thickness], to: [high + ACROSS.wing, y + size.back] }] : ends
  })
  const { y, z } = size.axle
  return [...trays, { axis: 2, at: z, from: [left + SIGN_MM.left, y - SIGN_MM.height / 2], to: [left + SIGN_MM.right, y + SIGN_MM.height / 2] }]
}

function isHidden(eye: Point, point: Point, screens: readonly Screen[], size: WheelSize, left: number): boolean {
  const cut = (axis: 0 | 1 | 2, at: number): Point | null => {
    const share = (at - eye[axis]) / (point[axis] - eye[axis])
    return share > 1e-9 && share < 1 - 1e-7 ? (eye.map((value, index) => value + ((point[index] ?? 0) - value) * share) as unknown as Point) : null
  }
  // The left wheel is closed from its hub to its rim: panels in its middle plane, and the wood of the rim almost up to its right side. A line that is inside of the
  // circle at one of these two places went through the panels or through the rim.
  for (const share of [0.5, 0.9]) {
    const onWheel = cut(0, left + ACROSS.wheels[0] + ACROSS.wheel * share)
    if (onWheel && Math.hypot(onWheel[1] - size.axle.y, onWheel[2] - size.axle.z) <= size.rim) return true
  }
  return screens.some(({ axis, at, from, to, topAt }) => {
    const on = cut(axis, at)
    if (!on) return false
    const [a, b] = on.filter((_, index) => index !== axis) as [number, number]
    return a >= from[0] && a <= (topAt?.(b) ?? to[0]) && b >= from[1] && b <= to[1]
  })
}

/** Points on the outside of the largest load, from the back of the tray to its front edge. */
function pointsOf(size: WheelSize, left: number, tray: number): Point[] {
  const { y, z } = trayAt(size, tray, 0)
  const [columns, rows, layers] = [12, 24, 12]
  const points: Point[] = []
  for (let column = 0; column <= columns; column++) for (let row = 0; row <= rows; row++) for (let layer = 0; layer <= layers; layer++) {
    if (column % columns && row % rows && layer % layers) continue
    points.push([left + ACROSS.board + (column / columns) * ACROSS.boardWidth, y + (row / rows) * size.load + (row === 0 ? 0.01 : 0), z - INSET_MM - (layer / layers) * (size.board.depth - 3 - INSET_MM)])
  }
  return points
}

for (const [name, size, left, width] of ROOMS) {
  void test(`nobody sees a load at the moment when it changes, from any place of the camera: ${name}`, () => {
    const own = createRoom(shape, tokens, size)
    const room = { ...own, width, cart: { ...own.cart, left, right: left + ACROSS.width } }
    const screens = screensOf(size, left)
    const seen: string[] = []
    for (const [windowWidth, windowHeight] of WINDOWS) {
      const { scale, y, stops } = frameRoom(windowWidth, windowHeight, room, tokens)
      const distance = windowHeight / scale / 2 / LENS
      // The camera can also be on its way between two stops.
      const [first, last = 0] = [stops[0], stops.at(-1)]
      for (let step = 0; step <= 8; step++) {
        const eye: Point = [first + ((last - first) * step) / 8, y, distance]
        for (let tray = FRONT_TRAYS; tray < size.trays; tray++) {
          const all = pointsOf(size, left, tray)
          const open = all.filter((point) => !isHidden(eye, point, screens, size, left))
          if (open.length > 0) seen.push(`${String(windowWidth)}x${String(windowHeight)} at ${eye[0].toFixed(0)}, tray ${String(tray)}: ${String(open.length)} of ${String(all.length)}, for example ${open[0]?.map((value) => value.toFixed(0)).join() ?? ''} and ${open.at(-1)?.map((value) => value.toFixed(0)).join() ?? ''}`)
        }
      }
    }
    assert.deepEqual(seen, [])
  })
}

/** Windows that show the whole room, from the narrowest one to a very wide one. 1500x791 has the form of the room, so nothing of it is spare. */
const WHOLE = [[1080, 600], [1080, 900], [1200, 900], [1280, 800], [1366, 768], [1440, 900], [1500, 791], [1920, 1080], [2560, 1100], [3440, 1440]] as const
/** So much wall is beside the box and the post, so that they don't look cut. The grip comes nearer to the edge for a moment in a turn. */
const AIR = { still: 4, crank: 0 }

for (const [name, size, left, width] of ROOMS) {
  void test(`the crank, the counter, and the scale are in the window, and the wheel hides none of them: ${name}`, () => {
    const own = createRoom(shape, tokens, size)
    const room = { ...own, width, cart: { ...own.cart, left, right: left + ACROSS.width } }
    const { box, x, arm, out, grip, gripRadius, post, postWidth } = CRANK
    const [, top] = boxHeights(size, room.floor)
    const reach = arm + gripRadius
    const ends = [
      { part: 'box', side: box.left + box.width, z: box.front },
      { part: 'crank', side: x + reach, z: box.front + out + grip },
      { part: 'post', side: post + postWidth, z: STAND.front },
    ]
    for (const [windowWidth, windowHeight] of WHOLE) {
      const { scale, stops: [eye = 0] } = frameRoom(windowWidth, windowHeight, room, tokens)
      const distance = windowHeight / scale / 2 / LENS
      const inPicture = (side: number, z: number) => eye + (left + side - eye) * (distance / (distance - z))
      const edge = eye + windowWidth / scale / 2
      const window = `${String(windowWidth)}x${String(windowHeight)}`
      for (const { part, side, z } of ends) {
        const air = edge - inPicture(side, z)
        assert.ok(air >= (part === 'crank' ? AIR.crank : AIR.still), `${air.toFixed(1)} beside the ${part} in ${window}`)
      }
      // The upper end of the post is only wood.
      for (let height = top; height <= size.post - 8; height += 5) {
        const rim = size.axle.z + Math.sqrt(Math.max(0, size.rim ** 2 - (size.axle.y - height) ** 2))
        const hidden = inPicture(ACROSS.wheels[1] + ACROSS.wheel, rim) - inPicture(post + (postWidth - SCALE_MM) / 2, STAND.front)
        // The brass of the scale has a free edge of this width beside its marks.
        assert.ok(hidden <= 1.5, `the rim hides ${hidden.toFixed(1)} of the scale at ${height.toFixed(0)} in ${window}`)
      }
    }
  })
}
