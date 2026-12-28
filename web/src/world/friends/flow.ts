/**
 * Where the object for friends is, for each form of it.
 *
 * - `none`: it is at its place in the room.
 * - `open`: it is in front of the reader, or on its way there.
 * - `leaving`: it is on its way back.
 */
export type Phase = 'none' | 'open' | 'leaving'

/** What the reader wants from the object for friends, and where it is. */
export interface Flow {
  readonly isWanted: boolean
  readonly phase: Phase
  /** The new friend whose card comes from a letter. Its place stays empty until then. */
  readonly arriving: string | null
  /** The object opens at the card "What friends see". */
  readonly isAtSharing: boolean
  /** The friend whose door comes when the object is at its place again. */
  readonly next: string | null
}

export const AT_HOME: Flow = { isWanted: false, phase: 'none', arriving: null, isAtSharing: false, next: null }

/** What the rest of the app says about the friends now. */
export interface FlowFacts {
  /** The session ended, or a visit goes on. */
  isAway: boolean
  /** An item is open, on its way to the reader, or on its way back. The object doesn't come over it, also when the reader wanted the object before. */
  isItemOut: boolean
  /** The first load can still be on its way. The object opens when the friends are there, and when it knows if the reader must see "What friends see" first. */
  isRead: boolean
  /** The papers of the object didn't load. */
  isScriptLost: boolean
}

/** Brings the flow in line with the facts. @returns the same flow when nothing changes */
export function settle(flow: Flow, { isAway, isItemOut, isRead, isScriptLost }: FlowFacts): Flow {
  const isWanted = flow.isWanted && !isAway && !(isItemOut && flow.phase === 'none')
  const arriving = isAway || (isItemOut && flow.phase === 'none') ? null : flow.arriving
  const isKept = isWanted && !isScriptLost
  const phase = isKept && isRead ? 'open' : !isKept && flow.phase === 'open' ? 'leaving' : flow.phase
  return isWanted === flow.isWanted && arriving === flow.arriving && phase === flow.phase ? flow : { ...flow, isWanted, arriving, phase }
}

/** @param at the card "What friends see", or the ID of the new friend whose card comes */
export const open = (flow: Flow, at: { isAtSharing?: boolean; arriving?: string } = {}): Flow => ({ ...flow, isWanted: true, next: null, isAtSharing: at.isAtSharing ?? false, arriving: at.arriving ?? flow.arriving })

export const close = (flow: Flow): Flow => ({ ...flow, isWanted: false })

/** One motion after the other: the object goes to its place, and then the door of the friend comes. */
export const closeFor = (flow: Flow, friendId: string): Flow => ({ ...flow, isWanted: false, next: friendId })

export const cardArrived = (flow: Flow): Flow => ({ ...flow, arriving: null })

/** The object is at its place again. @returns also the friend whose door comes now */
export const comeHome = (flow: Flow, isAway: boolean): { flow: Flow; visit: string | null } => ({ flow: { ...flow, phase: 'none', next: null }, visit: isAway ? null : flow.next })
