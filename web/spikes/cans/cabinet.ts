import { tokens as design } from '../../src/design/design.ts'
import type { Tokens } from '../../src/design/schema.ts'
import { SolidBuilder } from '../../src/world/objects/SolidBuilder.ts'
import { OPTIONS } from './options.ts'
import type { Room } from '../../src/world/room.ts'

export * from '../../src/world/objects/furniture.ts'

const LIP = [[-1, 0.02], [0.8, 0.03], [1.6, 0.08], [1.9, 0.16], [1.9, 0.72], [2.6, 0.78], [3.1, 0.85], [2.9, 0.93], [2, 0.985], [0, 1], [-3, 1]] as const
/** The places of the two rails that hold the cans, from the front, and their size. */
const RAILS = [-39, -154]
const RAIL = { height: 13, depth: 9 }

/**
 * The boards of the film cabinet: as the boards of the bookcase, with two rails on each board and a closed, almost black back. The back is one flat
 * plate for each bay.
 */
export function buildBoards(room: Room, rows: number, tokens: Tokens = design) {
  const wood = new SolidBuilder()
  const { row, plank, bays, bayWidth } = room
  const depth = tokens['size.board-depth']
  const total = rows * row
  const addBack = (bay: number, left: number) => { wood.block({ x: left - 5, y: -total - 60, z: -depth - 6, width: bayWidth + 10, height: total + 120, depth: 6, bevel: 0.1, grain: 'y', seed: 131 + bay * 11, tint: 0.1 }) }
  for (const [bay, { left }] of bays.entries()) {
    if (!OPTIONS.backLast) addBack(bay, left)
    for (let board = -1; board < rows; board++) {
      const y = -(board + 1) * row
      wood.block({ x: left - 4, y, z: -depth - 5, width: bayWidth + 8, height: plank, depth: depth + 1.5, bevel: tokens['radius.wood'], grain: 'x', seed: 211 + bay * 53 + board })
      wood.molding(LIP.map(([z, height]) => [z - 3.6, y + height * plank] as const), left, left + bayWidth, 251 + bay * 53 + board)
      if (OPTIONS.rails) for (const [index, z] of RAILS.entries()) wood.block({ x: left, y: y + plank - 1, z: z - RAIL.depth / 2, width: bayWidth, height: RAIL.height, depth: RAIL.depth, bevel: 3.4, grain: 'x', seed: 301 + bay * 53 + board * 2 + index })
    }
  }
  // The card draws the triangles of a mesh in their order. So the boards and the rails hide the back before its light is computed.
  if (OPTIONS.backLast) for (const [bay, { left }] of bays.entries()) addBack(bay, left)
  return { wood: wood.build() }
}
