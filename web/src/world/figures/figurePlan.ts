import type { DeskPlan } from '../deskPlan.ts'

/** The rooms that have a figure on the front desk. The games have none (P-231). */
export const FIGURES = ['books', 'films'] as const
export type FigureName = (typeof FIGURES)[number]

/**
 * The dark base under each figure, in millimeters. The origin of a figure is on the desk top, at the middle of its width. The way of the figures along the
 * desk is behind the card slot, the ink, the pen, and the rail: from `back` to `front`, counted from `FIGURE_PLACE.z`.
 */
export const BASE = { width: 152, height: 35, back: -58, front: 22 } as const

/** The step of light wood on the dark base. It carries the name of the room. */
export const STEP = { width: 138, height: 13, back: -51, front: 15 } as const

/** The paper with the name on the front of the step. */
export const NAME_MM = { width: 52, height: 11.4 } as const

/** `x` is the place of the figures at the right of the card slot. `pitch` goes from the middle of one figure to the middle of the next one. */
export const FIGURE_PLACE = { x: 760, z: -37, pitch: 160 } as const

/** The middle of a figure, when `middle` is the middle of all of them. The first figure is at the left. */
export const figureX = (index: number, count: number, middle: number): number => middle + (index - (count - 1) / 2) * FIGURE_PLACE.pitch

/** The strip of paper with the question. It leans at the two bases, and its lower edge is on the desk top. The brass of the card slot and the edge of the reader's
 * card in it (P-293) hide `foot` of it. */
export const STRIP = { width: 274, height: 34.4, foot: 13.4, z: BASE.front + 2.6, lean: 0.058 } as const

/** A narrow window shows one figure at a time (P-280), so each base has a strip of its own, with the question on two lines. */
export const SHORT_STRIP = { ...STRIP, width: 150 } as const

/** The slip that leans at the step of a room that isn't open. Its place is on the dark base, at the right of the name. */
export const TAG = { width: 45, height: 11, x: 52, z: STEP.front + 5, lean: 0.18 } as const

/** The small sign on the desk that leads to the figures. It stands behind their way, at the right of the reader's card. A narrow window shows it above the card. */
export const SIGN = { width: 78, height: 23, rim: 2, word: { left: 5, width: 50, height: 21 }, beside: { x: 262, high: 74 }, above: { x: 66, high: 150 }, z: -168 } as const

/** No figure is higher than this above the desk top. */
export const HIGHEST = 193
/** The free space beside a thing in the view. */
const MARGIN = 8

/** The window at the desk: its width in CSS pixels, and the place of the desk in it. */
interface DeskWindow {
  width: number
  plan: Pick<DeskPlan, 'distance' | 'unit'>
}

/** Half of the width that the window shows at the depth `z` of the desk, in millimeters. The desk is in the middle at the card slot. */
const halfAt = ({ width, plan: { distance, unit } }: DeskWindow, z: number) => ((width / 2 / unit) * (distance - z)) / distance

/**
 * The places where the reader stops at the figures, from the left to the right. A window that shows all figures has one stop. In a narrow one, each figure is in the middle
 * of its own stop, and the edge of the next base is in the view (P-280).
 *
 * @param x the middle of all figures
 */
export function figureStops(window: DeskWindow, count: number, x: number = FIGURE_PLACE.x): readonly number[] {
  const { z, pitch } = FIGURE_PLACE
  const needed = ((count - 1) * pitch + BASE.width) / 2 + MARGIN
  return halfAt(window, z + BASE.front) >= needed ? [x] : Array.from({ length: count }, (_, index) => figureX(index, count, x))
}

/** A place at the right where nothing of the figures is in the view of a reader at the card. In a very wide window, it is farther away than their usual place. */
export function placeOutside(window: DeskWindow, count: number): number {
  const { x, z, pitch } = FIGURE_PLACE
  return Math.max(x, halfAt(window, z + BASE.back) + ((count - 1) * pitch + BASE.width) / 2 + MARGIN)
}

export const nearestStop = (stops: readonly number[], x: number): number =>
  stops.reduce((best, stop) => (Math.abs(stop - x) < Math.abs(best - x) ? stop : best))

/** A narrow window has no place for the sign beside the card (P-276). */
export const isSignAbove = (window: DeskWindow): boolean => halfAt(window, SIGN.z) < SIGN.beside.x + SIGN.width / 2 + SIGN.rim + MARGIN

/** The things of the rooms that a reader at the card can see: how high they are, and their depth. A very wide window also shows the figures. */
export function thingsAtCard(window: DeskWindow): { height: number; z: number }[] {
  const { high } = isSignAbove(window) ? SIGN.above : SIGN.beside
  const back = FIGURE_PLACE.z + BASE.back
  const isFigureThere = halfAt(window, back) > figureX(0, FIGURES.length, FIGURE_PLACE.x) - BASE.width / 2
  return [{ height: high + SIGN.height + SIGN.rim, z: SIGN.z }, ...(isFigureThere ? [{ height: HIGHEST, z: back }] : [])]
}
