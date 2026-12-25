import { Matrix4, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Materials } from '../../materials/materials.ts'
import { facing } from '../../objects/parts.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import type { Piece } from '../RoomDescription.ts'
import { CABINET, DOOR_BACK_MM, FOLD_MM, GAP_MM, LEG_MM, LID, LOCK, SHEET_MM, VENT, VENTS } from './measures.ts'
import { paintOf } from './paints.ts'
import { facingReader, facingUp, holeOf, outlineOf, SteelBuilder, type Rect } from './SteelBuilder.ts'

/** Where the cabinet stands: the left side of its lid, the floor, and the front of its lid. */
export interface CabinetPlace {
  left: number
  floor: number
  front: number
}

export type DoorSide = 'left' | 'right'

const SIDE_STILE_MM = 24
const MIDDLE_STILE_MM = 27
const RAIL_MM = { lower: 6, upper: 7 }
/** The body starts so far behind the front of the lid, and it is so much narrower at each side. */
const INSET = LID.out
const BODY = { left: INSET, right: CABINET.width - INSET, bottom: CABINET.body, top: CABINET.height - LID.height - LID.line, front: -INSET, back: -CABINET.depth + INSET } as const
/** The sides of a door go so far back. */
const DOOR_MM = 14
/** The dark inside of the cabinet begins behind the doors. */
const INSIDE = -INSET - DOOR_BACK_MM - DOOR_MM - 1
const HEM = { radius: FOLD_MM, corner: FOLD_MM }
/** The light in the gap: it is almost gone where the door turns back. */
const GAP_LIGHT = [0.42, 0.02] as const

/** The opening in the front for a door, from the left lower corner of the cabinet. */
export function openingOf(side: DoorSide): Rect {
  const middle = CABINET.width / 2
  const [bottom, top] = [BODY.bottom + RAIL_MM.lower, BODY.top - RAIL_MM.upper]
  return side === 'left'
    ? { left: BODY.left + SIDE_STILE_MM, right: middle - MIDDLE_STILE_MM / 2, bottom, top }
    : { left: middle + MIDDLE_STILE_MM / 2, right: BODY.right - SIDE_STILE_MM, bottom, top }
}

export function doorOf(side: DoorSide): Rect {
  const { left, right, bottom, top } = openingOf(side)
  return { left: left + GAP_MM, right: right - GAP_MM, bottom: bottom + GAP_MM, top: top - GAP_MM }
}

/** The left lower corner of each vent, on the face of its door. The lower edge of the hood is at this height, and the slot is below it. */
export function ventsOf(side: DoorSide): { x: number; y: number }[] {
  const { left, right, bottom } = doorOf(side)
  return VENTS.groups.flatMap((share) => Array.from({ length: VENTS.count }, (_, index) => ({ x: left + share * (right - left), y: bottom + VENTS.first + index * VENTS.step })))
}

export function lockOf(side: DoorSide): { x: number; y: number } {
  const { left, right, bottom } = doorOf(side)
  return { x: side === 'left' ? right - LOCK.side : left + LOCK.side, y: bottom + LOCK.up }
}

/** The press makes a hard crease in the sheet and a round hood from there on, so the hood has one line of light and not two. */
const smooth = (share: number) => Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, share))) ** 1.12
/** The ends of a hood rise over this width. */
const HOOD_END_MM = 13

/** How far the hood of a vent stands out of the door. @param y from the lower edge of the hood up */
export const hoodAt = (x: number, y: number) => VENT.out * smooth((VENT.hood - y) / VENT.hood) * smooth(Math.min(x, VENTS.width - x) / HOOD_END_MM)

/** More columns at the ends, where the form changes fast. */
const HOOD_COLUMNS = [0, 0.5, 1.2, 2.2, 3.4, 4.8, 6.4, 8.2, 10.2, 12, HOOD_END_MM].flatMap((x) => [x, VENTS.width - x]).concat(35, 52.5, 70).sort((a, b) => a - b)
const HOOD_ROWS = 10
const LIP_STEPS = 6
const SLOPE = 0.05

/** One vent: the round hood, the cut edge of the sheet around its lower end, and the inner side. */
function addHood(steel: SteelBuilder, plane: ReturnType<typeof facingReader>, { x: left, y: bottom }: { x: number; y: number }) {
  steel.skin(plane, HOOD_COLUMNS.length, HOOD_ROWS + 1 + LIP_STEPS + 1, (column, row) => {
    const x = HOOD_COLUMNS[column] ?? 0
    const share = Math.min(1, row / HOOD_ROWS)
    const y = VENT.hood * (1 - share)
    const out = hoodAt(x, y)
    const sideways = -(hoodAt(x + SLOPE, y) - hoodAt(x - SLOPE, y)) / (2 * SLOPE)
    const upwards = -(hoodAt(x, y + SLOPE) - hoodAt(x, Math.max(0, y - SLOPE))) / (y < SLOPE ? SLOPE : 2 * SLOPE)
    if (row <= HOOD_ROWS) return { place: [left + x, bottom + y, out], normal: [sideways, upwards, 1], light: 1 }
    // The sheet ends in a round edge. Where the hood goes into the door, there is less of it.
    const half = Math.min(SHEET_MM, out) / 2
    const turn = ((row - HOOD_ROWS) / LIP_STEPS) * Math.PI
    if (row <= HOOD_ROWS + LIP_STEPS) return { place: [left + x, bottom - half * Math.sin(turn), out - half * (1 - Math.cos(turn))], normal: [sideways * Math.cos(turn), -Math.sin(turn), Math.cos(turn)], light: 1 - 0.75 * (turn / Math.PI) ** 2 }
    return { place: [left + x, bottom + VENT.hood * 0.4, Math.max(-SHEET_MM, hoodAt(x, VENT.hood * 0.4) - SHEET_MM)], normal: [0, -0.4, -1], light: 0.06 }
  })
}

/** The front of a door: a sheet with a fold at each edge and ten vents. */
function buildDoor(side: DoorSide): BufferGeometry {
  const steel = new SteelBuilder()
  const door = doorOf(side)
  const plane = facingReader(0, 0, -INSET - DOOR_BACK_MM)
  const vents = ventsOf(side)
  const slots = vents.map(({ x, y }) =>
    holeOf({ left: x + 1.6, right: x + VENTS.width - 1.6, bottom: y - VENT.slot, top: y + VENT.hood * 0.3 }, { radius: 0.4, corner: 1.8, depth: SHEET_MM, light: [0.8, 0.3] }),
  )
  const lock = lockOf(side)
  // The cylinder of the lock goes through the door, so its slot is dark.
  const bore = holeOf({ left: lock.x - BORE_MM, right: lock.x + BORE_MM, bottom: lock.y - BORE_MM, top: lock.y + BORE_MM }, { radius: 0.4, corner: BORE_MM, depth: SHEET_MM, light: [0.3, 0.1] })
  steel.sheet(plane, [outlineOf(door, { ...HEM, depth: DOOR_MM, light: GAP_LIGHT }), ...slots, bore])
  for (const vent of vents) addHood(steel, plane, vent)
  return steel.build()
}

/** The body with its two openings, and the lid. Both are folded from one sheet. */
function buildBody(): BufferGeometry {
  const openings = (['left', 'right'] as const).map((side) => holeOf(openingOf(side), { radius: FOLD_MM, corner: 1, depth: DOOR_MM, light: GAP_LIGHT }))
  return new SteelBuilder()
    .sheet(facingReader(0, 0, BODY.front), [outlineOf(BODY, { ...HEM, depth: BODY.front - BODY.back, light: [1, 1] }), ...openings])
    .sheet(facingUp(0, CABINET.height, 0), [outlineOf({ left: 0, right: CABINET.width, bottom: 0, top: CABINET.depth }, { ...HEM, depth: LID.height, light: [1, 1], sheet: SHEET_MM })])
    .build()
}

/** The silver frame: four square legs, and a rail between each two of them. */
function buildFrame(): BufferGeometry {
  const silver = new SolidBuilder()
  const { width, depth, body, free } = CABINET
  const [left, right] = [INSET, width - INSET - LEG_MM]
  const [front, back] = [-INSET - LEG_MM, -depth + INSET]
  // One seed for all parts: they come from one tube.
  const tube = { bevel: 1.4, seed: 4 } as const
  for (const x of [left, right]) for (const z of [front, back]) silver.block({ ...tube, x, y: GLIDE_MM, z, width: LEG_MM, height: body - GLIDE_MM, depth: LEG_MM, grain: 'y' })
  const rail = { ...tube, y: free, height: body - free }
  for (const z of [front, back]) silver.block({ ...rail, x: left + LEG_MM, z, width: right - left - LEG_MM, depth: LEG_MM, grain: 'x' })
  for (const x of [left, right]) silver.block({ ...rail, x, z: back + LEG_MM, width: LEG_MM, depth: front - back - LEG_MM, grain: 'z' })
  return silver.build()
}

/** Each leg stands on a black plug. */
const GLIDE_MM = 2.4

/** Everything that the reader sees only as dark: the inside, the line below the lid, the sheet behind the vents, and the plugs of the legs. */
function buildDark(): BufferGeometry {
  const dark = new SolidBuilder()
  const { width, depth, height } = CABINET
  const plain = { bevel: 0.2, grain: 'x', seed: 9 } as const
  dark.block({ ...plain, x: BODY.left + 2, y: BODY.bottom + 2, z: BODY.back + 2, width: BODY.right - BODY.left - 4, height: BODY.top - BODY.bottom - 4, depth: INSIDE - BODY.back - 2 })
  dark.block({ ...plain, x: 9, y: BODY.top, z: -depth + 9, width: width - 18, height: height - FOLD_MM * 2 - BODY.top, depth: depth - 18 })
  for (const x of [INSET + 2, width - INSET - LEG_MM + 2]) for (const z of [-INSET - LEG_MM + 2, -depth + INSET + 2]) dark.block({ ...plain, x, y: 0, z, width: LEG_MM - 4, height: GLIDE_MM, depth: LEG_MM - 4 })
  return dark.build()
}

/** The dark sheet behind the vents of a door. It goes with the door. */
function buildBehindVents(side: DoorSide): BufferGeometry {
  const { left, right, bottom, top } = doorOf(side)
  return new SolidBuilder().block({ x: left + 4, y: bottom + VENTS.first - 30, z: -INSET - DOOR_BACK_MM - 8, width: right - left - 8, height: top - bottom - VENTS.first + 26, depth: 1.5, bevel: 0.2, grain: 'x', seed: 9 }).build()
}

/** The profile of the ring as [radius, height above the door]: a bevel outside, a flat rim, and a bevel down to the sunk cylinder. */
const RING = [[LOCK.radius, 0], [LOCK.radius, 1.6], [LOCK.radius - 0.5, 2.3], [LOCK.radius - 3.4, 5], [LOCK.radius - 4.1, 5.3], [LOCK.radius - 5.4, 5.3], [LOCK.radius - 5.9, 5], [LOCK.radius - 6.9, 2.2], [LOCK.radius - 6.9, 1]] as const
const CORE = { radius: LOCK.radius - 7.1, up: 3.4, slot: { width: 2.3, height: 10.5 } } as const

const BORE_MM = 7

/** The lock of a door: the ring, and the cylinder with the slot of the key. */
function buildLock(side: DoorSide): BufferGeometry {
  const steel = new SolidBuilder()
  const { x, y } = lockOf(side)
  const face = -INSET - DOOR_BACK_MM
  steel.add(turned(RING, 72, 3), facing(x, y, face))
  const { radius, slot, up } = CORE
  const core = new SteelBuilder()
    .sheet(facingReader(0, 0, up), [
      outlineOf({ left: -radius, right: radius, bottom: -radius, top: radius }, { radius: 0.6, corner: radius, depth: up, light: [0.7, 0.2] }),
      holeOf({ left: -slot.width / 2, right: slot.width / 2, bottom: -slot.height / 2, top: slot.height / 2 }, { radius: 0.25, corner: 0.3, depth: up - 0.4, light: [0.25, 0] }),
    ])
    .build()
  const turn = side === 'left' ? 0.7 : -0.7
  core.applyMatrix4(new Matrix4().makeTranslation(x, y, face).multiply(new Matrix4().makeRotationZ(turn)))
  return joined(steel.build(), core)
}

/** Two geometries as one. Each keeps its parts for the collision check. */
function joined(first: BufferGeometry, second: BufferGeometry): BufferGeometry {
  const start = first.getAttribute('position').count
  const parts = [...(first.userData['parts'] as { start: number; end: number }[]), ...(second.userData['parts'] as { start: number; end: number }[]).map((part) => ({ start: part.start + start, end: part.end + start }))]
  const merged = mergeGeometries([first, second])
  merged.userData['parts'] = parts
  first.dispose()
  second.dispose()
  return merged
}

/** The parts of the cabinet, from its left lower front corner. The room can build a door apart from the body, because it opens. */
export const buildCabinet = () => ({
  body: buildBody(),
  frame: buildFrame(),
  dark: buildDark(),
  doors: { left: buildDoor('left'), right: buildDoor('right') },
  behindVents: { left: buildBehindVents('left'), right: buildBehindVents('right') },
  locks: { left: buildLock('left'), right: buildLock('right') },
})

/** The red cabinet of the room, at its place. */
export function cabinetPieces({ left, floor, front }: CabinetPlace, materials: Pick<Materials, 'paints'>): Piece[] {
  const { body, frame, dark, doors, behindVents, locks } = buildCabinet()
  const [red, silver, steel, black] = [paintOf(materials, 'red'), paintOf(materials, 'silver'), paintOf(materials, 'steel'), paintOf(materials, 'dark')]
  const pieces: Piece[] = [
    { geometry: body, material: red, name: 'cabinet' },
    { geometry: frame, material: silver, name: 'cabinet' },
    { geometry: dark, material: black, name: 'cabinet' },
    ...(['left', 'right'] as const).flatMap((side): Piece[] => [
      { geometry: doors[side], material: red, name: `cabinet door ${side}` },
      { geometry: behindVents[side], material: black, name: `cabinet door ${side}`, castsShadow: false },
      { geometry: locks[side], material: steel, name: `cabinet door ${side}` },
    ]),
  ]
  for (const { geometry } of pieces) geometry.translate(left, floor, front)
  return pieces
}
