import type { createBookcaseViewModel, VisitView } from 'art-library-client'
import { formats } from '../../texts/texts.ts'
import type { RoomItem } from '../objects/RoomObject.ts'
import type { Visit } from './useVisit.ts'

/** What the reader can use in the room of a friend. All other things of the own room aren't there, or they are only furniture. */
const FRIEND_ITEMS = new Set(['lever', 'cart-lever', 'lamp', 'bell'])

export const isInFriendRoom = ({ name }: RoomItem) => FRIEND_ITEMS.has(name)

type BookcaseModel = ReturnType<typeof createBookcaseViewModel>

/** The room of a friend has the same objects and the same pointer. A book can only go into the hand and back. */
export function readOnly({ bookcaseModel, refresh }: Pick<Visit, 'bookcaseModel' | 'refresh'>): Pick<BookcaseModel, RoomActions> {
  const nothing = () => undefined
  const putBack = () => {
    bookcaseModel.putBack()
  }
  return {
    pickUp: (itemId) => {
      bookcaseModel.pickUp(itemId)
    },
    putBack,
    drop: putBack,
    reload: refresh,
    carryOver: nothing,
    carryAway: nothing,
    carryLeft: nothing,
    carryRight: nothing,
    carryUp: nothing,
    carryDown: nothing,
    dismissNotice: nothing,
  }
}

type RoomActions = 'pickUp' | 'putBack' | 'drop' | 'reload' | 'carryOver' | 'carryAway' | 'carryLeft' | 'carryRight' | 'carryUp' | 'carryDown' | 'dismissNotice'

/** The name of the friend without the address, for a text that names the address in another place. */
export const nameOf = ({ displayName, address }: VisitView): string => displayName || address?.split('@')[0] || 'a friend'

/** `500 of 2,000 books`. It is `null` when all books are there. */
export function loadedText({ phase, progress }: VisitView): string | null {
  if (phase !== 'LOADING' || !progress) return null
  const { number } = formats()
  return `${number(progress.books)} of ${number(progress.bookCount)} books`
}
