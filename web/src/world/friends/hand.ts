import type { AddressCardView, InviteLinkView } from 'art-library-client'
import type { FriendsState } from './FriendsState.ts'

/** The first press shows what happens. `rub`: the reader takes a sent request back. */
export type Farewell = 'remove' | 'block' | 'rub'

interface FriendInHand {
  readonly kind: 'friend'
  readonly id: string
  /** The card as it was. A removed friend isn't in the list any more, and the words stay until the thing is gone. */
  readonly card: AddressCardView
  readonly asks: Farewell | null
  /** The second pull ended the friendship. */
  readonly isTorn: boolean
  /** The rubber took the request away. The thing is blank. */
  readonly isRubbed: boolean
  readonly isOpen: boolean
}

interface EmptyInHand {
  readonly kind: 'empty'
  readonly isOpen: boolean
}

interface InviteInHand {
  readonly kind: 'invite'
  /** An invite of the list, or `null` for a blank one. */
  readonly invite: InviteLinkView | null
  readonly asks: boolean
  readonly isTorn: boolean
  readonly isOpen: boolean
}

/** The one thing of the friends that the reader took: a friend, an empty card, or an invite. It is the same in each form: a card of the book, or a cartridge of the set. */
export type Hand = FriendInHand | EmptyInHand | InviteInHand

export const takeFriend = (card: AddressCardView): FriendInHand => ({ kind: 'friend', id: card.id, card, asks: null, isTorn: false, isRubbed: false, isOpen: true })
export const takeEmpty = (): EmptyInHand => ({ kind: 'empty', isOpen: true })
export const takeInvite = (invite: InviteLinkView | null): InviteInHand => ({ kind: 'invite', invite, asks: false, isTorn: false, isOpen: true })

/** The second press can't be taken back. */
export const isAnswered = (hand: Hand): boolean => hand.kind === 'friend' ? hand.isTorn || hand.isRubbed : hand.kind === 'invite' && hand.isTorn

/** The thing goes to its place. @returns the same hand after the second press, because such a thing has no place any more */
export function putBack(hand: Hand): Hand {
  if (isAnswered(hand)) return hand
  if (hand.kind === 'friend') return { ...hand, isOpen: false, asks: null }
  return hand.kind === 'empty' ? { ...hand, isOpen: false } : { ...hand, isOpen: false, asks: false }
}

/** The second press: it tells the server, and the thing ends. @returns the same hand when the first press didn't ask, or when it ended already */
export function end(hand: Hand, { friendsModel, invitesModel }: Pick<FriendsState, 'friendsModel' | 'invitesModel'>): Hand {
  if (hand.kind === 'empty' || !hand.asks || isAnswered(hand)) return hand
  if (hand.kind === 'invite') {
    if (!hand.invite) return hand
    invitesModel.revoke(hand.invite.id)
    return { ...hand, isTorn: true }
  }
  if (hand.asks === 'rub') {
    friendsModel.cancelRequest(hand.id)
    return { ...hand, isRubbed: true }
  }
  if (hand.asks === 'block') friendsModel.blockAddress(hand.card.address)
  else friendsModel.removeFriend(hand.id)
  return { ...hand, isTorn: true }
}

/** The first press on a friend. `null` steps back from it. */
export const askFriend = (hand: Hand, asks: Farewell | null): Hand => hand.kind === 'friend' && !isAnswered(hand) ? { ...hand, asks } : hand

/** The first press on an invite of the list. */
export const askInvite = (hand: Hand): Hand => hand.kind === 'invite' && hand.invite && !hand.isTorn ? { ...hand, asks: true } : hand

/** The thing without words goes to its place. */
export const layDown = (hand: Hand): Hand => ({ ...hand, isOpen: false })
