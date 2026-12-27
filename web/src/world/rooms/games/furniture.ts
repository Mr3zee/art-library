import { Matrix4, PlaneGeometry, type BufferGeometry } from 'three'
import { DRAW_ORDER } from '../../drawOrder.ts'
import type { Materials } from '../../materials/materials.ts'
import { layBoard } from '../../objects/floorBoard.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { WALL_Z } from '../../objects/parts.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { FLOOR_MM } from '../../objects/trapdoor.ts'
import { wallSheet } from '../../objects/wallSheet.ts'
import type { Room } from '../../room.ts'
import type { Piece } from '../RoomDescription.ts'
import { buildCabinet } from './cabinet.ts'
import { CABINET, FROM_WALL, LEG_MM, LID } from './measures.ts'
import { paintOf } from './paints.ts'

/** Where the cabinet stands: the left side of its lid, the floor, and the front of its lid. */
export interface CabinetPlace {
  left: number
  floor: number
  front: number
}

const FLAT = { castsShadow: false, receivesShadow: false }
const ABOVE = 2600
const SKIRTING = { height: 74, depth: 12 } as const
/** The ash boards of the floor. The gap is between two rows, and two boards of a row meet end to end. */
const BOARD = { width: 140, length: 1700, gap: 1.6, end: 0.4, rows: 18 } as const

/** The front of the cabinet in the room. */
export const CABINET_FRONT_Z = WALL_Z + FROM_WALL.cabinetFront

type Ground = Pick<Room, 'floor' | 'ends'>

function buildFloor({ floor, ends: { left, right } }: Ground): BufferGeometry {
  const wood = new SolidBuilder()
  for (let row = 0; row < BOARD.rows; row++) {
    // The boards end at different places.
    const start = left - ((row * 617) % BOARD.length)
    for (let part = 0; start + part * BOARD.length < right; part++) {
      const from = Math.max(left, start + part * BOARD.length)
      const to = Math.min(right, start + (part + 1) * BOARD.length - BOARD.end)
      const seed = 40 + row * 11 + part * 5
      if (to > from) layBoard(wood, { left: from, right: to, back: WALL_Z + row * BOARD.width, front: WALL_Z + (row + 1) * BOARD.width - BOARD.gap }, [], { top: floor, thickness: FLOOR_MM, seed, isAtWall: row === 0, tint: 0.93 + ((seed * 53) % 40) / 330 })
    }
  }
  return wood.build()
}

/** The wall with its roller paint, the skirting board, and the floor. */
export function wallPieces(room: Ground, { wall, wainscot, floor }: Pick<Materials, 'wall' | 'wainscot' | 'floor'>): Piece[] {
  const { floor: ground, ends: { left, right } } = room
  const plaster = new SolidBuilder()
  // The skirting board keeps the light away from the wall right above it.
  const foot = ground + SKIRTING.height
  plaster.add(wallSheet({ left, right, z: WALL_Z, rows: [[ground, 0.5], [foot, 0.5], [foot + 2, 0.72], [foot + 6, 0.89], [foot + 14, 0.97], [foot + 30, 1], [ground + ABOVE, 1]], seed: 3 }), new Matrix4(), 1, 3)
  const skirting = new SolidBuilder()
  const { height, depth } = SKIRTING
  skirting.molding([[0, 0], [depth, 0], [depth, height - 12], [depth - 0.6, height - 10.8], [depth - 2.2, height - 10.4], [depth - 2.2, height - 8.6], [depth - 2.8, height - 5.4], [depth - 4.4, height - 2.6], [depth - 6.8, height - 0.7], [depth - 8.6, height], [0, height]].map(([z = 0, y = 0]) => [WALL_Z + z, ground + y] as const), left, right, 6)
  const behind = { castsShadow: false, order: DRAW_ORDER.wall }
  return [
    { ...behind, geometry: plaster.build(), material: wall, name: 'wall' },
    { ...behind, geometry: skirting.build(), material: wainscot, name: 'wall' },
    { ...behind, geometry: buildFloor(room), material: floor, name: 'floor' },
  ]
}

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

/** The dark places around the cabinet: the floor below it, the floor at each leg, and the wall behind it. */
export function cabinetShades({ left, floor, front }: CabinetPlace, materials: Pick<Materials, 'paints'>): Piece[] {
  const { width, depth, height } = CABINET
  const lay = (geometry: BufferGeometry, x: number, up: number, z: number) => geometry.rotateX(-Math.PI / 2).translate(left + x, floor + up, front + z)
  const below = [
    lay(new PlaneGeometry(width + 60, depth + 90), width / 2, 0.35, -depth / 2 + 4),
    lay(new PlaneGeometry(width - 60, depth - 40), width / 2, 0.45, -depth / 2),
  ]
  const behind = new PlaneGeometry(width + 90, height + 10).translate(left + width / 2, floor + height / 2, WALL_Z + 0.6)
  const feet = [LID.out + LEG_MM / 2, width - LID.out - LEG_MM / 2].flatMap((x) => [-LID.out - LEG_MM / 2, -depth + LID.out + LEG_MM / 2].map((z) => lay(new PlaneGeometry(76, 70), x - 3, 0.55, z + 2)))
  const pieces = [
    { ...FLAT, geometry: joinGeometries(below), material: paintOf(materials, 'floorShade') },
    { ...FLAT, geometry: joinGeometries(feet), material: paintOf(materials, 'footShade') },
    { ...FLAT, geometry: behind, material: paintOf(materials, 'wallShade') },
  ]
  for (const geometry of [...below, ...feet]) geometry.dispose()
  return pieces
}
