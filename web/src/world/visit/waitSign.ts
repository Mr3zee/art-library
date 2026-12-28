/** Where the reader waits for the answer of a friend: at the shut door, or at the television set before the door comes. */
export type WaitsAt = 'door' | 'set'

/** What the set shows of a visit. */
export type WaitSign =
  /** The friend's library didn't answer yet. */
  | { readonly kind: 'asks' }
  /** The first books are there. The set shows its picture and gives the visit to the door. */
  | { readonly kind: 'answers' }
  | { readonly kind: 'refuses'; readonly reason: string; readonly canTryAgain: boolean }

export interface WaitFacts {
  /** The reader wants to go to a friend, and is still in the own room. */
  isGoing: boolean
  /** The set didn't give this visit to the door yet. */
  isAtSet: boolean
  /** The first page of the friend's library is there. */
  hasAnswer: boolean
  refusal: { readonly text: string; readonly canTryAgain: boolean } | null
}

/** Tells who has the wait of a visit. A sign is for the set, and without one, the door comes and has the reason. `null` without a visit. */
export function planWait({ isGoing, isAtSet, hasAnswer, refusal }: WaitFacts): 'door' | WaitSign | null {
  if (!isGoing) return null
  if (!isAtSet) return 'door'
  if (hasAnswer) return { kind: 'answers' }
  return refusal ? { kind: 'refuses', reason: refusal.text, canTryAgain: refusal.canTryAgain } : { kind: 'asks' }
}
