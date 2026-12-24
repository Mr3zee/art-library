/** Where the thing between two rooms should be. A visit gives the goal and doesn't know what goes there. */
export type PassageGoal =
  | { kind: 'away' }
  /** The room is completely covered, so another room can take its place. */
  | { kind: 'shut' }
  /** A part of the new room is visible, from 0 to 1. */
  | { kind: 'ajar'; share: number }
  /** The new room is free. The passage stays visible as the way home. */
  | { kind: 'open' }

/** Where it is now. */
export type PassagePlace = 'away' | 'shut' | 'between' | 'open'

export const isSameGoal = (first: PassageGoal, second: PassageGoal) =>
  first.kind === second.kind && (first.kind !== 'ajar' || second.kind !== 'ajar' || first.share === second.share)
