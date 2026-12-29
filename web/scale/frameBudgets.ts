import type { Page } from '@playwright/test'
import type { RoomBudgets } from '../src/world/rooms/RoomDescription.ts'
import { expectInBudget, type KNOWN, knownOf } from './knownExcess.ts'
import { FRAME_BUDGETS, type FrameRecord } from './recorder.ts'

/** Each room has its own values for these numbers, see `RoomBudgets`. */
const OF_ROOM = ['drawCalls', 'triangles'] as const
export type Budget = (keyof typeof FRAME_BUDGETS | (typeof OF_ROOM)[number]) & keyof FrameRecord
/** All numbers of a frame that have a budget. */
export const KEYS = [...OF_ROOM, ...(Object.keys(FRAME_BUDGETS) as (keyof typeof FRAME_BUDGETS)[])] satisfies Budget[]

/** @returns the budgets of the room that the reader is in. */
export const budgetsOf = (page: Page) => page.evaluate(() => window.room.engine.description.budgets)

/** @returns the budgets of one frame in a room with these budgets */
export const limitsOf = ({ drawCalls, triangles }: Pick<RoomBudgets, 'drawCalls' | 'triangles'>): Record<Budget, number> => ({ drawCalls, triangles, ...FRAME_BUDGETS })

/** @returns the highest value of each number in the frames of one motion */
export const mostOf = (frames: readonly FrameRecord[]) => Object.fromEntries(KEYS.map((key) => [key, Math.max(0, ...frames.map((frame) => frame[key]))])) as Record<Budget, number>

/**
 * Compares each frame of a motion with all budgets of a frame. A test of the budgets uses this function, so it can't print a number without a check.
 * With `BUDGET_LOG=1`, it prints the highest values.
 *
 * @param test the entry of `KNOWN` with the motions that are over a budget today
 */
export function expectFramesInBudgets(name: string, frames: readonly FrameRecord[], budgets: RoomBudgets, test?: keyof typeof KNOWN) {
  // The preparation of a motion can be larger than all of its frames. With one number for both, a known excess of it would hide a frame that moves.
  const phases = [
    { phase: name, most: mostOf(frames), limits: limitsOf(budgets) },
    // A room that comes needs its shaders, so a task can compile one while nothing moves.
    { phase: `${name}, while nothing moves`, most: mostOf(frames.map((frame) => ({ ...frame, drawCalls: 0, triangles: 0, shadows: 0, ...frame.still }))), limits: { ...limitsOf(budgets), compiles: 1 } },
  ]
  for (const { phase, most, limits } of phases) {
    const known = test ? knownOf(test, phase) : {}
    if (process.env['BUDGET_LOG']) console.log('budget', phase, ...KEYS.map((key) => `${key}=${String(most[key])}`))
    for (const key of KEYS) expectInBudget(key, new Map([[phase, most[key]]]), limits[key], known[key])
  }
}
