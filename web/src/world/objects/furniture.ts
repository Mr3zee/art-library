import {
  CylinderGeometry,
  LatheGeometry,
  Matrix4,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Tokens } from '../../design/schema.ts'
import type { Room } from '../room.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The depth of the wall behind the furniture. */
export const WALL_Z = -262
/** The wall and the floor go on beyond the furniture, for a very wide or a very high window. */
const BESIDE = 2600
const ABOVE = 2600
/** The height of the painted boards on the lower part of the wall. */
const WAINSCOT = 300

export const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)
export const facing = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationX(Math.PI / 2))
export const lying = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2))
export const points = (profile: readonly (readonly [number, number])[]) => profile.map(([x, y]) => new Vector2(x, y))

/** A turned knob that looks to the reader. */
export function addKnob(brass: SolidBuilder, x: number, y: number, z: number, radius: number) {
  const profile = [[0, 0], [1.05, 0], [1.05, 0.12], [0.62, 0.2], [0.5, 0.35], [0.42, 0.75], [0.7, 1], [1, 1.35], [0.94, 1.75], [0.6, 2.05], [0, 2.15]] as const
  brass.add(new LatheGeometry(points(profile.map(([r, h]) => [r * radius, h * radius] as const)), 24), facing(x, y, z))
}

/** A screw with a slot. */
export function addScrew(brass: SolidBuilder, x: number, y: number, z: number, radius: number, angle: number) {
  brass.add(new SphereGeometry(radius, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), facing(x, y, z).multiply(new Matrix4().makeScale(1, 0.5, 1)), 0.95)
  const slot = new PlaneGeometry(radius * 1.7, radius * 0.34)
  brass.add(slot, at(x, y, z + radius * 0.52).multiply(new Matrix4().makeRotationZ(angle)), 0.12)
}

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
  wood.block({ x: left, y: bookcase.bottom, z: -depth, width, height: baseHeight - 5, depth: depth - 22, bevel, grain: 'x', seed: 11, tint: 0.16 })
  wood.block({ x: left - 3, y: bookcase.bottom, z: -depth, width: width + 6, height: 9, depth: depth + 7, bevel: 1.4, grain: 'x', seed: 12 })
  wood.molding([[7, 9], [5, 10.4], [3.4, 12], [2.6, 14], [-20, 14]].map(([z = 0, y = 0]) => [z, bookcase.bottom + y] as const), left - 3, bookcase.right + 3, 15)
  wood.molding([[-20, -9], [2, -9], [2.4, -8], [4.6, -7], [5, -5.6], [6.6, -5], [6.8, -1], [5.6, 0], [-40, 0]].map(([z = 0, y = 0]) => [z, opening.bottom + y] as const), left - 4, bookcase.right + 4, 13)
  const drawers = drawersOf(room, tokens)
  const first = drawers[0]
  for (const [index, x] of [opening.left, ...bays.map((bay) => bay.right)].entries()) {
    wood.block({ x, y: bookcase.bottom + 12, z: -26, width: stile, height: baseHeight - 20, depth: 25, bevel: 1, grain: 'y', seed: 31 + index })
  }
  if (first) {
    for (const drawer of drawers.slice(1)) {
      wood.block({ x: drawer.x - DRAWER_GAP, y: first.y, z: -26, width: DRAWER_GAP, height: first.height, depth: 22, bevel: 0.6, grain: 'y', seed: 71 })
    }
  }

  // The cornice: a molding with a row of small blocks.
  const top = opening.top
  const step = (bookcase.top - top) / 30
  const profile = [
    [-60, 0], [0.8, 0], [1.6, 0.8], [1.6, 3.6], [3.2, 4.2], [3.4, 5.4], [3.4, 11], [5.4, 11.6], [6, 12.8], [8.6, 15.6], [12, 17.6], [13.6, 18.2], [13.6, 19.8],
    [16.6, 20.4], [17.8, 21.4], [18.2, 23.4], [18.2, 28.2], [17.2, 29.4], [15.4, 30], [-depth, 30],
  ].map(([z = 0, y = 0]) => [z, top + y * step] as const)
  wood.molding(profile, left - 6, bookcase.right + 6, 21)
  for (const x of [left - 6, bookcase.right + 6]) wood.cap(profile, x, x < left ? -1 : 1, 23)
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
      wood.block({ x: left - 4, y, z: -depth - 5, width: bayWidth + 8, height: plank, depth: depth + 1.5, bevel: tokens['radius.wood'], grain: 'x', seed: 211 + bay * 53 + board })
      // The front edge has a rounded lip, which many hands made smooth.
      wood.molding(LIP.map(([z, height]) => [z - 3.6, y + height * plank] as const), left, left + bayWidth, 251 + bay * 53 + board)
    }
  }
  return { wood: wood.build() }
}

const LIP = [[-1, 0.02], [0.8, 0.03], [1.6, 0.08], [1.9, 0.16], [1.9, 0.72], [2.6, 0.78], [3.1, 0.85], [2.9, 0.93], [2, 0.985], [0, 1], [-3, 1]] as const

const DRAWER_GAP = 4

export interface DrawerPlace {
  x: number
  y: number
  width: number
  height: number
}

/** The drawers of the card catalog in the base of the bookcase. */
export function drawersOf(room: Room, tokens: Tokens): DrawerPlace[] {
  const y = room.bookcase.bottom + 15
  const height = tokens['size.base'] - 15 - 10
  const count = Math.max(2, Math.round(room.bayWidth / 110))
  const width = (room.bayWidth - DRAWER_GAP * (count - 1)) / count
  return room.bays.flatMap(({ left }) => Array.from({ length: count }, (_, index) => ({ x: left + index * (width + DRAWER_GAP), y, width, height })))
}

const DRAWER_DEPTH = 130
/** The free space between the first index card of a drawer and its front, where a hand takes the cards out. */
export const DRAWER_FREE_MM = 42

/** One drawer with its index cards. The origin is the lower left corner of its front. */
export function buildDrawer({ width, height }: DrawerPlace, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const paper = new SolidBuilder()
  const w = width - 1
  const h = height - 1
  wood.block({ x: 0.5, y: 0.5, z: -13, width: w, height: h, depth: 11, bevel: 1.6, grain: 'x', seed: 41 })
  wood.block({ x: 5, y: 4, z: -6, width: w - 9, height: h - 7, depth: 6, bevel: 2.4, grain: 'x', seed: 42, tint: 1.04 })
  const side = h * 0.72
  for (const x of [3, w - 6]) wood.block({ x, y: 1.5, z: -DRAWER_DEPTH, width: 4, height: side, depth: DRAWER_DEPTH - 12, bevel: 0.6, grain: 'z', seed: 43, tint: 0.95 })
  wood.block({ x: 3, y: 1.5, z: -DRAWER_DEPTH, width: w - 5, height: 2.5, depth: DRAWER_DEPTH - 12, bevel: 0.4, grain: 'z', seed: 44, tint: 0.9 })
  const cards = Math.floor((DRAWER_DEPTH - 6 - 13 - DRAWER_FREE_MM) / 4.2)
  for (let card = 0; card < cards; card++) {
    const isGuide = card % 7 === 3
    paper.block({ x: 8.5, y: 4, z: -DRAWER_DEPTH + 6 + card * 4.2, width: w - 16, height: side + (isGuide ? 3.4 : -1.2) + ((card * 37) % 5) * 0.16, depth: isGuide ? 0.9 : 2.6, bevel: 0.12, grain: 'x', seed: card, tint: isGuide ? 0.72 : 0.98 })
  }
  // The holder of the paper label, with the pull below it.
  const labelWidth = Math.min(44, w * 0.5)
  const x = w / 2 - labelWidth / 2
  const y = h * 0.5
  addFrame(brass, x, y - 1, 0, labelWidth, h * 0.38, 1.3)
  addKnob(brass, w / 2, h * 0.27, 0, Math.min(3.6, tokens['size.base'] * 0.07))
  const label = { x: x + 0.6, y: y - 0.4, width: labelWidth - 1.2, height: h * 0.38 - 1.2 }
  return { wood: wood.build(), brass: brass.build(), paper: paper.build(), label }
}

/** Four thin bars around a paper label. */
export function addFrame(brass: SolidBuilder, x: number, y: number, z: number, width: number, height: number, rim: number) {
  for (const edge of [y, y + height - rim]) brass.block({ x, y: edge, z, width, height: rim, depth: 1.8, bevel: 0.5, grain: 'x', seed: 1 })
  for (const edge of [x, x + width - rim]) brass.block({ x: edge, y, z, width: rim, height, depth: 1.8, bevel: 0.5, grain: 'y', seed: 2 })
}

/** The wallpaper, the painted boards below it, their rails, and the floor. */
export function buildRoom(room: Room) {
  const wall = new SolidBuilder()
  const wainscot = new SolidBuilder()
  const floor = new SolidBuilder()
  const rail = new SolidBuilder()
  const left = -BESIDE
  const right = room.width + BESIDE
  const { floor: ground } = room
  wall.block({ x: left, y: ground + WAINSCOT - 20, z: WALL_Z - 10, width: right - left, height: ABOVE, depth: 10, bevel: 0.1, grain: 'x', seed: 3, tint: 1 })

  // The boards on the wall: frames with fields, a baseboard, and a rail for the backs of the chairs.
  wainscot.block({ x: left, y: ground, z: WALL_Z - 6, width: right - left, height: WAINSCOT, depth: 6, bevel: 0.1, grain: 'x', seed: 5, tint: 0.86 })
  const field = 210
  const phase = room.cart.left - 40
  for (let index = Math.floor((left - phase) / field); phase + index * field < right; index++) {
    const x = phase + index * field
    wainscot.block({ x: x - 17, y: ground + 60, z: WALL_Z, width: 34, height: WAINSCOT - 70, depth: 5, bevel: 1.4, grain: 'y', seed: 7 })
    wainscot.block({ x: x + 34, y: ground + 116, z: WALL_Z, width: field - 68, height: WAINSCOT - 172, depth: 4.4, bevel: 3.4, grain: 'y', seed: 9, tint: 1.04 })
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
    [[0, -16], [5, -15], [6, -12], [6.6, -8], [10, -5], [15, -3], [17, 0], [17.4, 4], [15.6, 7.4], [12, 8.4], [9, 9.4], [8, 12], [4, 14], [0, 14.6]].map(
      ([z = 0, y = 0]) => [WALL_Z + z, ground + WAINSCOT + y] as const,
    ),
    left,
    right,
    6,
  )
  // The picture rail below the ceiling.
  rail.molding(
    [[0, -9], [4, -8], [5, -5], [9, -2.4], [11, 0], [11, 3], [8, 5], [7, 8], [3, 9], [0, 9]].map(([z = 0, y = 0]) => [WALL_Z + z, room.height - 18 + y] as const),
    left,
    right,
    17,
  )

  const plank = 92
  for (let index = 0; index < 22; index++) {
    // The boards have joints at different places.
    const start = left - ((index * 377) % 900)
    for (let part = 0; start + part * 1080 < right; part++) {
      const seed = 60 + index * 7 + part * 3
      floor.block({ x: start + part * 1080, y: ground - 12, z: WALL_Z + index * plank, width: 1079.6, height: 12, depth: plank - 1.6, bevel: 1.5, grain: 'x', seed, tint: 0.8 + ((seed * 53) % 40) / 100 })
    }
  }
  return { wall: wall.build(), wainscot: wainscot.build(), floor: floor.build(), rail: rail.build() }
}

/** The dark places where the furniture stands on the floor. */
export function buildFootShades(room: Room, tokens: Tokens) {
  const flat: BufferGeometry[] = []
  const round: BufferGeometry[] = []
  const depth = tokens['size.board-depth']
  const lay = (geometry: BufferGeometry, x: number, z: number) => geometry.rotateX(-Math.PI / 2).translate(x, room.floor + 0.35, z)
  const width = room.bookcase.right - room.bookcase.left
  flat.push(lay(new PlaneGeometry(width + 150, 130), room.bookcase.left + width / 2, 26))
  for (const { x, z } of wheelsOf(room, tokens)) round.push(lay(new PlaneGeometry(58, 40), x - 3, z + 2))
  round.push(lay(new PlaneGeometry(330, 300), (room.cart.left + room.cart.right) / 2 - 14, -depth / 2))
  const merged = { flat: mergeGeometries(flat), round: mergeGeometries(round) }
  for (const geometry of [...flat, ...round]) geometry.dispose()
  return merged
}

function wheelsOf({ cart }: Room, tokens: Tokens) {
  const post = tokens['size.cart-post']
  return [cart.left, cart.right - post].flatMap((x) => [-post, -tokens['size.board-depth']].map((z) => ({ x: x + post / 2, z: z + post / 2 })))
}

export interface CartPlan {
  /** The visible boards. */
  rows: number
  boards: number
  /** The top and the bottom of the space where the boards are. */
  top: number
  bottom: number
}

/** The cart always has the same boards, also when it has only a few books. */
export function planCart(boards: number, room: Room, tokens: Tokens): CartPlan {
  const { rows } = room.cart
  const bottom = room.floor + tokens['size.caster'] * CASTER_HEIGHT
  return { rows, boards: Math.max(rows, boards), bottom, top: bottom + rows * room.row }
}

/** The wheel and its fork, in parts of the diameter of the wheel. */
const CASTER_HEIGHT = 1.42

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
  // The posts end above the last board. They hold the rail.
  const top = plan.top + 5

  for (const { x, z } of wheelsOf(room, tokens)) {
    // The tire touches the floor.
    const axle = floor + radius
    rubber.add(new TorusGeometry(radius * 0.7, radius * 0.3, 14, 40), at(x, axle, z))
    brass.add(new CylinderGeometry(radius * 0.52, radius * 0.52, radius * 0.34, 28), facing(x, axle, z))
    for (let spoke = 0; spoke < 5; spoke++) {
      const angle = (spoke / 5) * Math.PI * 2
      brass.add(new SphereGeometry(radius * 0.09, 8, 6), at(x + Math.cos(angle) * radius * 0.34, axle + Math.sin(angle) * radius * 0.34, z + radius * 0.18), 0.35)
    }
    brass.add(new CylinderGeometry(radius * 0.16, radius * 0.16, radius * 1.05, 12), facing(x, axle, z))
    // The fork holds the wheel at both sides and turns under a plate.
    for (const side of [-1, 1]) {
      brass.block({ x: x - radius * 0.2, y: axle - radius * 0.2, z: z + side * radius * 0.44 - 0.8, width: radius * 0.4, height: radius * 1.5, depth: 1.6, bevel: 0.5, grain: 'y', seed: 5 })
    }
    brass.block({ x: x - radius * 0.34, y: axle + radius * 1.24, z: z - radius * 0.56, width: radius * 0.68, height: 2, depth: radius * 1.12, bevel: 0.6, grain: 'x', seed: 6 })
    brass.add(new CylinderGeometry(radius * 0.5, radius * 0.5, 2.2, 20), at(x, low - 0.4, z))
  }
  for (const x of [cart.left, cart.right - post]) {
    for (const z of [-post, -depth]) {
      wood.block({ x, y: low, z, width: post, height: top - low, depth: post, bevel: 2, grain: 'y', seed: 401 + Math.round(x + z) })
      // Brass at both ends of a post, and a turned ball on it.
      for (const y of [low - 0.2, top - 9]) brass.block({ x: x - 0.7, y, z: z - 0.7, width: post + 1.4, height: 9, depth: post + 1.4, bevel: 0.8, grain: 'x', seed: 7 })
      brass.add(new LatheGeometry(points([[0, 13], [2.6, 12.4], [5, 10], [5.4, 7.4], [4, 4.6], [2.4, 3.4], [2.4, 2.2], [5.4, 1.4], [5.8, 0], [0, 0]]).reverse(), 24), at(x + post / 2, top, z + post / 2))
    }
    // Slats at the sides keep the books on the cart.
    for (let board = 0; board < plan.rows; board++) {
      for (const share of [0.32, 0.62]) {
        const y = plan.bottom + board * row + plank + share * (row - plank)
        wood.block({ x: x + post / 2 - 2.5, y, z: -depth + post - 2, width: 5, height: 15, depth: depth - 2 * post + 4, bevel: 1.4, grain: 'z', seed: 431 + board })
      }
      for (const z of [-post / 2]) addScrew(brass, x + post / 2, plan.bottom + board * row + plank / 2, z + post / 2, 1.9, x)
    }
  }
  const bar = (y: number, z: number) => {
    brass.add(new CylinderGeometry(2.1, 2.1, cart.right - cart.left - post, 18, 1), lying((cart.left + cart.right) / 2, y, z))
  }
  bar(top - 14, -post / 2)
  bar(top - 14, -depth + post / 2)
  return { wood: wood.build(), brass: brass.build(), rubber: rubber.build() }
}

/** The boards of the cart, which scroll when there are many. */
export function buildCartBoards(room: Room, boards: number, tokens: Tokens) {
  const wood = new SolidBuilder()
  const { cart, row, plank } = room
  const depth = tokens['size.board-depth']
  for (let board = 0; board < boards; board++) {
    const y = -(board + 1) * row
    wood.block({ x: cart.boardLeft - 2, y, z: -depth + 2, width: cart.boardWidth + 4, height: plank, depth: depth - 5.6, bevel: 1.8, grain: 'x', seed: 451 + board })
    wood.molding(LIP.map(([z, height]) => [z - 3.6, y + height * plank] as const), cart.boardLeft, cart.boardLeft + cart.boardWidth, 471 + board)
  }
  return { wood: wood.build() }
}
