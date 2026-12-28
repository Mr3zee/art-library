import { initialOf } from './addressPages.ts'

/** The places between "You" and "+ New". */
export const OPEN_PLACES = 8
/** The closed half has one place more than cartridges. Without this gap, a full loop can't move. */
export const CLOSED_CARTRIDGES = OPEN_PLACES - 1
/** A far jump has at most this many steps. */
export const MOST_STEPS = 2 * OPEN_PLACES
/** So many cartridges of the closed half next to an opening have the names that come next there. The one between them is free for another name. */
const READY = (CLOSED_CARTRIDGES - 1) / 2

export type Direction = 'left' | 'right'

export interface RowFriend {
  id: string
  sortName: string
}

/** The friends and the sent requests by name, and then the open invites, the newest one first. */
export function orderRow(friends: readonly RowFriend[], invites: readonly { id: string; createdAtMillis: number }[], compare: (one: string, other: string) => number): string[] {
  return [
    ...[...friends].sort((a, b) => compare(a.sortName, b.sortName) || (a.id < b.id ? -1 : 1)).map(({ id }) => id),
    ...[...invites].sort((a, b) => b.createdAtMillis - a.createdAtMillis || (a.id < b.id ? -1 : 1)).map(({ id }) => id),
  ]
}

/** The largest number of cartridges that can be left of the open places. */
export const lastStart = (count: number) => Math.max(0, count - OPEN_PLACES)

/** Keeps the row inside its ends. @param start how many cartridges are left of the open places */
export const keepStart = (start: number, count: number) => Math.max(0, Math.min(lastStart(count), start))

/** The shortest way that brings a cartridge to the open places. */
export const startFor = (index: number, start: number, count: number) => keepStart(index < start ? index : index >= start + OPEN_PLACES ? index - OPEN_PLACES + 1 : start, count)

/**
 * The cartridges that come out of the closed half, one with each step. A far jump leaves out the ones in the middle: the row starts as for a short way, and
 * it ends with the eight cartridges of the new place.
 */
export function planSteps(from: number, to: number): { direction: Direction; entering: number[] } {
  const direction = to >= from ? 'left' : 'right'
  const way = Math.abs(to - from)
  const near = (step: number) => direction === 'left' ? from + OPEN_PLACES + step : from - 1 - step
  const far = (step: number) => direction === 'left' ? to + step : to + OPEN_PLACES - 1 - step
  const entering = way <= MOST_STEPS
    ? Array.from({ length: way }, (_, step) => near(step))
    : Array.from({ length: MOST_STEPS }, (_, step) => step < OPEN_PLACES ? near(step) : far(step - OPEN_PLACES))
  return { direction, entering }
}

/** Each step of a long way is shorter than the one before, down to a part of the first one. */
export const paceOf = (step: number) => Math.max(0.4, 0.86 ** step)

/**
 * The names in the closed half, from its left place to its right one, without the gap.
 *
 * @param before the cartridges that left at the left opening, the last one first
 * @param after the ones that come next at the right opening
 */
export function fillClosed(before: readonly number[], after: readonly number[]): (number | null)[] {
  const left = Array.from({ length: READY }, (_, at) => before[at] ?? null)
  const right = Array.from({ length: READY }, (_, at) => after[at] ?? null).reverse()
  return [...left, after[READY] ?? before[READY] ?? null, ...right]
}

/** The first and the last letter of the friends in the open places, or `null` without a friend. */
export function lettersOn(names: readonly string[]): { first: string; last: string } | null {
  const [first, last] = [names[0], names.at(-1)]
  return first === undefined || last === undefined ? null : { first: initialOf(first), last: initialOf(last) }
}
