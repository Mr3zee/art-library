import { CylinderGeometry, Matrix4, PlaneGeometry, TorusGeometry, TubeGeometry, LineCurve3, QuadraticBezierCurve3, Shape, ShapeGeometry, Vector2, Vector3, type BufferGeometry, type Curve } from 'three'
import type { Tokens } from '../../../design/schema.ts'
import { hash } from '../../../design/noise.ts'
import { DRAW_ORDER } from '../../drawOrder.ts'
import { buildFootShades, buildRoom } from '../../objects/furniture.ts'
import { at, facing, lying, WALL_Z } from '../../objects/parts.ts'
import { DRAWER_DEPTH, type CartPlan, type DrawerPlace } from '../../objects/plans.ts'
import { GRAIN_TILE, SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { wallSheet } from '../../objects/wallSheet.ts'
import type { Room } from '../../room.ts'
import type { FurnitureBuilders } from '../RoomDescription.ts'
import { addSoftBlock } from './forms.ts'
import { BASE, LEG_MM } from './layout.ts'
import { paintOf } from './paints.ts'

const FLAT = { castsShadow: false, receivesShadow: false }
const ABOVE = 2600
/** The petrol paint on the lower part of the wall. */
const DADO_MM = 270
/** The rail covers the lower end of the wallpaper up to this height above the paint. */
const RAIL_TOP_MM = 13.6
const SKIRTING_MM = 48
const PAPER_SEED = 3
/** The rail hides so much of the paper above the end of a row, or the highest points of one more row would show there. */
const PAPER_CUT_MM = 9
const POST = { radius: 8, z: -9.5 }
/** The groove in each board (P-157). A can stands in it and doesn't roll. */
export const GROOVE = { front: 74, back: 122, deep: 3 } as const
/** The end of a board is so far in its round post. */
const INTO_POST_MM = 1.2
/** The tint of the inside of the cabinet: walnut in the shade. */
const DARK = 0.34
/** The frame between the drawers goes so far behind their fronts, and less at the lower side: the box of a drawer is low. */
const BEHIND_FRONT = 2.5
const BELOW_BOX = 1.5

/** A board with rounded edges and the groove, as a closed outline of [z, y]. Its upper side is at `top`. */
function boardOutline(back: number, front: number, top: number, thick: number) {
  const low = top - thick
  const { front: near, back: far, deep } = GROOVE
  return [
    [back, low], [front - 3, low], [front - 0.8, low + 0.9], [front, low + 3], [front, top - 3.4], [front - 0.9, top - 1], [front - 3.4, top],
    [-near + 1.4, top], [-near + 0.4, top - 0.4], [-near, top - 1.4], [-near - 0.5, top - deep + 0.5], [-near - 1.6, top - deep],
    [-far + 1.6, top - deep], [-far + 0.5, top - deep + 0.5], [-far, top - 1.4], [-far - 0.4, top - 0.4], [-far - 1.4, top], [back, top],
  ] as [number, number][]
}

/** The reader sees the end grain of a board beside the round of its post. */
function buildBoard(wood: SolidBuilder, left: number, right: number, top: number, thick: number, depth: number, seed: number) {
  const outline = boardOutline(-depth, 0, top, thick)
  // From the left, the outline is a mirror picture, because Z goes to the right there.
  for (const [x, side] of [[left, 1], [right, -1]] as const) wood.add(new ShapeGeometry(new Shape(outline.map(([z, y]) => new Vector2(side * z, y)))), at(x, 0, 0).multiply(new Matrix4().makeRotationY((-side * Math.PI) / 2)), 0.72, seed)
  wood.molding(outline, left, right, seed, { front: -GROOVE.front, middle: -(GROOVE.front + GROOVE.back) / 2, floor: top - GROOVE.deep })
}

/** The boards and the dark back. The origin is the top of the first board. */
function buildBoards({ row, plank, bays }: Room, rows: number, tokens: Tokens): BufferGeometry {
  const wood = new SolidBuilder()
  const depth = tokens['size.board-depth']
  // The ends of a board are in the sides, and they go a little into the round posts. Without this, the reader looks past the end of the board into the dark.
  const reach = tokens['size.stile'] / 2 - POST.radius + INTO_POST_MM
  bays.forEach(({ left, right }, bay) => {
    for (let board = -1; board < rows; board++) buildBoard(wood, left - reach, right + reach, -(board + 1) * row + plank, plank, depth, 211 + bay * 53 + board)
    // One flat plate for the back of a bay, so the wall never shows.
    wood.block({ x: left - 5, y: -rows * row - 60, z: -depth - 6, width: right - left + 10, height: rows * row + 120, depth: 6, bevel: 0.3, grain: 'y', seed: 131 + bay, tint: DARK })
  })
  return wood.build()
}

/** The sides, the round posts, the base with its sliding door, the legs, and the cornice. */
function buildCabinet(room: Room, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const { bookcase, opening, bays, drawers } = room
  const depth = tokens['size.board-depth']
  const stile = tokens['size.stile']
  const { left, right } = bookcase
  const low = bookcase.bottom + LEG_MM
  const width = right - left
  const sides = [opening.left, ...bays.map((bay) => bay.right)]

  sides.forEach((x, index) => {
    // The side is behind the post, so its front is in the shade.
    wood.block({ x, y: low, z: -depth - 6, width: stile, height: opening.top - low + 4, depth: depth - 13, bevel: 1.4, grain: 'y', seed: 101 + index, tint: 0.74 })
    const middle = x + stile / 2
    wood.addTurned(new CylinderGeometry(POST.radius, POST.radius, opening.top - opening.bottom + 4, 56), at(middle, (opening.top + opening.bottom) / 2, POST.z), 71 + index)
    // The rings are at the ends of the post and beside the boards at rest.
    const heights = Array.from({ length: room.visibleRows + 1 }, (_, board) => opening.bottom + board * room.row).flatMap((y, board) => [...(board > 0 ? [y - 2.5] : []), ...(board < room.visibleRows ? [y + room.plank + 0.5] : [])])
    for (const y of heights) brass.add(turned([[POST.radius - 0.5, -1.7], [POST.radius + 1.3, -1.5], [POST.radius + 1.7, 0], [POST.radius + 1.3, 1.5], [POST.radius - 0.5, 1.7]], 40, 1), at(middle, y, POST.z))
  })

  // The base: a frame, the dark inside, and a board above it.
  addSoftBlock(wood, { x: left - 4, y: low, z: -depth - 6, width: width + 8, height: 13, depth: depth + 9, bevel: 3.4, grain: 'x', seed: 11 })
  addSoftBlock(wood, { x: left - 4, y: opening.bottom - 9, z: -depth - 6, width: width + 8, height: 9, depth: depth + 7.6, bevel: 3, grain: 'x', seed: 13 })
  const inside = { y: low + 12, height: opening.bottom - low - 20, bevel: 0.6, grain: 'x', seed: 14, tint: DARK } as const
  const hollow = -DRAWER_DEPTH - 2
  // Behind the drawers, the inside is hollow. The other part has nothing in it.
  const end = Math.max(left + 4, ...drawers.map(({ x, width: each }) => x + each - BEHIND_FRONT))
  wood.block({ ...inside, x: left + 4, z: -depth, width: end - left - 4, depth: depth + hollow })
  wood.block({ ...inside, x: end, z: -depth, width: right - 4 - end, depth: depth - 19 })
  const frame = { ...inside, z: hollow, depth: -19 - hollow }
  const edges = (from: (drawer: DrawerPlace) => number, to: (drawer: DrawerPlace) => number) => [new Set(drawers.map(from)), new Set(drawers.map(to))].map((each) => [...each].sort((a, b) => a - b)) as [number[], number[]]
  const [lefts, rights] = edges(({ x }) => x + BEHIND_FRONT, ({ x, width: each }) => x + each - BEHIND_FRONT)
  const [lows, tops] = edges(({ y }) => y + BELOW_BOX, ({ y, height }) => y + height - BEHIND_FRONT)
  lefts.forEach((to, index) => {
    const from = index === 0 ? left + 4 : (rights[index - 1] ?? 0)
    wood.block({ ...frame, x: from, width: to - from })
  })
  ;[...lows, inside.y + inside.height].forEach((to, index) => {
    const from = index === 0 ? inside.y : (tops[index - 1] ?? 0)
    wood.block({ ...frame, x: left + 4, y: from, width: end - left - 4, height: to - from })
  })
  for (const [index, x] of sides.entries()) wood.block({ x, y: low + 12, z: -22, width: stile, height: opening.bottom - low - 20, depth: 22, bevel: 1.6, grain: 'y', seed: 31 + index })
  const [front] = drawers
  const last = bays.at(-1)
  if (front && last && bays.length > 1) {
    const [bottom, top] = [low + BASE.below - 3, opening.bottom - BASE.above + 3]
    // The tambour: many thin slats on a cloth. They slide around the corner of the cabinet.
    const count = Math.round((last.right - last.left) / 9.6)
    const slat = (last.right - last.left) / count
    for (let index = 0; index < count; index++) {
      const lean = new Matrix4().makeRotationY(((index * 37) % 11) * 0.5)
      // Both ends are in the frame, so they need no caps.
      wood.addTurned(new CylinderGeometry(slat * 0.5, slat * 0.5, top - bottom, 22, 1, true), at(last.left + (index + 0.5) * slat, (bottom + top) / 2, -7.4).multiply(lean), 300 + (index % 9), 0.94 + (((index * 53) % 7) / 7) * 0.14)
    }
    brass.plate({ x: last.left + 12, y: (bottom + top) / 2 - 26, z: -3.4, width: 9, height: 52, depth: 5.4, bevel: 1.5, round: 4.4, crown: 0.3 })
  }

  // Turned legs with brass feet. The outer ones stand out a little.
  for (const [x, lean] of [[left + 46, -0.13], [(left + right) / 2, 0], [right - 46, 0.13]] as const) {
    for (const z of [-34, -depth + 34]) {
      const foot = at(x + Math.sin(lean) * LEG_MM, bookcase.bottom, z).multiply(new Matrix4().makeRotationZ(lean))
      wood.addTurned(turned([[5, 11], [6, 14], [9.6, 46], [10.4, LEG_MM + 1], [0, LEG_MM + 1]], 32, 2), foot, 41)
      brass.add(turned([[0, 0.7], [4.6, 0.7], [5, 1.4], [5.9, 12], [5.4, 13.4], [4, 13.6]], 32, 1), foot)
    }
  }

  // The cornice: a board, a dark gap with a line of brass, and a wide upper board.
  const { top } = opening
  const rise = (bookcase.top - top) / 30
  addSoftBlock(wood, { x: left - 4, y: top - 0.2, z: -depth - 6, width: width + 8, height: 11 * rise, depth: depth + 8, bevel: 2.6, grain: 'x', seed: 25 })
  wood.block({ x: left + 4, y: top + 10 * rise, z: -depth, width: width - 8, height: 7 * rise, depth: depth - 12, bevel: 0.4, grain: 'x', seed: 24, tint: DARK })
  // The line of brass is a half round bar in the shade of the upper board, so it never is one bright stroke.
  addSoftBlock(brass, { x: left - 5, y: top + 14.4 * rise, z: -depth - 6, width: width + 10, height: 2.4 * rise, depth: depth + 9, bevel: 1.2 * rise, grain: 'x', seed: 2 }, 5)
  addSoftBlock(wood, { x: left - 9, y: top + 16.6 * rise, z: -depth - 6, width: width + 18, height: 13.4 * rise, depth: depth + 17, bevel: 4.4, grain: 'x', seed: 26, tint: 1.08 }, 6)
  return { wood: wood.build(), brass: brass.build() }
}

/** The wall with its paper, the painted lower part with a skirting, and the pale rail between them. */
function buildWalls(room: Room) {
  const wall = new SolidBuilder()
  const dado = new SolidBuilder()
  const rail = new SolidBuilder()
  const { floor, ends: { left, right } } = room
  // A row of the paper starts at the rail, so the paperhanger cut no ring there.
  const paper = new PlaneGeometry(right - left, ABOVE)
  const [position, uv] = [paper.getAttribute('position'), paper.getAttribute('uv')]
  for (let corner = 0; corner < uv.count; corner++) {
    const [x, y] = [position.getX(corner), position.getY(corner) + ABOVE / 2 - RAIL_TOP_MM - 10 + PAPER_CUT_MM]
    uv.setXY(corner, (x / GRAIN_TILE.length - hash(PAPER_SEED, 2, 5)) / 0.1, (y / GRAIN_TILE.width - hash(PAPER_SEED, 3, 5)) / 0.2)
  }
  wall.add(paper, at((left + right) / 2, floor + DADO_MM - 10 + ABOVE / 2, WALL_Z), 1, PAPER_SEED)
  // The skirting board and the rail keep the light away from the paint beside them.
  const dark = [[0, 0.5], [SKIRTING_MM, 0.5], [SKIRTING_MM + 4, 0.7], [SKIRTING_MM + 14, 0.88], [SKIRTING_MM + 44, 1], [DADO_MM - 46, 1], [DADO_MM - 24, 0.84], [DADO_MM - 9, 0.56], [DADO_MM, 0.5]] as const
  dado.add(wallSheet({ left, right, z: WALL_Z, rows: dark.map(([y, shade]) => [floor + y, shade] as const), seed: 5 }), new Matrix4(), 1, 5)
  dado.molding([[0, 0], [13, 0], [13, 34], [12.4, 35.2], [10.4, 35.6], [10.4, 37.6], [9.8, 41], [8, 44.4], [5.4, 46.6], [3.6, 47.4], [0, SKIRTING_MM]].map(([z = 0, y = 0]) => [WALL_Z + z, floor + y] as const), left, right, 6)
  rail.molding([[0, -9], [4.4, -9], [4.4, -6.6], [6.4, -6], [7.4, -4.2], [7.4, -1.4], [9.6, -1.4], [9.6, 0.4], [11.8, 1.4], [13, 3.4], [13.4, 5.8], [13, 8.2], [11.8, 10.2], [9.6, 11.2], [6.8, 11.2], [6.8, 12.6], [4.6, 13.4], [0, RAIL_TOP_MM]].map(([z = 0, y = 0]) => [WALL_Z + z, floor + DADO_MM + y] as const), left, right, 7)
  const pale = rail.build()
  // The brush went along the rail, and the strokes of the paint go along the second coordinate.
  const strokes = pale.getAttribute('uv')
  for (let corner = 0; corner < strokes.count; corner++) strokes.setXY(corner, (strokes.getY(corner) * GRAIN_TILE.width) / GRAIN_TILE.length, (strokes.getX(corner) * GRAIN_TILE.length) / GRAIN_TILE.width)
  return { wall: wall.build(), dado: dado.build(), rail: pale }
}

const WHEEL = 16
const CART_POST = 6.5
/** A little space for a can that the ones beside it push while they make room. */
const CART_WOOD = CART_POST - 0.9
/** The band on a front post, in millimeters: the half of its width, the metal beside its holes, and its place in front of the middle of the post. */
const BAND = { half: 2.1, strip: 1, hole: 2.4, pitch: 7.5, z: CART_WOOD + 0.22 } as const
/** A sleeve slides on a post over the band, and through the clamps of the lever. */
const SLEEVE = { inner: CART_WOOD + 0.26, outer: CART_WOOD + 1, half: 5.5 } as const
/** A cup at each end of a post, open to the boards. The visible part of the band ends in it. */
const CUP = { over: 2, form: [[0, -4], [6.8, -4], [7.7, -3.4], [8, -2.4], [8, 2.6], [7.6, 3], [6.9, 2.8], [6.8, 0]] } as const

/** A bent tube in one plane. Only its bends have many parts, and the lines of the brush go on from part to part. */
function addTube(brass: SolidBuilder, ways: readonly Curve<Vector3>[], radius: number) {
  const long = ways.reduce((all, way) => all + way.getLength(), 0)
  let from = 0
  for (const way of ways) {
    const tube = new TubeGeometry(way, way instanceof LineCurve3 ? 1 : 18, radius, 14)
    const uv = tube.getAttribute('uv')
    const share = way.getLength() / long
    for (let index = 0; index < uv.count; index++) uv.setX(index, from + uv.getX(index) * share)
    from += share
    brass.add(tube, at(0, 0, 0))
  }
}

/** The trolley: turned posts, bows of brass tube with an orange grip, and wheels with thin spokes. */
function buildTrolley(room: Room, plan: CartPlan, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const rubber = new SolidBuilder()
  const grip = new SolidBuilder()
  const { cart, floor } = room
  const depth = tokens['size.board-depth']
  const [first, last] = [cart.left + CART_POST, cart.right - CART_POST]
  const [front, back] = [-CART_POST, -depth + CART_POST]
  const low = floor + 2 * WHEEL + 1
  const top = plan.top + 8
  const middle = (first + last) / 2
  for (const z of [front, back]) {
    for (const x of [first, last]) {
      wood.addTurned(turned([[0, low], [4.4, low], [5, low + 3], [CART_WOOD, low + 60], [CART_WOOD, low + 63], [CART_WOOD, top - 11], [CART_WOOD, top - 8], [CART_WOOD - 0.6, top], [0, top]], 28, 2), at(x, 0, z), 401 + Math.round(x + z))
      // The band of the boards goes into these two cups. The wheel for it is in the post.
      for (const [y, side] of [[low + CUP.over, 1], [plan.top - CUP.over, -1]] as const) {
        const form = CUP.form.map(([r, h]) => [r, h * side] as const)
        brass.add(turned(side === 1 ? form : form.toReversed(), 28, 1), at(x, y, z))
      }
      const hub = floor + WHEEL + 0.4
      rubber.add(new TorusGeometry(WHEEL - 2.4, 2.4, 8, 48), at(x, hub, z))
      brass.add(new TorusGeometry(WHEEL - 5, 0.9, 6, 48), at(x, hub, z))
      for (let spoke = 0; spoke < 5; spoke++) brass.add(new CylinderGeometry(0.55, 0.55, 2 * WHEEL - 9, 6), at(x, hub, z).multiply(new Matrix4().makeRotationZ((spoke * Math.PI) / 5)))
      brass.add(new CylinderGeometry(2.8, 2.8, 7, 20), facing(x, hub, z))
      // A fork holds the axle and ends in the post.
      for (const side of [-1, 1]) brass.plate({ x: x - 2.2, y: hub - 2.4, z: z + side * 4.4 - 0.7, width: 4.4, height: low + 1 - hub + 2.4, depth: 1.4, bevel: 0.5, round: 2, crown: 0.2, corners: 2 })
    }
    // The bow goes from post to post, above the sign.
    const [end, high] = [top - 2, top + 44]
    const corner = 20
    const spot = (x: number, y: number) => new Vector3(x, y, z)
    addTube(brass, [
      new LineCurve3(spot(first, end), spot(first, high - corner)),
      new QuadraticBezierCurve3(spot(first, high - corner), spot(first, high), spot(first + corner, high)),
      new LineCurve3(spot(first + corner, high), spot(last - corner, high)),
      new QuadraticBezierCurve3(spot(last - corner, high), spot(last, high), spot(last, high - corner)),
      new LineCurve3(spot(last, high - corner), spot(last, end)),
    ], 2.7)
    if (z !== front) continue
    grip.add(turned([[2.7, -42], [5.2, -41], [5.7, -38], [5.3, 0], [5.7, 38], [5.2, 41], [2.7, 42]], 48, 3), lying(middle, high, z))
    for (const side of [-1, 1]) brass.add(turned([[2.7, -1.8], [6.4, -1.4], [6.4, 1.4], [2.7, 1.8]], 32, 1), lying(middle + side * 43.6, high, z))
  }
  // The rail of the sign, and one behind the things of each board.
  brass.add(new CylinderGeometry(1.9, 1.9, last - first, 20), lying(middle, plan.top + 5.2, front))
  for (let board = 0; board < plan.rows; board++) brass.add(new CylinderGeometry(1.6, 1.6, last - first, 16), lying(middle, plan.bottom + board * room.row + room.plank + 60, back))
  return { wood: wood.build(), brass: brass.build(), rubber: rubber.build(), grip: grip.build() }
}

function buildTrolleyBoards({ cart, row, plank }: Room, boards: number, tokens: Tokens): BufferGeometry {
  const wood = new SolidBuilder()
  const reach = cart.boardLeft - cart.left - CART_POST - CART_WOOD + INTO_POST_MM
  for (let board = 0; board < boards; board++) buildBoard(wood, cart.boardLeft - reach, cart.boardLeft + cart.boardWidth + reach, -(board + 1) * row + plank, plank, tokens['size.board-depth'], 451 + board)
  return wood.build()
}

/**
 * What moves the boards of the trolley: a band of brass with holes runs up each front post, as a film does, and a sleeve at each end of a board
 * holds this band and slides on the post. The crank pulls the band, so the boards, the sleeves, and the holes move together.
 */
function buildTrolleyCarrier({ cart, row, plank }: Room, boards: number, tokens: Tokens): BufferGeometry {
  const brass = new SolidBuilder()
  const [front, back] = [-CART_POST, -tokens['size.board-depth'] + CART_POST]
  const { half, hole, strip, z } = BAND
  const holes = Math.round(row / BAND.pitch)
  const pitch = row / holes
  const sleeve = (facets: number) => turned([[SLEEVE.inner, -SLEEVE.half], [SLEEVE.outer - 0.3, -SLEEVE.half], [SLEEVE.outer, 0.4 - SLEEVE.half], [SLEEVE.outer, SLEEVE.half - 0.4], [SLEEVE.outer - 0.3, SLEEVE.half], [SLEEVE.inner, SLEEVE.half]], facets, 1)
  const piece = (x: number, y: number, width: number, height: number) => { brass.add(new PlaneGeometry(width, height), at(x, y + height / 2, front + z)) }
  for (const x of [cart.left + CART_POST, cart.right - CART_POST]) {
    // The band goes on above the first board and below the last one, up to the cups.
    for (let part = -1; part <= boards; part++) {
      const low = -(part + 1) * row
      for (const side of [-1, 1]) piece(x + side * (half - strip / 2), low, strip, row)
      for (let each = 0; each < holes; each++) piece(x, low + each * pitch + hole / 2, 2 * (half - strip), pitch - hole)
    }
    for (let board = 0; board < boards; board++) {
      const y = -(board + 1) * row + plank / 2
      brass.add(sleeve(36), at(x, y, front))
      brass.add(sleeve(20), at(x, y, back))
    }
  }
  return brass.build()
}

/** The dark place on the wall behind the phone. */
const phoneShade = ({ bell }: Room) => new PlaneGeometry(150, 190).translate(bell.x - 3, bell.y - 2, WALL_Z + 0.5)

export const furniture: FurnitureBuilders = {
  walls: (room, materials) => {
    const { wall, dado, rail } = buildWalls(room)
    const { floor, plainFloor, ...others } = buildRoom(room)
    for (const geometry of Object.values(others)) geometry.dispose()
    // Most of the wall is behind the furniture. After it, the graphics card computes only the visible part.
    const behind = { castsShadow: false, order: DRAW_ORDER.wall }
    return [
      { ...behind, geometry: wall, material: materials.wall, name: 'wall' },
      { ...behind, geometry: dado, material: materials.wainscot },
      { ...behind, geometry: floor, material: materials.floor, name: 'floor', onlyFor: 'reader' },
      { ...behind, geometry: plainFloor, material: materials.floor, name: 'floor', onlyFor: 'guest' },
      { ...behind, geometry: rail, material: paintOf(materials, 'rail') },
    ]
  },
  cabinet: (room, materials, tokens) => {
    const { wood, brass } = buildCabinet(room, tokens)
    return [
      { geometry: wood, material: materials.wood, name: 'bookcase', order: DRAW_ORDER.bookcase },
      { geometry: brass, material: materials.brass, name: 'bookcase', order: DRAW_ORDER.bookcase },
    ]
  },
  boards: buildBoards,
  cart: (room, plan, materials, tokens) => {
    const { wood, brass, rubber, grip } = buildTrolley(room, plan, tokens)
    return [
      { geometry: wood, material: materials.wood, name: 'cart' },
      { geometry: brass, material: materials.brass, name: 'cart' },
      { geometry: rubber, material: materials.rubber, name: 'cart' },
      { geometry: grip, material: paintOf(materials, 'orange'), name: 'cart' },
    ]
  },
  cartBoards: buildTrolleyBoards,
  cartCarrier: buildTrolleyCarrier,
  shades: (room, { shade, footShade }, tokens) => {
    const { flat, ofReader, ofGuest } = buildFootShades(room, tokens, [phoneShade(room)])
    return [
      { ...FLAT, geometry: flat, material: shade },
      { ...FLAT, geometry: ofReader, material: footShade, onlyFor: 'reader' },
      { ...FLAT, geometry: ofGuest, material: footShade, onlyFor: 'guest' },
    ]
  },
}

