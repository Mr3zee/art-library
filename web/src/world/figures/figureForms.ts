import type { BufferGeometry } from 'three'
import type { Block, SolidBuilder } from '../objects/SolidBuilder.ts'
import { BASE, NAME_MM, STEP, type FigureName } from './figurePlan.ts'
import { printPart, type Paint } from './figurePicture.ts'
import type { PaintedBuilder } from './PaintedBuilder.ts'

/** The pieces of one figure. `RoomFigures` joins the ones of all figures that can have one material. */
export interface FigureForm {
  /** The light wood of the desk, with the dark base. */
  oak: BufferGeometry
  /** The dark wood of the film room. */
  walnut?: BufferGeometry
  brass: BufferGeometry
  painted: BufferGeometry
}

/** The brightness of the dark base against the desk. */
const DARK = 0.3
/** The upper side of the step, where the furniture stands. */
export const FLOOR = BASE.height + STEP.height
/** The plate with the name: its frame is on the front of the step. */
export const NAME = { ...NAME_MM, y: BASE.height + 0.8, z: STEP.front + 1.3, rim: 2.2 } as const

/** A board with the grain along its longer side. */
export const board = (x: number, y: number, z: number, width: number, height: number, depth: number, look: Partial<Block> = {}): Block =>
  ({ x, y, z, width, height, depth, bevel: 1, grain: width > height ? 'x' : 'y', seed: Math.round(x + 3 * y) + 90, ...look })

/** The dark base with the step on it. */
export function addBase(oak: SolidBuilder, seed: number) {
  oak.block({ x: -BASE.width / 2, y: 0, z: BASE.back, width: BASE.width, height: BASE.height, depth: BASE.front - BASE.back, bevel: 3, grain: 'x', seed, tint: DARK })
  const { width, height, back, front } = STEP
  oak.block({ x: -width / 2, y: BASE.height, z: back, width, height: 5, depth: front - back, bevel: 2, grain: 'x', seed: seed + 1, tint: 0.92 })
  oak.block({ x: 3 - width / 2, y: BASE.height, z: back + 3, width: width - 6, height, depth: front - back - 6, bevel: 3.4, grain: 'x', seed: seed + 2 })
}

/** The name of the room in a colored frame. */
export function addName(painted: PaintedBuilder, name: FigureName, paint: Paint) {
  const { width, height, y, z, rim } = NAME
  painted.front({ x: 0, y, z: z - 0.2, width, height, proud: 0, round: 'x' }, printPart(name))
  painted.with(paint).plate({ x: -width / 2 - rim, y: y - rim / 2, z: z - 2, width: width + 2 * rim, height: height + rim, depth: 1.7, bevel: 0.6, round: 2.6 })
}
