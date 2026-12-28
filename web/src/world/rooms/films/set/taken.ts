import { createContext, type ReactNode } from 'react'
import type { Public } from '../../../objects/RoomObject.ts'
import type { Rect } from '../../../papers/rect.ts'
import type { FriendsSet } from '../FriendsSet.ts'
import type { LetterEnd } from './letterInHand.ts'

export interface TakenCartridge {
  readonly set: Public<FriendsSet>
  /** The cartridge in the row. */
  readonly id: string
  /** The paper on its broad side on the window when it is in the hand. */
  readonly rect: Rect
  /** It goes into the slot when the reader lets it go, and not back to the row. */
  readonly isForSlot: boolean
  /** The end of an answered letter, when its sheet is in it again. */
  readonly end: LetterEnd | null
  /** The rubber took its words away, so it has no place in the row any more. */
  readonly isBlank: boolean
  /** A problem of the friends that the label shows above its words. */
  readonly note: ReactNode
}

export const TakenContext = createContext<TakenCartridge | null>(null)
