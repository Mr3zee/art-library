import type { LetterView } from 'art-library-client'
import type { LetterAnswer, LetterQuestion } from '../../../friends/LetterWords.tsx'

/** What happens to the cartridge of an answered letter: it falls, it goes into the slot, or it is a friend now. */
export type LetterEnd = { kind: 'falls' | 'posted' } | { kind: 'friend'; friendId: string }

export interface LetterInHand {
  /** The letter as it was. An answered one isn't in the list any more, and the words stay. */
  readonly letter: LetterView
  readonly isOpen: boolean
  readonly question: LetterQuestion | null
  readonly answer: LetterAnswer | null
  readonly isSheetOut: boolean
  readonly end: LetterEnd | null
}

export const takeLetter = (letter: LetterView): LetterInHand => ({ letter, isOpen: true, question: null, answer: null, isSheetOut: false, end: null })

/** The two keys, and the words that the reader must not miss, need more space than the label has (P-262). */
export const hasSheet = ({ newLock, isFriendAlready, hasUnconfirmedInvite }: LetterView): boolean => newLock != null || isFriendAlready || hasUnconfirmedInvite
