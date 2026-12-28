import { BASE, FIGURE_PLACE, TAG } from './figurePlan.ts'
import { DESK } from '../deskPlan.ts'

/** The middle of the slip that leans at a figure, counted from the place of the figure. */
export const SLIP_REST = { x: TAG.x, y: BASE.height + TAG.height / 2, z: TAG.z } as const
/** The front edge of the desk top, from the place of the figures. */
const EDGE = DESK.front - FIGURE_PLACE.z
/** The slip glides so high above the desk top, and it goes so far in front of the edge and below the view. */
const GLIDE = { over: 8, forward: 150, down: 560 }
/** The slip lies flat here, so it needs this space in front of and behind its middle. */
const HALF = TAG.height / 2 + 1
/** The part of the way forward after which the slip is flat. */
const FLAT = 0.1
/** It starts slowly, because something must first take it off the step. */
const START = 1.6

const smooth = (value: number) => {
  const share = Math.min(1, Math.max(0, value))
  return share * share * (3 - 2 * share)
}

/** @param isOverTop the slip is still above the desk top */
export interface SlipPose { x: number; y: number; z: number; turn: number; swing: number; isOverTop: boolean }

/**
 * The slip "Not open yet" falls off the figure when the room opens: it tips over, glides over the desk top as paper does, and falls down in front of the desk.
 *
 * @param share the time from 0 to 1
 */
export function slipPose(share: number): SlipPose {
  const { x, y, z } = SLIP_REST
  const last = EDGE + GLIDE.forward
  const way = share ** START
  const front = z + (last - z) * way
  const turn = -TAG.lean - (Math.PI / 2 - TAG.lean) * smooth(way / FLAT)
  // It goes down only when it is in front of the dark base.
  const free = BASE.front + HALF
  const low = GLIDE.over + (y - GLIDE.over) * (1 - smooth((front - free) / (EDGE * 0.6 - free)))
  const off = EDGE + HALF
  const isOverTop = front <= off
  const fall = isOverTop ? 0 : (share - ((off - z) / (last - z)) ** (1 / START)) / (1 - ((off - z) / (last - z)) ** (1 / START))
  return { x: x + 9 * Math.sin(way * 5), y: low - GLIDE.down * fall * fall, z: front, turn: turn + 0.7 * fall, swing: 0.16 * Math.sin(way * 7), isOverTop }
}
