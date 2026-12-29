import { Matrix4, PlaneGeometry, TorusGeometry, type BufferGeometry } from 'three'
import { buildTent } from '../visit/tentForm.ts'
import { CARD_PAPER, DELIVERY_CARD } from './deliveryCardPlan.ts'
import { buildSheet, PAPER_MM } from './paperSheet.ts'
import type { PartPiece } from './PartsMesh.ts'
import { joinGeometries } from './joinGeometries.ts'
import { at } from './parts.ts'
import { slab, tube } from './shapes.ts'
import { SolidBuilder, type SolidPart } from './SolidBuilder.ts'
import { stringWay, TROLLEY, type DeckBook, type StringPoint } from './trolleyPlan.ts'
import { turned } from './turned.ts'

const { width: WIDTH, back: BACK, front: FRONT, high: HIGH, thick: THICK, wheel: WHEEL, handle: HANDLE, dividers: DIVIDERS, dividerThick: DIVIDER, dividerDepth: DIVIDER_DEPTH, sheet: SHEET } = TROLLEY
const DEPTH = FRONT - BACK

/** The paint of the deck lies in the picture like an unfolded box: the front, the top above it, and one end at the right of the front. */
export const DECK = { width: WIDTH + DEPTH, height: THICK + DEPTH } as const

/**
 * The parts of the trolley with its strings, for `PartsMesh`. X counts from the left end of the deck, Y from the floor, and Z as in the room.
 *
 * The first part is everything that only rolls. Then come the packing slip with its middle at the origin, the delivery card, the wheels around their own
 * axles, and the string of each bundle. All of them are one drawing.
 */
export function buildTrolley(bundles: readonly (readonly DeckBook[])[]): PartPiece[][] {
  return [
    [
      { slot: 'deck', geometry: buildDeck(), hasShadow: true },
      { slot: 'sheet', geometry: buildBackSheet(), hasShadow: true },
      { slot: 'steel', geometry: buildSteel(), hasShadow: true },
      { slot: 'grip', geometry: buildGrip(), hasShadow: true },
      { slot: 'label', geometry: buildLabel() },
      { slot: 'brass', geometry: buildFrame() },
    ],
    [{ slot: 'paper', geometry: buildSheet({ width: SLIP.width, height: SLIP.height, thickness: PAPER_MM.slip, seed: 33, rect: [0, 0, 1, 1] }).translate(-SLIP.width / 2, -SLIP.height / 2, 0) }],
    [{ slot: 'card', geometry: buildCard(), hasShadow: true }],
    ...WHEELS.map((): PartPiece[] => [
      { slot: 'rubber', geometry: buildTire() },
      { slot: 'brass', geometry: buildHub() },
      { slot: 'steel', geometry: buildCap() },
    ]),
    ...bundles.map((books): PartPiece[] => [{ slot: 'twine', geometry: buildString(tiedString(stringWay(books))) }]),
  ]
}

/** The packing slip in units of its own. In the room, it has the scale of the paper that comes to the reader. */
export const SLIP = { width: 150, height: 114 } as const
/** The numbers of the parts. */
export const PART = { body: 0, slip: 1, card: 2, wheels: 3, strings: 7 } as const

/** The numbers of the shades, see `buildShades`. */
export const SHADE = { floor: 0, back: 1, slip: 2 } as const
/** The shade on the bookcase is so much wider than the deck at each side, and so much higher than the books. It is near the bookcase, because the
 * slip leans back on its way and its foot must stay in front of the shade. */
const BACK_SHADE = { around: 56, over: 52, z: 8 } as const

/**
 * The soft shades of the trolley, one drawing for all: on the floor below the deck, on the bookcase behind the load, and under the packing slip while a hand
 * has it. The one on the bookcase is 1 high, and the caller gives it the height of the load.
 */
export function buildShades(): PartPiece[][] {
  const [around, edge] = [10, 3.4]
  return [
    [{ slot: 'shade', geometry: twice((layer) => new PlaneGeometry(WIDTH + 2 * (around + 8 * layer), DEPTH + 2 * (around + 8 * layer)).rotateX(-Math.PI / 2).translate(WIDTH / 2, 0.5 + layer * 0.1, (FRONT + BACK) / 2)) }],
    [{ slot: 'shade', geometry: twice((layer) => new PlaneGeometry(WIDTH + 2 * BACK_SHADE.around, 1).translate(WIDTH / 2, 0.5, BACK_SHADE.z + layer * 0.3)) }],
    [{ slot: 'shade', geometry: new PlaneGeometry(SLIP.width + 2 * edge, SLIP.height + 2 * edge).translate(0.4, -1.4, -0.5) }],
  ]
}

/** Two shades, one in front of the other. The bookcase and the floor get darker below them than a paper makes them. */
const twice = (build: (layer: number) => BufferGeometry) => joinGeometries([build(0), build(1)])

/** The height of the shade on the bookcase. @param load the highest book */
export const backShadeHeight = (load: number) => HIGH + Math.max(load, SHEET.high) + BACK_SHADE.over

/** The axles of the wheels. The two at the back are only seen while the trolley is far beside the eye. */
export const WHEELS = [BACK + 26, FRONT - 16].flatMap((z) => [WHEEL.inset, WIDTH - WHEEL.inset].map((x) => ({ x, y: WHEEL.radius, z })))

/** The delivery card, with its places in the picture as `PartsMesh` reads them. */
function buildCard(): BufferGeometry {
  const card = buildTent(DELIVERY_CARD.width, DELIVERY_CARD.height, { rect: [0, 0, 1, 1], length: CARD_PAPER.height })
  const [uv, places] = [card.getAttribute('uv'), card.getAttribute('pictureRect')]
  for (let index = 0; index < uv.count; index++) uv.setXY(index, places.getX(index), places.getY(index))
  return card
}

/** Gives each point of the deck its place in the unfolded picture. */
function buildDeck(): BufferGeometry {
  const deck = new SolidBuilder().block({ x: 0, y: HIGH - THICK, z: BACK, width: WIDTH, height: THICK, depth: DEPTH, bevel: 1.4, grain: 'x', seed: 71 }).build()
  const [position, normal, uv, tint] = [deck.getAttribute('position'), deck.getAttribute('normal'), deck.getAttribute('uv'), deck.getAttribute('tint')]
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index) - (HIGH - THICK), position.getZ(index)]
    const isTop = Math.abs(normal.getY(index)) > 0.7
    const isEnd = Math.abs(normal.getX(index)) > 0.7
    uv.setXY(index, (isEnd ? WIDTH + FRONT - z : x) / DECK.width, (isTop ? THICK + FRONT - z : y) / DECK.height)
    tint.setX(index, 1)
  }
  return deck
}

/** The sheet with a rib that the press made, so it doesn't bend. Its picture goes from its left lower corner to the right upper one. */
function buildBackSheet(): BufferGeometry {
  const { left, right, high, z, thick } = SHEET
  const [width, bottom] = [right - left, HIGH - 2]
  const sheet = new SolidBuilder()
  sheet.add(slab({ width, height: high, depth: thick, round: [20, 20, 1, 1], bevel: 1 }), new Matrix4().makeTranslation(left, bottom, z))
  sheet.add(slab({ width: width - 36, height: 6, depth: 2.4, round: 3, bevel: 1.1 }), new Matrix4().makeTranslation(left + 18, bottom + high - 30, z + thick - 1))
  const geometry = sheet.build()
  const [position, uv, tint] = [geometry.getAttribute('position'), geometry.getAttribute('uv'), geometry.getAttribute('tint')]
  for (let index = 0; index < position.count; index++) {
    uv.setXY(index, (position.getX(index) - left) / width, (position.getY(index) - bottom) / high)
    tint.setX(index, 1)
  }
  return geometry
}

/** The tube around the high back, and the rivets that hold the sheet. */
function addBackTube(steel: SolidBuilder) {
  const { left, right, high, z, thick, tube: radius } = SHEET
  const [top, middle] = [HIGH + high - 2, z + thick / 2]
  const straight = Array.from({ length: 13 }, (_, step) => [left + 26 + ((right - left - 52) * step) / 12, top, middle] as const)
  const post = (x: number) => [HIGH - 2, HIGH + 60, HIGH + 120, top - 60, top - 26].map((y) => [x, y, middle] as const)
  steel.add(tube([...post(left), [left + 2, top - 13, middle], [left + 7, top - 6, middle], [left + 14, top - 1.5, middle], ...straight, [right - 14, top - 1.5, middle], [right - 7, top - 6, middle], [right - 2, top - 13, middle], ...post(right).reverse()], radius, 3), new Matrix4())
  for (const x of RIVETS) steel.add(turned([[2.6, 0], [2.2, 0.9], [0, 1.5]]), new Matrix4().makeRotationX(Math.PI / 2).setPosition(left + x, top - RIVET_DOWN, z + thick))
}

/** The rivets of the sheet, from its left end, and how far they are below its upper edge. */
export const RIVETS = Array.from({ length: 8 }, (_, index) => 24 + (index * (SHEET.right - SHEET.left - 48)) / 7)
export const RIVET_DOWN = 12

/** How much the hands and the books polish the steel here, from 0 to 1. */
function polishAt(x: number, y: number, z: number): number {
  const nearHand = (middle: number) => Math.exp(-(((x - middle) / 70) ** 2))
  if (y > HIGH + SHEET.high - 8 && z < SHEET.z + 12 && x > SHEET.left) return 0.25 + 0.75 * Math.max(nearHand(120), nearHand(312))
  if (x < HANDLE.x + 9 && y > HIGH) return 0.15 + 0.85 * Math.max(0, (y - HIGH) / HANDLE.high) ** 3
  const divider = DIVIDERS.find((each) => Math.abs(x - each.x) < 8)
  if (divider && y > HIGH + 2 && z > SHEET.z + 12) return 0.2 + 0.7 * Math.min(1, (y - HIGH) / divider.high) ** 2
  return y < HIGH ? 0.1 : 0.3
}

/** The picture of the steel goes from dull to polished, and its other side has the fine marks. */
function polish(steel: BufferGeometry): BufferGeometry {
  const [position, uv, tint] = [steel.getAttribute('position'), steel.getAttribute('uv'), steel.getAttribute('tint')]
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    // The marks go up and down along the piece, so they never start again with a hard line.
    const along = ((x + y + z) / 160) % 2
    uv.setXY(index, polishAt(x, y, z), along > 1 ? 2 - along : along)
    tint.setX(index, 0.5 + 0.5 * tint.getX(index))
  }
  return steel
}

/** The plates between the bundles, the tube of the handle, the frame of the back, and the carriers of the wheels. */
function buildSteel(): BufferGeometry {
  const steel = new SolidBuilder()
  const depth = DEPTH - DIVIDER_DEPTH.back - DIVIDER_DEPTH.front
  for (const { x, high } of DIVIDERS) {
    // The plate stands across the deck: its broad sides look to the books.
    const plate = slab({ width: depth, height: high, depth: DIVIDER, round: [16, 16, 1, 1], bevel: 1 })
    steel.add(plate, new Matrix4().makeRotationY(Math.PI / 2).setPosition(x + DIVIDER, HIGH, FRONT - DIVIDER_DEPTH.front))
    // The foot of the plate is screwed onto the deck.
    steel.block({ x: x - (x > WIDTH / 2 ? 0 : 5), y: HIGH, z: FRONT - DIVIDER_DEPTH.front - depth, width: DIVIDER + 5, height: 1.6, depth, bevel: 0.4, grain: 'z', seed: 72 })
  }
  const [back, front] = [BACK + HANDLE.back, FRONT - HANDLE.front]
  const top = HIGH + HANDLE.high - HANDLE.grip
  const bend = 16
  steel.add(tube([
    [HANDLE.x, HIGH - 4, back], [HANDLE.x, HIGH + 40, back], [HANDLE.x, top - bend * 2, back], [HANDLE.x, top - bend, back], [HANDLE.x, top - 3, back + 5], [HANDLE.x, top, back + bend],
    [HANDLE.x, top, front - bend], [HANDLE.x, top - 3, front - 5], [HANDLE.x, top - bend, front], [HANDLE.x, top - bend * 2, front], [HANDLE.x, HIGH + 40, front], [HANDLE.x, HIGH - 4, front],
  ], HANDLE.radius, 4), new Matrix4())
  for (const z of [back, front]) steel.add(turned([[0, 0], [8, 0], [8, 1.6], [HANDLE.radius + 1.2, 3.4], [HANDLE.radius + 0.4, 9], [HANDLE.radius - 1, 9]]), at(HANDLE.x + 3, HIGH, z))
  for (const { x, z } of WHEELS) {
    steel.block({ x: x - 13, y: HIGH - THICK - 2, z: z - 11, width: 26, height: 2.4, depth: 22, bevel: 0.5, grain: 'x', seed: 73 })
    // The fork stands beside the wheel.
    for (const side of [-1, 1]) steel.block({ x: x - 5, y: WHEEL.radius - 4, z: z + side * (WHEEL.wide / 2 + 1.6) - 0.9, width: 10, height: HIGH - THICK - WHEEL.radius + 3, depth: 1.8, bevel: 0.4, grain: 'y', seed: 74 })
  }
  addBackTube(steel)
  return polish(steel.build())
}

/** The wooden sleeve on the handle, where the hands of the porter are. */
function buildGrip(): BufferGeometry {
  const [back, front] = [BACK + HANDLE.back + 20, FRONT - HANDLE.front - 20]
  const long = front - back
  const { grip } = HANDLE
  const sleeve = turned([[0, 0], [grip - 1.6, 0], [grip, 1.8], [grip, long * 0.3], [grip + 0.5, long / 2], [grip, long * 0.7], [grip, long - 1.8], [grip - 1.6, long], [0, long]])
  const grain = new SolidBuilder()
  grain.add(sleeve, new Matrix4().makeRotationX(Math.PI / 2).setPosition(HANDLE.x, HIGH + HANDLE.high - grip, back))
  const geometry = grain.build()
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) uv.setXY(index, (position.getZ(index) - back) / long, 0.5 + Math.atan2(position.getX(index) - HANDLE.x, position.getY(index) - HIGH - HANDLE.high + grip) / (2 * Math.PI))
  return geometry
}

/** The paper of the label in its brass frame, on the front of the deck. */
function buildLabel(): BufferGeometry {
  const { left, width, height } = TROLLEY.label
  const paper = slab({ width, height, depth: 0.6, round: 0.4, bevel: 0.1, steps: 1 }).translate(left, HIGH - THICK / 2 - height / 2, FRONT + 0.7)
  const [position, uv] = [paper.getAttribute('position'), paper.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) uv.setXY(index, (position.getX(index) - left) / width, (position.getY(index) - (HIGH - THICK / 2 - height / 2)) / height)
  return paper
}

function buildFrame(): BufferGeometry {
  const { left, width, height } = TROLLEY.label
  const frame = new SolidBuilder()
  const [wide, thick] = [2.2, 1.8]
  const bottom = HIGH - THICK / 2 - height / 2
  const bar = { z: FRONT, depth: thick, bevel: 0.6, seed: 75 }
  frame.block({ ...bar, x: left - wide, y: bottom - wide, width: width + 2 * wide, height: wide + 0.6, grain: 'x' })
  frame.block({ ...bar, x: left - wide, y: bottom + height - 0.6, width: width + 2 * wide, height: wide + 0.6, grain: 'x' })
  for (const x of [left - wide, left + width - 0.6]) frame.block({ ...bar, x, y: bottom, width: wide + 0.6, height, grain: 'y' })
  return frame.build()
}

const lying = () => new Matrix4().makeRotationX(Math.PI / 2)

/** The tire is around the axle, which goes to the reader. */
function buildTire(): BufferGeometry {
  const tire = new SolidBuilder()
  const half = WHEEL.wide / 2
  tire.add(turned([[WHEEL.radius * 0.6, -half], [WHEEL.radius - 1.6, -half], [WHEEL.radius, -half + 1.8], [WHEEL.radius, half - 1.8], [WHEEL.radius - 1.6, half], [WHEEL.radius * 0.6, half]]), lying())
  return tire.build()
}

/** The disc of the wheel with its spokes. They show that it turns. */
function buildHub(): BufferGeometry {
  const hub = new SolidBuilder()
  const half = WHEEL.wide / 2
  hub.add(turned([[0, -half + 1.4], [WHEEL.radius * 0.62, -half + 1.4], [WHEEL.radius * 0.62, half - 2.4], [0, half - 2.4]]), lying())
  for (let spoke = 0; spoke < 5; spoke++) {
    const turn = new Matrix4().makeRotationZ((spoke / 5) * 2 * Math.PI)
    hub.add(slab({ width: WHEEL.radius * 0.6, height: 2, depth: 1, round: 0.5, bevel: 0.3, steps: 1 }).translate(0, -1, half - 1.4), turn)
  }
  return hub.build()
}

function buildCap(): BufferGeometry {
  const cap = new SolidBuilder()
  const half = WHEEL.wide / 2
  cap.add(turned([[3.4, half - 2.4], [3.4, half + 0.2], [2.6, half + 1.4], [0, half + 1.8]]), lying())
  return polish(cap.build())
}

type Point3 = readonly [x: number, y: number, z: number]

/** The lines of a string. The tied one and the open one have the same number of points, so one goes over into the other. */
interface StringLines {
  /** From the knot to the left front corner of the bundle, and from the right one back to it. */
  front: readonly (readonly Point3[])[]
  /** Along the sides and the back, one line for each part. */
  around: readonly (readonly Point3[])[]
  loops: readonly (readonly Point3[])[]
  ends: readonly (readonly Point3[])[]
  knot: Point3
  /** Nothing is left of the knot. */
  isOpen: boolean
}

const STRING_RADIUS = 0.95
/** The points of a line between the knot and a corner. */
const FRONT_POINTS = 8
/** The knot of a bow and its loops, in the plane of the spines. The knot is at the origin. */
const BOW = {
  loops: [
    [[0, 0, 0], [-8, 9, 2.4], [-19, 13, 3], [-21, 5, 2.4], [-11, 0.6, 1.6], [0, 0, 0.6]],
    [[0, 0, 0], [8, 9, 2.4], [19, 13, 3], [21, 5, 2.4], [11, 0.6, 1.6], [0, 0, 0.6]],
  ],
  ends: [
    [[0, 0, 0.6], [-4, -8, 1.8], [-6, -18, 1.4], [-10, -29, 0.8]],
    [[0, 0, 0.6], [4, -7, 1.8], [5, -17, 1.4], [10, -27, 0.8]],
  ],
} as const

/** The string is so far in front of the thing behind it. */
const STRING_OUT = STRING_RADIUS + 0.3

/** The corners of the string from the knot around the bundle and back, a little outside of the books. */
function cornersOf(way: readonly StringPoint[]): Point3[] {
  return way.map(({ x, z }) => [x + Math.sign(x) * STRING_OUT, 0, z === 0 ? STRING_OUT : z - STRING_OUT])
}
const pairsOf = (corners: readonly Point3[]) => corners.slice(1).map((corner, index) => [corners[index] ?? corner, corner] as const)

/**
 * The string around one bundle with its bow. The origin is the knot, on the line of the spines.
 *
 * @param way the points of the string behind the spines, from the left front corner of the bundle to the right one, as `stringWay` gives them
 */
export function tiedString(way: readonly StringPoint[]): StringLines {
  const corners = cornersOf(way)
  const [left, right] = [corners[0], corners.at(-1)]
  // A string is tight, so it is straight between two corners.
  const straight = ([x, y, z]: Point3) => Array.from({ length: FRONT_POINTS }, (_, index): Point3 => [(x * index) / (FRONT_POINTS - 1), y, z])
  const forward = (points: readonly Point3[]) => points.map(([x, y, z]): Point3 => [x, y, z + STRING_OUT])
  return {
    front: left && right ? [straight(left), straight(right).reverse()] : [],
    around: pairsOf(corners),
    loops: BOW.loops.map(forward),
    ends: BOW.ends.map(forward),
    knot: [0, 0, STRING_OUT + 0.8],
    isOpen: false,
  }
}

/**
 * The same string after a pull on its bow. It lies on the deck around the foot of the books, and a loose loop and the two ends hang over the front edge. So the
 * reader sees it from the front, where a string on the deck is only a thin line. It hangs beside the label and the word on the front.
 *
 * The origin is on the deck, at the line of the spines and the middle of the bundle.
 *
 * @param hang the middle of these parts, from the middle of the bundle
 */
export function openString(way: readonly StringPoint[], hang: number): StringLines {
  const [deck, front] = [STRING_RADIUS + 0.15, TROLLEY.spines + STRING_RADIUS + 0.2]
  const corners = cornersOf(way).map(([x, , z]): Point3 => [x, deck, z])
  const [left, right] = [corners[0], corners.at(-1)]
  /** From there along the edge to a corner, without a straight part. */
  const loose = ([x, , z]: Point3, from: number, turn: number) => Array.from({ length: FRONT_POINTS }, (_, index): Point3 => {
    const share = index / (FRONT_POINTS - 1)
    const wave = Math.sin(share * 9 + turn) * Math.sin(share * Math.PI)
    return [from + (x - from) * share, deck, 3.9 + (z - 3.9) * share ** 4 + wave * 1.3]
  })
  /** Over the edge and down. The string is stiff, so it is a little away from the edge itself. @param points to the side and down from the edge */
  const over = (x: number, points: readonly (readonly [number, number])[]) => points.map(([aside, down]): Point3 => [hang + x + aside, down === 0 ? deck : -down, down === 0 ? TROLLEY.spines - 1.6 : down < 1 ? front + 0.5 : front])
  return {
    front: left && right ? [loose(left, hang - 3, 0.6), loose(right, hang + 3, 2.9).reverse()] : [],
    around: pairsOf(corners),
    // One loop hangs, and the other one lies on the edge of the deck.
    loops: [
      over(-7, [[0, 0], [-1, 0.6], [-3.4, 10], [1.8, 16.5], [5.4, 0.6], [4.4, 0]]),
      [[-2, 4], [3, 2.6], [9, 3], [11, 4.6], [6, 5.4], [0, 4.6]].map(([x = 0, z = 0]): Point3 => [hang + x, deck, z]),
    ],
    ends: [over(2.5, [[0, 0], [0.6, 0.6], [0.4, 11], [3.4, 21.5]]), over(6, [[0, 0], [1.4, 0.6], [3.8, 6], [3.4, 12.5]])],
    knot: [hang, deck, TROLLEY.spines - 2],
    isOpen: true,
  }
}

export function buildString({ front, around, loops, ends, knot, isOpen }: StringLines): BufferGeometry {
  const string = new SolidBuilder()
  const line = (points: readonly Point3[], parts: number) => { string.add(tube(points, STRING_RADIUS, parts, 6), new Matrix4()) }
  for (const points of front) line(points, 2)
  for (const points of around) line(points, 1)
  for (const points of [...loops, ...ends]) line(points, 5)
  string.add(new TorusGeometry(1.5, 1.3, 8, 14), at(...knot))
  const geometry = string.build()
  if (!isOpen) return geometry
  // All points of the open knot are inside of the string. A smaller ring would have fewer points than the one of the tied string.
  const position = geometry.getAttribute('position')
  const { start } = (geometry.userData['parts'] as SolidPart[]).at(-1) ?? { start: position.count }
  for (let index = start; index < position.count; index++) position.setXYZ(index, ...knot)
  return geometry
}
