import { Matrix4, PlaneGeometry, Shape, type BufferGeometry } from 'three'
import { middleOfBoard, type BookSize } from '../objects/bookForms.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { at } from '../objects/parts.ts'
import { extrude } from '../objects/shapes.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { LEDGER } from './ledgerPlan.ts'

const COVER = LEDGER.width + LEDGER.over

/** The ledger as a bound book, with its title sheet on the cover. */
export const LEDGER_BOOK: BookSize = { ...LEDGER, coverWidth: COVER, label: { width: 104, height: 34, top: 44, x: middleOfBoard(COVER), thick: 0.5, frame: 3 } }
/** The height of the letters of the title, in millimeters. */
export const TITLE_MM = 17

/**
 * The stand of the closed ledger, as a joiner makes it: a sloped board on two cheeks, and a lip between the ends of the cheeks. The reader sees the end
 * grain of the cheeks at both sides of the lip. The signal box has its place between the stand and the back of the desk.
 *
 * `front` is the place of the origin on the desk. `low` and `back` are the place of the lower corner of the pages, up from the desk and behind the origin.
 */
export const STAND = { x: -900, front: 173, low: 12, back: 5.6, slope: 0.2, board: 7, half: 111, cheek: { width: 13, height: 23, front: 11 } } as const
/** The lip stands upright. `face` is the plane behind the label holder, and `middle` is the height of the holder. */
export const LIP = { back: 1.2, face: 8, top: 22.4, middle: 12.6 } as const
/** The section of the lip from the bottom to the top as [z, y]: a foot, a round bead, a flat face, and a chamfer. */
const SECTION = [
  [9.2, 0], [9.2, 1.2], [8.5, 1.5],
  ...[-0.35, -0.12, 0.12, 0.35].map((turn) => [8.4 + 1.1 * Math.cos(turn * Math.PI), 2.5 + Math.sin(turn * Math.PI)] as const),
  [LIP.face, 3.6], [LIP.face, LIP.top - 1.2], [LIP.face - 1.2, LIP.top], [LIP.back, LIP.top], [LIP.back, 0],
] as const
/** The stand is from older oak than the desk, so it is a little darker. */
const TONE = 0.8
/** The edges of a cheek are rounded by this, in millimeters. */
const CHEEK_BEVEL = 0.6

/** From the book to the stand: X goes along the lip, Y up the slope, and Z out of the board to the reader. */
export const onSlope = (): Matrix4 => at(0, STAND.low, -STAND.back).multiply(new Matrix4().makeRotationX(STAND.slope - Math.PI / 2))

/** The stand on the desk top. The middle of the lip is at X = 0. */
export function buildStand(): BufferGeometry {
  const { board, low, back, slope, half, cheek } = STAND
  const wood = new SolidBuilder()
  const plank = new SolidBuilder()
  // The board is a little shorter than the book, so the book hides its upper edge.
  const long = LEDGER.height - 12
  plank.block({ x: -half + 1, y: 0, z: -board, width: 2 * half - 2, height: long, depth: board - 0.1, bevel: 0.7, grain: 'x', seed: 971 })
  wood.add(plank.build(), onSlope())
  wood.molding(SECTION, -half + cheek.width, half - cheek.width, 973)
  const [cos, sin] = [Math.cos(slope), Math.sin(slope)]
  /** The way behind the origin and the height of a point on the lower side of the board. */
  const under = (up: number) => ({ behind: back + up * cos - board * sin, y: low + up * sin - board * cos })
  const [near, far] = [under(4), under(long - 14)]
  // The bevel goes out of the outline, so the outline is that much smaller. The cheeks stand on the desk, and the board lies on them.
  const wedge = new Shape().moveTo(near.behind, CHEEK_BEVEL).lineTo(far.behind, CHEEK_BEVEL).lineTo(far.behind, far.y - CHEEK_BEVEL).lineTo(near.behind, near.y - CHEEK_BEVEL).closePath()
  for (const [x, seed] of [[-half, 975], [half - cheek.width, 977]] as const) {
    wood.block({ x, y: 0, z: LIP.back, width: cheek.width, height: cheek.height, depth: cheek.front - LIP.back, bevel: 1, grain: 'z', seed })
    wood.add(extrude(wedge, cheek.width - 2, CHEEK_BEVEL), at(x + 1, 0, 0).multiply(new Matrix4().makeRotationY(Math.PI / 2)), 0.92, seed)
  }
  const geometry = wood.build()
  const tint = geometry.getAttribute('tint')
  for (let index = 0; index < tint.count; index++) tint.setX(index, tint.getX(index) * TONE)
  return geometry
}

/** The shadow of the stand on the desk: a wide one below the book, and a dark line along the lip. */
export function buildStandShade(): BufferGeometry {
  const { half, cheek } = STAND
  const flat = (y: number, z: number, width: number, depth: number) => new PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(0, y, z)
  return joinGeometries([flat(0.25, -LEDGER.height / 2, 2 * half + 44, LEDGER.height + 50), flat(0.35, cheek.front - 5, 2 * half + 9, 22)])
}
