import { BoxGeometry, CylinderGeometry, Matrix4, type BufferGeometry } from 'three'
import type { LiftPlace } from './liftPlan.ts'
import { FLAP_MM, flapReach, PIN_MM, PIT_MM, PLATFORM, PLAY_MM } from './liftPlan.ts'
import { addScrew, at, facing } from './parts.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

/** The brass on the free edge of a flap. */
const EDGE_MM = 4
/** The wood of a flap lies a little lower than its brass edge. */
const SUNK_MM = 0.4
/**
 * The leaf of a hinge on a flap, and the places of the two hinges from the middle. Both are in front of the way
 * of a shelf label that goes down to another board.
 */
const LEAF = { thick: 0.9, width: 13, on: 15 }
const HINGES = [-0.38, 0.38]
/** The inside of the counter and of the shaft is as dark as the inside of the base. */
const DARK = 0.16
const DEEP = 0.04
export const LINING_MM = 1
/** The top board of the counter, and the front of its edge, from its lower side to its top. */
export const TOP_MM = 9
/** The profile of the front of a top board, as [z, y] from its upper corner. */
type Nose = readonly (readonly [number, number])[]
const NOSE: Nose = [[-3.6, -9], [-3.2, -8], [-1, -7], [-0.6, -5.6], [0.9, -5], [1.1, -1], [0, 0]]
/** The plinth of the counter: the profile of the plinth of the base. */
const PLINTH = { high: 9, out: 4 }

/** The light falls this far into the opening. */
const LIT_MM = 26
/** The felt lies in the platform. A welt goes around it, and the oak shows beside it. */
const FELT = { margin: 8, proud: 0.6, welt: 1.1, face: 0.8 }
/** The picture of the felt covers a square of this size. The reader never comes as near as to the desk, so it is larger than `FELT_TILE` there. */
const FELT_TILE = 48
const rod = (radius: number, long: number) => new CylinderGeometry(radius, radius, long, 14)

/**
 * One flap, shut. The origin is its pin, and the flap goes to the right. The other one is the same piece, turned around by a half turn. It is oak on
 * both sides and at the front, because an open flap shows them, and brass covers its free edge.
 */
export function buildFlap(lift: LiftPlace) {
  const [wood, brass] = [new SolidBuilder(), new SolidBuilder()]
  const { hole } = lift
  const [from, to] = [FLAP_MM + PIN_MM + PLAY_MM, flapReach(lift)]
  const deep = hole.front - hole.back - 2 * PLAY_MM
  const [low, back] = [-PIN_MM - FLAP_MM, -deep / 2]
  brass.block({ x: to - EDGE_MM, y: low, z: back, width: EDGE_MM, height: FLAP_MM, depth: deep, bevel: 0.7, grain: 'z', seed: 2, crown: 0.2 })
  // Two boards with a groove between them.
  for (const [index, z] of [back, 0].entries()) {
    wood.block({ x: from, y: low + SUNK_MM, z, width: to - from - EDGE_MM + 0.5, height: FLAP_MM - 2 * SUNK_MM, depth: deep / 2, bevel: 0.8, grain: 'x', seed: 743 + index })
  }
  for (const share of HINGES) {
    const middle = (share * deep) / 2
    brass.add(new CylinderGeometry(PIN_MM, PIN_MM, LEAF.width + 5, 20), facing(0, 0, middle))
    brass.block({ x: 0, y: -PIN_MM, z: middle - LEAF.width / 2, width: from + LEAF.on, height: LEAF.thick, depth: LEAF.width, bevel: 0.35, grain: 'z', seed: 4, crown: 0.16 })
    for (const side of [-1, 1]) {
      const head = new Matrix4().makeTranslation(from + LEAF.on - 5, -PIN_MM + LEAF.thick - 0.15, middle + side * 3.4).multiply(new Matrix4().makeRotationX(-Math.PI / 2))
      const screws = new SolidBuilder()
      addScrew(screws, 0, 0, 0, 1.5, side + share)
      addTo(brass, screws.build(), head)
    }
  }
  return { wood: wood.build(), brass: brass.build() }
}

/** Puts a finished piece into another builder. `SolidBuilder.add` scales the texture coordinates again, so this undoes it, and it keeps the tint. */
function addTo(target: SolidBuilder, piece: BufferGeometry, matrix: Matrix4) {
  const tint = piece.getAttribute('tint')
  piece.setAttribute('shade', tint)
  piece.deleteAttribute('tint')
  target.add(piece, matrix)
}

/** How far the parts of the crank are in front of the counter. */
const CRANK = { arm: 5, bar: 2.3, pin: 3.4, before: 1.1 }
/** The profile of the grip, from its end near the arm. A long one is a sleeve for the hand, and a short one is a knob for two fingers. */
const SLEEVE = [[1.3, 0], [2.5, 0.2], [3, 1.6], [2.7, 3.2], [3.2, 6], [3.8, 9.6], [3.7, 13], [2.8, 15.8], [1.3, 16.6]] as const
const KNOB = [[1.3, 0], [3.2, 0.2], [3.7, 1], [4.4, 2.6], [4.5, 4], [3.9, 5.4], [2.6, 6.3], [1.3, 6.6]] as const
const LEAST_SLEEVE_MM = 14

/** The crank of the winch, with its grip down. The origin is its axis on the front of the counter. */
export function buildCrank({ crank: { radius, reach } }: LiftPlace) {
  const long = reach - CRANK.arm - CRANK.bar - CRANK.pin
  const [brass, grip] = [new SolidBuilder(), new SolidBuilder()]
  // The plate is round, so it can be a part of the crank that turns.
  brass.add(turned([[0, 0], [9.2, 0], [9.2, 0.7], [8.5, 1.5], [6.4, 1.7], [5.4, 2.5], [4.2, 2.7], [3.4, 3.4], [3.4, CRANK.arm], [0, CRANK.arm]]), facing(0, 0, 0))
  brass.plate({ x: -3, y: -radius - 3, z: CRANK.arm - 0.6, width: 6, height: radius + 6.6, depth: 3, bevel: 0.8, round: 2.9, corners: 8, crown: 0.24 })
  // The nut on the axis.
  brass.add(turned([[0, 0], [2.7, 0], [2.7, 1.2], [2.1, 2], [0, 2.2]], 6), facing(0, 0, CRANK.arm + CRANK.bar))
  brass.add(turned([[0, 0], [2.6, 0], [2.6, 0.7], [1.3, 1.2], [1.2, long + 1.8], [1.9, long + 2.1], [1.8, long + 3], [0, long + CRANK.pin]]), facing(0, -radius, CRANK.arm + CRANK.bar))
  // The grip is around its pin.
  grip.addTurned(turned(long < LEAST_SLEEVE_MM ? KNOB : SLEEVE), facing(0, -radius, CRANK.arm + CRANK.bar + CRANK.before), 23, 0.5)
  // A round plate, a bar, and a rod throw the shadow of the crank. They are inside its pieces.
  const casters = [
    new CylinderGeometry(8.2, 8.2, 0.6, 16).applyMatrix4(facing(0, 0, 0.4)),
    new BoxGeometry(4.8, radius + 3, 2).translate(0, -radius / 2, CRANK.arm + 0.9),
    new CylinderGeometry(1.1, 1.1, long, 8).applyMatrix4(facing(0, -radius, CRANK.arm + CRANK.bar + long / 2)),
  ]
  return { brass: brass.build(), grip: grip.build(), casters }
}

/**
 * The platform: a board with a felt in it. The origin is the middle of the upper side of the felt. Brass covers the front edge.
 *
 * - For a thing that shows its cover, there is a low rail at the back with a felt face, where the thing stands.
 * - For a thing that shows its edge, the felt has the groove of a shelf board.
 */
export const buildPlatform = (lift: LiftPlace) => (lift.shows === 'cover' ? buildRailPlatform(lift) : buildGroovePlatform(lift))

/** The groove is as deep and as wide as the one of a shelf board. The felt lies in it. */
const GROOVE = { half: 24, deep: 3, felt: 0.8 }

function buildGroovePlatform({ hole }: LiftPlace) {
  const [wood, felt, brass] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
  const { play, thick } = PLATFORM
  const [width, deep] = [hole.right - hole.left - 2 * play, hole.front - hole.back - 2 * play]
  const [left, back, front] = [-width / 2, -deep / 2, deep / 2 - 2]
  const { half, deep: low, felt: sheet } = GROOVE
  // The board has the groove too, so the felt has one thickness everywhere.
  const profile = (from: number, to: number, down: number) => [
    [to, -down], [half + 1.6, -down], [half + 0.5, -down - 0.3], [half - 0.6, -low - down + 0.4], [half - 1.8, -low - down],
    [-half + 1.8, -low - down], [-half + 0.6, -low - down + 0.4], [-half - 0.5, -down - 0.3], [-half - 1.6, -down], [from, -down],
  ] as const
  const hollow = (down: number) => ({ front: half, middle: 0, floor: -low - down })
  const { margin } = FELT
  const [start, end, side] = [back + margin, front - margin / 2, width / 2 - margin]
  wood.molding([[back, -thick], [front, -thick], ...profile(back, front, sheet), [back, -thick]], left, -left, 745, hollow(sheet))
  felt.molding([[end, -sheet], ...profile(start, end, 0), [start, -sheet]], -side, side, 5, hollow(0))
  brass.block({ x: left, y: -thick, z: front, width, height: thick - 0.2, depth: 2, bevel: 0.7, grain: 'x', seed: 7, crown: 0.2 })
  for (const x of cordsOf(width)) brass.add(turned([[1.9, 0], [1.8, 0.6], [1.4, 0.8], [1, 0.4], [1, -0.6]]), at(x, -sheet, back + CORD.radius + 2))
  return { wood: wood.build(), felt: shadeFelt(felt.build(), start, end), brass: brass.build() }
}

function buildRailPlatform({ hole }: LiftPlace) {
  const [wood, felt, brass] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
  const { play, thick, rest } = PLATFORM
  const [width, deep] = [hole.right - hole.left - 2 * play, hole.front - hole.back - 2 * play]
  const [left, back, front] = [-width / 2, -deep / 2, deep / 2 - 2]
  const { margin, proud, welt, face } = FELT
  wood.block({ x: left, y: -thick, z: back, width, height: thick - proud, depth: front - back, bevel: 0.8, grain: 'x', seed: 745 })
  const long = width - 2 * rest.beside
  wood.block({ x: left + rest.beside, y: -1, z: back, width: long, height: rest.high + 1, depth: rest.thick - face, bevel: 1.2, grain: 'x', seed: 746 })
  // The welt is a roll around the three free sides of the felt.
  const [side, start, end] = [width / 2 - margin, back + rest.thick, front - margin / 2]
  felt.block({ x: -side, y: -proud, z: start, width: 2 * side, height: proud, depth: end - start, bevel: 0.1, grain: 'x', seed: 5 })
  for (const x of [-side, side]) felt.add(rod(welt, end - start), at(x, -welt, (start + end) / 2).multiply(new Matrix4().makeRotationX(Math.PI / 2)))
  felt.add(rod(welt, 2 * side + 2 * welt), at(0, -welt, end).multiply(new Matrix4().makeRotationZ(Math.PI / 2)))
  felt.block({ x: left + rest.beside + 3, y: 0, z: back + rest.thick - face, width: long - 6, height: rest.high - 3.5, depth: face, bevel: 0.3, grain: 'x', seed: 6 })
  brass.block({ x: left, y: -thick, z: front, width, height: thick - 0.2, depth: 2, bevel: 0.7, grain: 'x', seed: 7, crown: 0.2 })
  // Each cord goes through an eyelet and has its knot below the board, so the winch can pull the felt up to the top of the counter.
  for (const x of cordsOf(width)) brass.add(turned([[2.6, 0], [2.4, 0.6], [1.6, 0.8], [1, 0.4], [1, -0.6]]), at(x, -proud, back + CORD.radius + 2))
  return { wood: wood.build(), felt: shadeFelt(felt.build(), start, end), brass: brass.build() }
}

/** The fibers have one size on the lying and on the standing parts, and the felt gets darker to the rail, where less light comes. */
function shadeFelt(geometry: BufferGeometry, back: number, front: number): BufferGeometry {
  const [position, uv, tint] = [geometry.getAttribute('position'), geometry.getAttribute('uv'), geometry.getAttribute('tint')]
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    uv.setXY(index, x / FELT_TILE, (z - y) / FELT_TILE)
    tint.setX(index, 0.62 + 0.38 * Math.min(1, Math.max(0, (z - back) / (front - back))))
  }
  return geometry
}

/** The longest case leaves little space at the two ends of a wide platform. */
const CORD = { radius: 0.9, fromEnd: 4.2, wide: { from: 300, fromEnd: 2 } }
const cordsOf = (width: number) => [-1, 1].map((side) => side * (width / 2 - (width > CORD.wide.from ? CORD.wide.fromEnd : CORD.fromEnd)))

/** The two cords, one millimeter long, from the platform up. The origin is the one of the platform. They have one color, so the scale stretches no picture. */
export function buildCords({ hole }: LiftPlace) {
  const cords = new SolidBuilder()
  const { play } = PLATFORM
  for (const x of cordsOf(hole.right - hole.left - 2 * play)) cords.add(new CylinderGeometry(CORD.radius, CORD.radius, 1, 12, 1, true), at(x, 0.5, (hole.back - hole.front) / 2 + play + CORD.radius + 2))
  return cords.build()
}

/** The cords go around the winch below the top board. */
export const cordTop = ({ counter }: LiftPlace) => counter.top - TOP_MM

/** The top board of a counter, in parts around the opening. @param back the depth where it meets the furniture @returns the height of its lower side */
export function addCounterTop(wood: SolidBuilder, { counter: { left, right, top, front }, over, hole }: LiftPlace, back: number, profile: Nose = NOSE): number {
  const [outLeft, outRight] = [left - over, right + over]
  const under = top - TOP_MM
  wood.block({ x: outLeft, y: under, z: back, width: outRight - outLeft, height: TOP_MM, depth: hole.back - back, bevel: 0.5, grain: 'x', seed: 701 })
  for (const [index, [from, to]] of ([[outLeft, hole.left], [hole.right, outRight]] as const).entries()) {
    wood.block({ x: from, y: under, z: hole.back, width: to - from, height: TOP_MM, depth: hole.front - hole.back, bevel: 0.5, grain: 'z', seed: 703 + index })
  }
  const nose = profile.map(([z, y]) => [front + over - 1.1 + z, top + y] as const)
  wood.molding([...nose, [hole.front, top]], outLeft, outRight, 705)
  for (const x of [outLeft, outRight]) wood.cap([...nose, [hole.front, top]], x, x === outLeft ? -1 : 1, 705)
  wood.block({ x: outLeft + 0.2, y: under + 0.2, z: hole.front, width: outRight - outLeft - 0.4, height: TOP_MM - 0.6, depth: front - hole.front - 3, bevel: 0.4, grain: 'x', seed: 706 })
  return under
}

/** The counter of the lift. It is a part of the furniture, so it costs no drawing of its own. @param back the depth where the top board meets the furniture */
export function addCounter(wood: SolidBuilder, lift: LiftPlace, back: number) {
  const { counter: { left, right, bottom, front }, over, hole, crank } = lift
  const [outLeft, outRight] = [left - over, right + over]
  const under = addCounterTop(wood, lift, back)
  // The body: two sides, and a front with a frame around a raised field. The crank is on the right part of the frame.
  const body = { y: bottom + PLINTH.high, height: under - bottom - PLINTH.high }
  for (const [index, x] of [left, hole.right + LINING_MM].entries()) {
    wood.block({ ...body, x, z: 0, width: index === 0 ? hole.left - LINING_MM - left : right - x, depth: front - 2, bevel: 1.2, grain: 'z', seed: 711 + index })
  }
  wood.block({ ...body, x: left + 1, z: hole.front + LINING_MM, width: right - left - 2, depth: front - 2 - hole.front - LINING_MM, bevel: 0.4, grain: 'x', seed: 713, tint: 0.72 })
  const [stile, rail, end] = [9, 6, crank.x - 14]
  for (const [index, y] of [body.y, body.y + body.height - rail].entries()) wood.block({ x: left + stile - 1, y, z: front - 3, width: end - left - stile + 2, height: rail, depth: 3, bevel: 0.8, grain: 'x', seed: 714 + index })
  for (const [index, [from, to]] of ([[left, left + stile], [end, right]] as const).entries()) wood.block({ ...body, x: from, z: front - 3, width: to - from, depth: 3, bevel: 0.8, grain: 'y', seed: 716 + index })
  wood.block({ x: left + stile + 1.6, y: body.y + rail + 1.6, z: front - 3.4, width: end - left - stile - 3.2, height: body.height - 2 * rail - 3.2, depth: 2.6, bevel: 2, grain: 'x', seed: 718, tint: 1.04 })
  // The plinth. Its front covers the ends of its sides by 0.1 mm, because two faces in one plane flicker.
  wood.block({ x: left - over, y: bottom, z: 0, width: outRight - outLeft, height: PLINTH.high, depth: hole.back - 1, bevel: 0.6, grain: 'x', seed: 720 })
  for (const [index, [from, to]] of ([[outLeft + 0.1, hole.left - LINING_MM], [hole.right + LINING_MM, outRight - 0.1]] as const).entries()) wood.block({ x: from, y: bottom, z: 0, width: to - from, height: PLINTH.high, depth: front + PLINTH.out, bevel: 1.4, grain: 'z', seed: 721 + index })
  wood.block({ x: outLeft, y: bottom, z: hole.front + LINING_MM, width: outRight - outLeft, height: PLINTH.high, depth: front + PLINTH.out - hole.front - LINING_MM + 0.1, bevel: 1.4, grain: 'x', seed: 723 })
  addCounterLining(wood, lift)
}

/** The dark boards around the opening inside the counter. */
export const addCounterLining = (wood: SolidBuilder, { hole, counter: { bottom, top } }: LiftPlace) => { addLining(wood, hole, bottom, top - TOP_MM, DARK, 731, 0.7) }

/** The hole in the floor for the shaft with its boards. */
export const shaftOf = ({ hole: { left, right, back, front } }: LiftPlace) => ({ left: left - LINING_MM, right: right + LINING_MM, back: back - LINING_MM, front: front + LINING_MM })

/** The lower end of the shaft. */
export const shaftBottom = ({ counter, way }: LiftPlace) => counter.top - way - PIT_MM

/** The shaft below the floor. The reader never looks into it, but the platform needs its way. @param thickness the boards of the floor */
export function addLiftShaft(floor: SolidBuilder, lift: LiftPlace, thickness: number) {
  const { counter, hole } = lift
  const [top, bottom] = [counter.bottom - thickness, shaftBottom(lift)]
  if (bottom < top) addLining(floor, hole, bottom, top, DEEP, 735)
}

/** Four dark boards around the opening. @param lit the brightness of their upper edge. The light falls off below it. */
function addLining(wood: SolidBuilder, { left, right, back, front }: LiftPlace['hole'], bottom: number, top: number, tint: number, seed: number, lit = tint) {
  const board = (x: number, z: number, width: number, depth: number) => {
    const [middle, half] = [(bottom + top) / 2, (top - bottom) / 2]
    const shade = (_: number, y: number) => tint + (lit - tint) * Math.max(0, 1 - (half - y) / LIT_MM) ** 2
    wood.add(new BoxGeometry(width, top - bottom, depth, 1, lit === tint ? 1 : 6, 1), at(x + width / 2, middle, z + depth / 2), shade, seed)
  }
  board(left - LINING_MM, back - LINING_MM, LINING_MM, front - back + 2 * LINING_MM)
  board(right, back - LINING_MM, LINING_MM, front - back + 2 * LINING_MM)
  board(left, back - LINING_MM, right - left, LINING_MM)
  board(left, front, right - left, LINING_MM)
}
