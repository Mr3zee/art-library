import { CylinderGeometry } from 'three'
import type { Bay } from '../../room.ts'
import { addCounterLining, addCounterTop, LINING_MM } from '../../objects/liftForm.ts'
import { BELOW_MM, PIN_MM, type LiftPlace } from '../../objects/liftPlan.ts'
import { at } from '../../objects/parts.ts'
import type { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { addSoftBlock } from './forms.ts'

/** The highest thing is a travel case. */
const HIGHEST_MM = 200
/**
 * The opening holds the longest travel case, 400 wide and 186 deep, as it stands on a board. It starts in front of the flat pulls of the doors, because a
 * pair of doors can end below the base.
 */
const FILM_LIFT = { beside: 1, wide: 412, back: 10, deep: 192, wall: { left: 8, right: 34 }, front: 7, over: 3, lean: (4 * Math.PI) / 180, crank: { fromRight: 17, y: 126, radius: 19, reach: 17.7 } }

/** The lift of the films is a counter in front of the right half of the base. It stands on the floor, and it is as high as the base. */
export function filmLift(bay: Bay, floor: number, base: number): LiftPlace {
  const { beside, wide, back, deep, wall, front, over, lean, crank } = FILM_LIFT
  const hole = { left: bay.left + beside, right: bay.left + beside + wide, back, front: back + deep }
  // As in the room of the books, the hinges end below the way of a thing to a lower board.
  const counter = { left: hole.left - wall.left, right: hole.right + wall.right, bottom: floor, top: base - 2 * PIN_MM, front: hole.front + front }
  return { counter, over, hole, way: HIGHEST_MM + BELOW_MM, shows: 'edge', lean, crank: { x: counter.right - crank.fromRight, y: floor + crank.y, radius: crank.radius, reach: crank.reach } }
}

/** The upper edge is round, as on all boards of this room. The points are [z, y] from the corner. */
const EDGE = [[-3.4, -9], [-1, -8.4], [0.2, -7], [0.8, -5], [0.8, -3.4], [0.2, -1.4], [-1, -0.3], [-2.6, 0]] as const
/** The counter stands back at the floor, so its front seems to float as the cabinet does on its legs. */
const FOOT = { high: 11, back: 7 }
const FRAME = { side: 11, low: 13, high: 11, besideCrank: 23 }
const SLAT = { wide: 9.6, round: 0.5, behind: 1.4 }

/**
 * The counter in the wood of the cabinet. Its front has the slats of a tambour, and the crank is on the frame beside them.
 *
 * @param back the front of the ledge of the cabinet
 */
export function addFilmCounter(wood: SolidBuilder, brass: SolidBuilder, lift: LiftPlace, back: number) {
  const { counter: { left, right, bottom, front }, hole, crank } = lift
  const under = addCounterTop(wood, lift, back, EDGE)
  const low = bottom + FOOT.high
  const body = { y: low, height: under - low }
  // The two sides go back to the cabinet, and the right one is a box beside the crank.
  for (const [index, [from, to]] of ([[left, hole.left - LINING_MM], [hole.right + LINING_MM, right]] as const).entries()) {
    wood.block({ ...body, x: from, z: back + 2, width: to - from, depth: front - 4 - back - 2, bevel: 1, grain: 'z', seed: 751 + index })
    wood.block({ x: from + (index === 0 ? FOOT.back - 1 : 0), y: bottom, z: back + 6, width: to - from - FOOT.back + 1, height: FOOT.high + 0.5, depth: hole.front + LINING_MM - back - 6, bevel: 0.6, grain: 'z', seed: 753 + index, tint: 0.5 })
  }
  // It stands in front of the lining and inside of the two sides, because two faces in one plane flicker.
  wood.block({ x: left + FOOT.back - 0.9, y: bottom, z: hole.front + LINING_MM - 0.8, width: right - left - 2 * FOOT.back + 1.8, height: FOOT.high + 0.5, depth: 1.4, bevel: 0.3, grain: 'x', seed: 755, tint: 0.5 })
  // The frame of the front.
  const inside = hole.front + LINING_MM
  const frame = { z: inside, depth: front - inside, bevel: 2.2 }
  const [from, to] = [left + FRAME.side, crank.x - FRAME.besideCrank]
  const [slatsLow, slatsTop] = [low + FRAME.low, under - FRAME.high]
  addSoftBlock(wood, { ...frame, x: left, y: low, width: FRAME.side, height: under - low, grain: 'y', seed: 756 }, 2)
  addSoftBlock(wood, { ...frame, x: to, y: low, width: right - to, height: under - low, grain: 'y', seed: 757 }, 2)
  addSoftBlock(wood, { ...frame, x: from - 1, y: low, width: to - from + 2, height: FRAME.low, depth: frame.depth - 0.5, grain: 'x', seed: 758 }, 2)
  addSoftBlock(wood, { ...frame, x: from - 1, y: slatsTop, width: to - from + 2, height: FRAME.high, depth: frame.depth - 0.5, grain: 'x', seed: 759 }, 2)
  // The tambour: many thin slats on a cloth. Both ends are in the frame, and only the front half of a slat is there.
  const count = Math.round((to - from) / SLAT.wide)
  const slat = (to - from) / count
  const half = new CylinderGeometry(slat * SLAT.round, slat * SLAT.round, slatsTop - slatsLow + 2, 11, 1, true, -Math.PI / 2, Math.PI)
  for (let index = 0; index < count; index++) wood.addTurned(half.clone(), at(from + (index + 0.5) * slat, (slatsLow + slatsTop) / 2, front - SLAT.behind - slat * SLAT.round), 300 + (index % 9), 0.94 + (((index * 53) % 7) / 7) * 0.14)
  half.dispose()
  brass.plate({ x: from + 12, y: (slatsLow + slatsTop) / 2 - 26, z: front - SLAT.behind - 0.8, width: 9, height: 52, depth: 5.4, bevel: 1.5, round: 4.4, crown: 0.3 })
  addCounterLining(wood, lift)
}
