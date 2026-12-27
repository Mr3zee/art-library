import {
  BoxGeometry,
  CylinderGeometry,
  Matrix4,
  PlaneGeometry,
  SphereGeometry,
  type BufferGeometry,
} from 'three'
import type { Tokens } from '../../design/schema.ts'
import { behind, isCut, PICTURE_RAIL_MM, type Room } from '../room.ts'
import { AWAY_SHADE, jointAt, layBoard } from './floorBoard.ts'
import { joinGeometries } from './joinGeometries.ts'
import { addCounter, addLiftShaft, shaftBottom, shaftOf } from './liftForm.ts'
import { FLOOR_MM, JOIST_MM, SHAFT, trapOpening } from './trapdoor.ts'
import { packNormals, roundedMolding } from './roundedMolding.ts'
import { addFrame, addKnob, addRules, addScrew, at, facing, KNOB_ROSE, knobShadow, lying, WALL_Z } from './parts.ts'
import { barShadows } from './plainShadow.ts'
import { CASTER_HEIGHT, DRAWER_DEPTH, DRAWER_FREE_MM, DRAWER_GAP, NEW_CARDS_MM, type CartPlan, type DrawerPlace } from './plans.ts'
import { frontOfBlock, GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'
import { wallSheet } from './wallSheet.ts'

/** The wall goes on above the furniture, for a very high window. */
const ABOVE = 2600
/** The height of the painted boards on the lower part of the wall. */
const WAINSCOT = 300
/** Between two rows of flowers of the wallpaper, as a part of the height of its tile. The picture rail covers this line, so the paperhanger cut no flower there. */
const BETWEEN_ROWS = { share: 0.731, tileMm: 290 }

/** The front of the ledge over the drawers, from its top at the back around to the front. */
const LEDGE = [[-20, -9], [2, -9], [2.4, -8], [4.6, -7], [5, -5.6], [6.6, -5], [6.8, -1], [5.6, 0]] as const

/** The top of the ledge goes so far back, below the first board. */
const LEDGE_BACK = 40

/** The parts of the bookcase that don't scroll: the uprights, the base, and the cornice. */
export function buildCase(room: Room, tokens: Tokens) {
  const wood = new SolidBuilder()
  const { bookcase, opening, bays } = room
  const bevel = tokens['radius.wood']
  const width = bookcase.right - bookcase.left
  const depth = tokens['size.board-depth']
  const stile = tokens['size.stile']
  const { left } = bookcase
  const height = opening.top - opening.bottom

  for (const [index, x] of [opening.left, ...bays.map((bay) => bay.right)].entries()) {
    wood.block({ x, y: opening.bottom - 8, z: -depth - 8, width: stile, height: height + 30, depth: depth + 8, bevel: bevel * 1.3, grain: 'y', seed: 101 + index })
    // Two flat grooves with a bead between them.
    for (const side of [0.3, 0.7]) {
      wood.block({ x: x + stile * side - 1.1, y: opening.bottom + 16, z: -0.8, width: 2.2, height: height - 32, depth: 2, bevel: 1, grain: 'y', seed: 121 + index, tint: 1.06 })
    }
  }

  // The base: a plinth, a frame around the drawers, and a ledge.
  const baseHeight = opening.bottom - bookcase.bottom
  const { drawers, lift } = room
  // The counter of the lift stands in front of the base, with its own plinth and top, so the ones of the base end at its two sides.
  const besideLift = (from: number, to: number) => (lift ? [[from, lift.counter.left - lift.over], [lift.counter.right + lift.over, to]] as const : [[from, to]] as const)
  for (const [from, to] of besideLift(left - 3, bookcase.right + 3)) {
    wood.block({ x: from, y: bookcase.bottom, z: -depth, width: to - from, height: 9, depth: depth + 7, bevel: 1.4, grain: 'x', seed: 12 })
    wood.molding([[7, 9], [5, 10.4], [3.4, 12], [2.6, 14], [-20, 14]].map(([z = 0, y = 0]) => [z, bookcase.bottom + y] as const), from, to, 15)
  }
  for (const [from, to] of besideLift(left - 4, bookcase.right + 4)) wood.molding([...LEDGE, [-LEDGE_BACK, 0] as const].map(([z, y]) => [z, opening.bottom + y] as const), from, to, 13)
  if (lift) {
    addCounter(wood, lift, -LEDGE_BACK)
    // The counter is a little lower, so the ends of the ledge beside it are in the view.
    const profile = [...LEDGE, [-LEDGE_BACK, 0] as const].map(([z, y]) => [z, opening.bottom + y] as const)
    wood.cap(profile, lift.counter.left - lift.over, 1, 13)
    wood.cap(profile, lift.counter.right + lift.over, -1, 13)
  }
  // The ledge goes around the corner to the wall.
  for (const x of [left - 4, bookcase.right]) wood.block({ x, y: opening.bottom - 9, z: -depth, width: 4, height: 9, depth: depth - 20, bevel: 0.8, grain: 'z', seed: 14 })
  const ledge = [...LEDGE, [-20, 0] as const].map(([z, y]) => [z, opening.bottom + y] as const)
  for (const x of [left - 4, bookcase.right + 4]) wood.cap(ledge, x, x < left ? -1 : 1, 14)
  const first = drawers[0]
  // Its ends are behind the sides of the bookcase: at the same depth, the two of them would show through each other.
  const [darkLeft, darkRight] = [left + 1, bookcase.right - 1]
  // The dark inside of the base has a hole for each drawer with its cards.
  const dark = (x: number, y: number, z: number, right: number, top: number) => {
    wood.block({ x, y, z, width: right - x, height: top - y, depth: -22 - z, bevel: 0.6, grain: 'x', seed: 11, tint: 0.16 })
  }
  const [low, high] = [bookcase.bottom, opening.bottom - 0.4]
  if (!first) dark(darkLeft, low, -depth, darkRight, high)
  else {
    const inside = -DRAWER_DEPTH - 2
    dark(darkLeft, low, -depth, darkRight, first.y)
    dark(darkLeft, first.y + first.height, -depth, darkRight, high)
    wood.block({ x: darkLeft, y: first.y, z: -depth, width: darkRight - darkLeft, height: first.height, depth: depth + inside, bevel: 0.6, grain: 'x', seed: 11, tint: 0.16 })
    const edges = [darkLeft, ...drawers.flatMap(({ x, width: each }) => [x, x + each]), darkRight]
    for (let index = 0; index < edges.length; index += 2) dark(edges[index] ?? left, first.y, inside, edges[index + 1] ?? left, first.y + first.height)
  }
  // The ends of the base are boards too.
  for (const [index, x] of [left - 1.2, bookcase.right - 2].entries()) {
    wood.block({ x, y: bookcase.bottom + 7, z: -depth, width: 3.2, height: baseHeight - 13, depth: depth - 2, bevel: 0.8, grain: 'z', seed: 37 + index })
  }
  for (const [index, x] of [opening.left, ...bays.map((bay) => bay.right)].entries()) {
    wood.block({ x, y: bookcase.bottom + 12, z: -26, width: stile, height: baseHeight - 20, depth: 25, bevel: 1, grain: 'y', seed: 31 + index })
  }
  if (first) {
    for (const drawer of drawers.slice(1)) {
      wood.block({ x: drawer.x - DRAWER_GAP, y: first.y, z: -26, width: DRAWER_GAP, height: first.height, depth: 22, bevel: 0.6, grain: 'y', seed: 71 })
    }
    // The post between the last drawer and the counter.
    const last = drawers.at(-1)
    if (lift && last) wood.block({ x: last.x + last.width, y: first.y, z: -26, width: lift.counter.left + 1 - last.x - last.width, height: first.height, depth: 22, bevel: 0.6, grain: 'y', seed: 72 })
  }

  // The cornice: a molding with a row of small blocks.
  const top = opening.top
  const step = (bookcase.top - top) / 30
  const profile = [
    [-6, 0], [0.8, 0], [1.6, 0.8], [1.6, 3.6], [3.2, 4.2], [3.4, 5.4], [3.4, 11], [5.4, 11.6], [6, 12.8], [8.6, 15.6], [12, 17.6], [13.6, 18.2], [13.6, 19.8],
    [16.6, 20.4], [17.8, 21.4], [18.2, 23.4], [18.2, 28.2], [17.2, 29.4], [15.4, 30], [-depth, 30],
  ].map(([z = 0, y = 0]) => [z, top + y * step] as const)
  wood.molding(profile, left - 6, bookcase.right + 6, 21)
  for (const x of [left - 6, bookcase.right + 6]) wood.cap(profile, x, x < left ? -1 : 1, 23)
  // The dark underside of the top, from the front edge of the cornice. Without it, the wall shines through above the boards while they move.
  wood.block({ x: left, y: top - 0.02, z: -depth - 6, width, height: 8, depth: depth + 2, bevel: 0.6, grain: 'x', seed: 24, tint: 0.4 })
  const count = Math.floor(width / 13)
  for (let index = 0; index < count; index++) {
    wood.block({ x: left + (index + 0.2) * (width / count), y: top + 5.6 * step, z: 2, width: (width / count) * 0.6, height: 5.2 * step, depth: 4.4, bevel: 0.6, grain: 'y', seed: index })
  }
  return { wood: wood.build() }
}

/** The boards and the back of the bookcase. They scroll, and the origin is the top of the first board. */
export function buildBoards(room: Room, rows: number, tokens: Tokens) {
  const wood = new SolidBuilder()
  const { row, plank, bays, bayWidth } = room
  const depth = tokens['size.board-depth']
  const total = rows * row
  for (const [bay, { left }] of bays.entries()) {
    // The back is made of upright boards with a bead between them.
    const strips = Math.round(bayWidth / 88)
    for (let strip = 0; strip < strips; strip++) {
      const isFirst = strip === 0
      const isLast = strip === strips - 1
      // The outer strips go behind the uprights, so no light comes through at the corner.
      wood.block({ x: left + (strip * bayWidth) / strips - (isFirst ? 5 : 0), y: -total - 60, z: -depth - 6, width: bayWidth / strips - 0.7 + (isFirst || isLast ? 5 : 0), height: total + 120, depth: 6, bevel: 1.5, grain: 'y', seed: 131 + bay * 11 + strip, tint: 0.62 })
    }
    for (let board = -1; board < rows; board++) {
      const y = -(board + 1) * row
      // The lip goes a little lower than the board, so nobody sees the corner of the board behind the round end of the lip.
      wood.block({ x: left - 4, y: y + 0.06 * plank, z: -depth - 5, width: bayWidth + 8, height: 0.94 * plank, depth: depth + 1.5, bevel: tokens['radius.wood'], grain: 'x', seed: 211 + bay * 53 + board })
      // The front edge has a rounded lip, which many hands made smooth.
      const lip = LIP.map(([z, height]) => [z - 3.6, y + height * plank] as const)
      const [from, to, seed] = [left - 4, left + bayWidth + 4, 251 + bay * 53 + board]
      wood.add(roundedMolding(lip, from, to, LIP_ROUND_MM), new Matrix4(), 1, seed)
    }
  }
  return { wood: packNormals(wood.build()) }
}

/** The radius at the ends of the lip. */
const LIP_ROUND_MM = 1.1
/** The front of a board from its lower side to its top. Each point is there some hundred times, so it has no point that nobody sees. */
const LIP = [[-0.5, 0.025], [1.5, 0.07], [1.9, 0.16], [1.9, 0.72], [2.6, 0.78], [3.1, 0.88], [2, 0.985], [-3, 1]] as const

/** How far the brass of a post is in the space of the books. */
const RIM_BESIDE_MM = 0.15

/** From one index card of a drawer to the next one. */
const CARD_STEP_MM = 1.9
/** The guides between the cards. Each one has its tab beside the tab before it. */
const GUIDE = { each: 9, tabs: 4, above: 3.4 }

/** The index cards that are in a drawer all the time, with a guide between some of them. @param frontMm the thickness of the front */
export function addOldCards(paper: SolidBuilder, { x, y, width, height }: DrawerPlace, frontMm: number) {
  const cards = Math.floor((DRAWER_DEPTH - 6 - frontMm - DRAWER_FREE_MM - NEW_CARDS_MM) / CARD_STEP_MM)
  for (let card = 0; card < cards; card++) {
    const isGuide = card % GUIDE.each === 4
    const z = -DRAWER_DEPTH + 6 + card * CARD_STEP_MM
    // Nobody pushes all cards down to the same line, and none is cut as straight as the next one.
    const high = height - 1.2 + ((card * 37) % 5) * 0.2
    const aside = (((card * 23) % 7) - 3) * 0.12
    const tint = isGuide ? 0.72 : 0.92 + ((card * 29) % 6) * 0.015
    const thick = isGuide ? 0.9 : 1.1
    if (card === cards - 1) paper.block({ x: x + 0.4 + aside, y, z, width: width - 0.8, height: high, depth: thick, bevel: 0.12, grain: 'x', seed: card, tint })
    // Only the upper edge of the other cards is in sight, so they are plain boxes.
    else paper.add(new BoxGeometry(width - 0.8, high, thick), at(x + aside + width / 2, y + high / 2, z + thick / 2), tint, card)
    // The reader sees the front of the first card.
    if (card === cards - 1) addRules(paper, { left: x + 1.4 + aside, right: x + width - 1.4 + aside, top: y + high, bottom: y, z: z + thick })
    if (!isGuide) continue
    const tab = (width - 4) / GUIDE.tabs
    paper.block({ x: x + 2 + (Math.floor(card / GUIDE.each) % GUIDE.tabs) * tab, y: y + high - 1, z, width: tab - 1, height: GUIDE.above + height + 1 - high, depth: 0.9, bevel: 0.3, grain: 'x', seed: card, tint })
  }
}

/** The width of the brass frame around a label, in millimeters. */
const LABEL_RIM = 1.3
/**
 * The label lies close behind the front of its frame. The reader looks at the drawers from above, so a frame far in front of the paper covers
 * more of its upper part, and the letters in the middle of the paper aren't in the middle of the part that shows.
 */
const LABEL_Z = 1.15

/** One drawer with its index cards. The origin is the lower left corner of its front. */
export function buildDrawer({ width, height }: DrawerPlace, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const paper = new SolidBuilder()
  const w = width - 1
  const h = height - 1
  wood.block({ x: 0.5, y: 0.5, z: -13, width: w, height: h, depth: 11, bevel: 1.6, grain: 'x', seed: 41 })
  const field = { x: 5, y: 4, z: -6, width: w - 9, height: h - 7, depth: 6, bevel: 2.4, grain: 'x', seed: 42, tint: 1.04 } as const
  wood.block(field)
  const side = h * 0.72
  for (const x of [3, w - 6]) wood.block({ x, y: 1.5, z: -DRAWER_DEPTH, width: 4, height: side, depth: DRAWER_DEPTH - 12, bevel: 0.6, grain: 'z', seed: 43, tint: 0.95 })
  wood.block({ x: 3, y: 1.5, z: -DRAWER_DEPTH, width: w - 5, height: 2.5, depth: DRAWER_DEPTH - 12, bevel: 0.4, grain: 'z', seed: 44, tint: 0.9 })
  // The new index cards and their guide stand in front of the old ones.
  addOldCards(paper, { x: 8.5, y: 4, width: w - 16, height: side }, 13)
  // The holder of the paper label, with the pull below it.
  const labelWidth = Math.min(44, w * 0.5)
  const x = w / 2 - labelWidth / 2
  const y = h * 0.5
  addFrame(brass, x, y - 1, 0, labelWidth, h * 0.38, LABEL_RIM)
  const bars = barShadows(brass.build())
  const knob = Math.min(3.6, tokens['size.base'] * 0.07)
  addKnob(brass, w / 2, h * 0.27, 0, knob)
  wood.contact({ x: w / 2, y: h * 0.27, z: 0, radius: knob * KNOB_ROSE * 0.97, reach: knob * 0.8, bottom: field.y + field.bevel }, frontOfBlock(field))
  const label = { x: x + 0.6, y: y - 0.4, width: labelWidth - 1.2, height: h * 0.38 - 1.2, z: LABEL_Z }
  return { wood: wood.build(), brass: brass.build(), brassShadow: [...bars, knobShadow(w / 2, h * 0.27, 0, knob)], paper: paper.build(), label }
}

/** The wallpaper, the painted boards below it, their rails, and the floor. The plain floor has no trapdoor: it is for a room without a crate. */
export function buildRoom(room: Room) {
  const wall = new SolidBuilder()
  const wainscot = new SolidBuilder()
  const floor = new SolidBuilder()
  const plainFloor = new SolidBuilder()
  const rail = new SolidBuilder()
  const { floor: ground, ends: { left, right } } = room
  // Without a column, the last boards go over the end, where nobody sees them.
  const [first, last] = [isCut(room, 'left') ? left : -Infinity, isCut(room, 'right') ? right : Infinity]
  const railY = room.height - PICTURE_RAIL_MM
  const paperY = ground + WAINSCOT - 20
  wall.add(wallSheet({ left, right, z: WALL_Z, rows: [[paperY, 1], [paperY + ABOVE, 1]], seed: 3, from: { x: left, y: railY - BETWEEN_ROWS.share * BETWEEN_ROWS.tileMm } }), new Matrix4(), 1, 3)

  // The boards on the wall: frames with fields, a baseboard, and a rail for the backs of the chairs.
  wainscot.block({ x: left, y: ground, z: WALL_Z - 6, width: right - left, height: WAINSCOT, depth: 6, bevel: 0.1, grain: 'x', seed: 5, tint: 0.86 })
  const field = 210
  const phase = room.cart.left - 40
  for (let index = Math.floor((left - phase) / field); phase + index * field < right; index++) {
    const middle = phase + index * field
    for (const { from, to, ...form } of [
      { from: middle - 17, to: middle + 17, y: ground + 60, height: WAINSCOT - 70, depth: 5, bevel: 1.4, seed: 7 },
      { from: middle + 34, to: middle + field - 34, y: ground + 116, height: WAINSCOT - 172, depth: 4.4, bevel: 3.4, seed: 9, tint: 1.04 },
    ]) {
      const x = Math.max(from, first)
      const width = Math.min(to, last) - x
      if (width > 0) wainscot.block({ ...form, x, z: WALL_Z, width, grain: 'y' })
    }
    // Beside the field, the upright strips of the frame have their grain upright too.
    for (const [from, to] of [[middle + 17, middle + 34], [middle + field - 34, middle + field - 17]] as const) {
      const [x, end] = [Math.max(from, first), Math.min(to, last)]
      if (end <= x) continue
      const [low, high] = [ground + 96, ground + WAINSCOT - 40]
      const strip = new PlaneGeometry(end - x, high - low)
      const uv = strip.getAttribute('uv')
      for (let corner = 0; corner < uv.count; corner++) uv.setXY(corner, (uv.getY(corner) * (high - low)) / (GRAIN_TILE.length * 0.1), (uv.getX(corner) * (end - x)) / (GRAIN_TILE.width * 0.2))
      wainscot.add(strip, at((x + end) / 2, (low + high) / 2, WALL_Z + 0.25), 0.9, 11 + (((index % 7) + 7) % 7))
    }
  }
  for (const y of [ground + 60, ground + WAINSCOT - 40]) {
    wainscot.block({ x: left, y, z: WALL_Z, width: right - left, height: 36, depth: 4.8, bevel: 1.4, grain: 'x', seed: 8 })
  }
  wainscot.molding(
    [[17, 0], [17, 44], [16, 47], [11.4, 49.6], [10.6, 53], [8, 56], [7.4, 60], [5, 63.4], [0, 64.4]].map(([z = 0, y = 0]) => [WALL_Z + z, ground + y] as const),
    left,
    right,
    5,
  )
  wainscot.molding(
    [[0, -18], [3.4, -18], [3.4, -14.8], [5.2, -14.2], [6.8, -12], [7.4, -9], [9.8, -9], [9.8, -6.6], [12.4, -5.4], [14.6, -3.4], [15.8, -0.8], [17.4, -0.8], [17.4, 4.6], [16.8, 6.4], [15.2, 7.2], [10.4, 7.6], [10.4, 9.4], [8.8, 11.6], [6, 13.2], [3, 13.8], [0, 14.6]].map(
      ([z = 0, y = 0]) => [WALL_Z + z, ground + WAINSCOT + y] as const,
    ),
    left,
    right,
    6,
  )
  // The picture rail below the ceiling.
  rail.molding(
    [[0, -9], [4, -8], [5, -5], [9, -2.4], [11, 0], [11, 3], [8, 5], [7, 8], [3, 9], [0, 9]].map(([z = 0, y = 0]) => [WALL_Z + z, room.height - PICTURE_RAIL_MM + y] as const),
    left,
    right,
    17,
  )

  const plank = 92
  const { lift } = room
  const holes = [trapOpening(room), ...(lift ? [shaftOf(lift)] : [])]
  for (let index = 0; index < 22; index++) {
    // The boards have joints at different places.
    const start = left - ((index * 377) % 900)
    for (let part = 0; start + part * 1080 < right; part++) {
      const seed = 60 + index * 7 + part * 3
      const board = { left: Math.max(first, jointAt(start + part * 1080, holes)), right: Math.min(last, jointAt(start + (part + 1) * 1080, holes)), back: WALL_Z + index * plank, front: WALL_Z + (index + 1) * plank - 1.6 }
      if (board.right <= board.left) continue
      const look = { top: ground, thickness: FLOOR_MM, seed, tint: 0.76 + ((seed * 53) % 40) / 83 }
      layBoard(floor, board, holes, { ...look, isAtWall: index === 0 })
      // This floor goes to the graphics card while the door to a friend is open, so it is as light as possible.
      layBoard(plainFloor, board, [], { ...look, isClear: true })
    }
  }
  addShaft(floor, room)
  if (lift) addLiftShaft(floor, lift, FLOOR_MM)
  return { wall: wall.build(), wainscot: wainscot.build(), floor: floor.build(), plainFloor: plainFloor.build(), rail: rail.build() }
}

/** The thickness of the walls of a shaft. */
const WALL_MM = 4
/** The brightness of the beams under the ends of the cut boards. */
const JOIST_TINT = 0.3

/**
 * The dark shaft under the trapdoor of the crate: a frame of beams under the boards, and below it only the dark. Its left side has space for books that lean while they fall. They
 * need this space only far down, so the shaft gets wide below the one of the lift. */
function addShaft(floor: SolidBuilder, room: Room) {
  const { left, right, back, front } = trapOpening(room)
  const under = room.floor - FLOOR_MM - JOIST_MM
  const side = (x: number, z: number, width: number, depth: number, light: number, { high, low }: { high: number; low: number }) => {
    const grain = width > depth ? 'x' : 'z'
    floor.block({ x, y: low, z, width, height: high - low, depth, bevel: 0.2, grain, seed: 91, tint: 0.02 })
    if (high < under) return
    const beam = new BoxGeometry(width, JOIST_MM, depth)
    const [points, normals, uv] = [beam.getAttribute('position'), beam.getAttribute('normal'), beam.getAttribute('uv')]
    for (let index = 0; index < points.count; index++) {
      // As on the cut boards: the lamp shines flat along the beam, and its own direction would give each pore a white streak.
      normals.setXYZ(index, 0, 1, 0)
      uv.setXY(index, (width > depth ? points.getX(index) : points.getZ(index)) / (GRAIN_TILE.length * 0.1), points.getY(index) / (GRAIN_TILE.width * 0.2))
    }
    floor.add(beam, new Matrix4().makeTranslation(x + width / 2, room.floor - FLOOR_MM - JOIST_MM / 2, z + depth / 2), JOIST_TINT * light, 90)
  }
  const [wide, to, bottom] = [left - SHAFT.lean, right + SHAFT.side, room.floor - SHAFT.depth]
  const { lift } = room
  const beside = lift ? { from: Math.max(wide, shaftOf(lift).right + WALL_MM + 0.5), low: shaftBottom(lift) } : { from: wide, low: bottom }
  for (const { from, ...part } of [{ from: beside.from, high: under, low: beside.low }, ...(beside.low > bottom ? [{ from: wide, high: beside.low, low: bottom }] : [])]) {
    side(from - WALL_MM, back - WALL_MM, WALL_MM, front - back + 2 * WALL_MM, 1, part)
    side(to, back - WALL_MM, WALL_MM, front - back + 2 * WALL_MM, AWAY_SHADE, part)
    side(from, back - WALL_MM, to - from, WALL_MM, 1, part)
    side(from, front, to - from, WALL_MM, 1, part)
  }
  // The roof of the wide part.
  if (beside.from > wide) floor.block({ x: wide - WALL_MM, y: beside.low - WALL_MM, z: back - WALL_MM, width: beside.from - wide, height: WALL_MM, depth: front - back + 2 * WALL_MM, bevel: 0.2, grain: 'x', seed: 91, tint: 0.02 })
}

/**
 * The dark places where the furniture stands on the floor, and where metal lies on the wall. A friend's room has fewer things, so there is one
 * geometry for each kind of reader, and each one is one draw call.
 *
 * @param more places of the things that only the own room has
 */
export function buildFootShades(room: Room, tokens: Tokens, more: readonly BufferGeometry[] = []) {
  const flat: BufferGeometry[] = []
  const round: BufferGeometry[] = []
  const own: BufferGeometry[] = [...more]
  const depth = tokens['size.board-depth']
  const lay = (geometry: BufferGeometry, x: number, z: number) => geometry.rotateX(-Math.PI / 2).translate(x, room.floor + 0.35, z)
  const width = room.bookcase.right - room.bookcase.left
  flat.push(lay(new PlaneGeometry(width + 150, 130), room.bookcase.left + width / 2, 26))
  const { lift } = room
  if (lift) flat.push(lay(new PlaneGeometry(lift.counter.right - lift.counter.left + 70, 130), (lift.counter.left + lift.counter.right) / 2, lift.counter.front + 26))
  for (const { x, z } of wheelsOf(room, tokens)) round.push(lay(new PlaneGeometry(58, 40), x - 3, z + 2))
  round.push(lay(new PlaneGeometry(330, 300), (room.cart.left + room.cart.right) / 2 - 14, -depth / 2))
  // The plate of the bell and the rosette of the hook lie on the wallpaper.
  const bell = behind(room, room.bell.x, room.bell.y, WALL_Z)
  round.push(new PlaneGeometry(52, 82).translate(bell.x - 2, bell.y + 9, WALL_Z + 0.5))
  const hook = behind(room, room.duster.x, room.duster.y, WALL_Z)
  own.push(new PlaneGeometry(38, 38).translate(hook.x - 1.5, hook.y + 7, WALL_Z + 0.5))
  own.push(lay(new PlaneGeometry(tokens['size.crate-width'] * 1.9, 330), room.crate.x - 6, -14))
  const merged = { flat: joinGeometries(flat), ofReader: joinGeometries([...round, ...own]), ofGuest: joinGeometries(round) }
  for (const geometry of [...flat, ...round, ...own]) geometry.dispose()
  return merged
}

function wheelsOf({ cart }: Room, tokens: Tokens) {
  const post = tokens['size.cart-post']
  return [cart.left, cart.right - post].flatMap((x) => [-post, -tokens['size.board-depth']].map((z) => ({ x: x + post / 2, z: z + post / 2 })))
}

/** The profiles of a tire and of the disc in it, in parts of the radius of the wheel: a flat tread, and a dish with a rim. */
const TIRE = [[0.5, -0.2], [0.62, -0.27], [0.76, -0.26], [0.79, -0.22], [0.83, -0.25], [0.94, -0.19], [1, -0.1], [1, 0.1], [0.94, 0.19], [0.83, 0.25], [0.79, 0.22], [0.76, 0.26], [0.62, 0.27], [0.5, 0.2]] as const
const HUB = [[0.54, 0], [0.54, 0.24], [0.5, 0.29], [0.45, 0.26], [0.4, 0.16], [0.26, 0.15], [0.2, 0.24], [0, 0.26]] as const

/** The slats of the cart go so far into the posts, with their round ends. */
const SLAT_IN_MM = 4.5

/** The posts of the cart end this far above the books. The rail between them is above the books too, so a high book comes out under it. */
export const CART_POST_MM = 11

/** The library cart: two posts at each side, rails of brass, and casters with rubber tires. */
export function buildCart(room: Room, plan: CartPlan, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const rubber = new SolidBuilder()
  const { cart, row, plank, floor } = room
  const post = tokens['size.cart-post']
  const depth = tokens['size.board-depth']
  const radius = tokens['size.caster'] / 2
  const low = floor + tokens['size.caster'] * CASTER_HEIGHT - 2
  const top = plan.top + CART_POST_MM

  for (const { x, z } of wheelsOf(room, tokens)) {
    // The tire touches the floor.
    const axle = floor + radius
    rubber.add(turned(TIRE.map(([r, h]) => [r * radius, h * radius] as const)), facing(x, axle, z))
    for (const side of [1, -1]) brass.add(turned(HUB.map(([r, h]) => [r * radius, h * radius] as const)), facing(x, axle, z).multiply(new Matrix4().makeRotationX(side === 1 ? 0 : Math.PI)))
    for (let spoke = 0; spoke < 5; spoke++) {
      const angle = (spoke / 5) * Math.PI * 2
      brass.add(new SphereGeometry(radius * 0.09, 8, 6), at(x + Math.cos(angle) * radius * 0.34, axle + Math.sin(angle) * radius * 0.34, z + radius * 0.18), 0.35)
    }
    brass.add(new CylinderGeometry(radius * 0.13, radius * 0.13, radius * 1.05, 16), facing(x, axle, z))
    // The round nut at the front end of the axle.
    brass.add(turned([[radius * 0.2, 0], [radius * 0.2, 0.7], [radius * 0.15, 1.3], [0, 1.6]]), facing(x, axle, z + radius * 0.44 + 0.7))
    // The fork holds the wheel at both sides and turns under a plate.
    for (const side of [-1, 1]) {
      brass.plate({ x: x - radius * 0.27, y: axle - radius * 0.27, z: z + side * radius * 0.44 - 0.8, width: radius * 0.54, height: radius * 1.57, depth: 1.6, bevel: 0.6, round: radius * 0.26, crown: 0.3 })
    }
    brass.block({ x: x - radius * 0.34, y: axle + radius * 1.24, z: z - radius * 0.56, width: radius * 0.68, height: 2, depth: radius * 1.12, bevel: 0.6, grain: 'x', seed: 6, crown: 0.2 })
    brass.add(turned([[0, -1.6], [radius * 0.42, -1.6], [radius * 0.52, -0.9], [radius * 0.52, 0.3], [radius * 0.44, 0.9]]), at(x, low - 0.4, z))
  }
  for (const x of [cart.left, cart.right - post]) {
    for (const z of [-post, -depth]) {
      wood.block({ x, y: low, z, width: post, height: top - low, depth: post, bevel: 2, grain: 'y', seed: 401 + Math.round(x + z) })
      // Brass at both ends of a post, and a turned ball on it.
      for (const [y, rim] of [[low - 0.2, 7], [top - 9, 0]] as const) {
        // Beside the post, the first book of a board touches it, so the brass is only a little wider there.
        const [beside, wide] = [x === cart.left ? 0 : RIM_BESIDE_MM, RIM_BESIDE_MM]
        brass.block({ x: x - (beside || 0.7), y, z: z - 0.7, width: post + 0.7 + wide, height: 9, depth: post + 1.4, bevel: 1.7, grain: 'x', seed: 7, crown: 0.24 })
        // The rolled rim where the cap ends on the wood.
        brass.block({ x: x - (beside || 1.5), y: y + rim, z: z - 1.5, width: post + 1.5 + wide, height: 2.2, depth: post + 3, bevel: 1, grain: 'x', seed: 8, crown: 0.24 })
      }
      brass.add(turned([[0, 0], [5.8, 0], [5.6, 1.2], [2.8, 2], [2.3, 2.8], [2.8, 3.6], [4.6, 5], [5.5, 7.4], [5, 10], [3, 12.2], [0, 13]]), at(x + post / 2, top, z + post / 2))
    }
    // Slats at the sides keep the books on the cart.
    for (let board = 0; board < plan.rows; board++) {
      for (const share of [0.32, 0.62]) {
        const y = plan.bottom + board * row + plank + share * (row - plank)
        wood.block({ x: x + post / 2 - 2.5, y, z: -depth + post - SLAT_IN_MM, width: 5, height: 15, depth: depth - 2 * (post - SLAT_IN_MM), bevel: 1.4, grain: 'z', seed: 431 + board })
      }
      for (const z of [-post / 2]) addScrew(brass, x + post / 2, plan.bottom + board * row + plank / 2, z + post / 2, 1.9, x)
    }
  }
  const bar = (y: number, z: number) => {
    brass.add(new CylinderGeometry(2.6, 2.6, cart.right - cart.left - post, 24, 1), lying((cart.left + cart.right) / 2, y, z))
    // A round flange where the bar goes into a post.
    const flange = () => turned([[2.5, 2.8], [3.1, 2.6], [3.5, 1.6], [4.8, 1.1], [5.2, 0.4], [5.2, -0.2]].reverse() as [number, number][])
    brass.add(flange(), lying(cart.right - post, y, z))
    brass.add(flange(), at(cart.left + post, y, z).multiply(new Matrix4().makeRotationZ(-Math.PI / 2)))
  }
  // The books pass below the rails.
  bar(plan.top + 5.7, -post / 2)
  bar(plan.top + 5.7, -depth + post / 2)
  return { wood: wood.build(), brass: brass.build(), rubber: rubber.build() }
}

const CART_PLANKS = 3
/** The front edge of a board of the cart: a round nose above a bead. */
const CART_LIP = [[-1, 0.02], [0.8, 0.03], [1.9, 0.08], [2.4, 0.17], [2.2, 0.27], [1.2, 0.34], [0.9, 0.39], [1.4, 0.43], [2.6, 0.48], [3.1, 0.6], [3.1, 0.82], [2.7, 0.93], [1.8, 0.985], [0, 1], [-3, 1]] as const

/** The boards of the cart, which scroll when there are many. */
export function buildCartBoards(room: Room, boards: number, tokens: Tokens) {
  const wood = new SolidBuilder()
  const { cart, row, plank } = room
  const depth = tokens['size.board-depth']
  for (let board = 0; board < boards; board++) {
    const y = -(board + 1) * row
    // Three planks with a thin joint between them.
    const all = depth - 5.6
    for (let part = 0; part < CART_PLANKS; part++) {
      wood.block({ x: cart.boardLeft - 2, y, z: -depth + 2 + (part * all) / CART_PLANKS, width: cart.boardWidth + 4, height: plank, depth: all / CART_PLANKS - (part + 1 < CART_PLANKS ? 0.5 : 0), bevel: 1, grain: 'x', seed: 451 + board * 3 + part })
    }
    wood.molding(CART_LIP.map(([z, height]) => [z - 3.6, y + height * plank] as const), cart.boardLeft, cart.boardLeft + cart.boardWidth, 471 + board)
  }
  return { wood: wood.build() }
}
