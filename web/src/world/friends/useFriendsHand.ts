import type { AddressCardView, InviteLinkView } from 'art-library-client'
import { useEffect, useState } from 'react'
import type { FriendsState } from './FriendsState.ts'
import { askFriend, askInvite, end, isAnswered, layDown, putBack, takeEmpty, takeFriend, takeInvite, type Farewell, type Hand } from './hand.ts'

/** The thing of the friends in the hand of the reader, and the request on its way. Each form shows it as its own thing. */
export function useFriendsHand(state: FriendsState) {
  const { friends, friendsModel, invites, invitesModel, sharing, sharingModel, isOpen } = state
  const [hand, setHand] = useState<Hand | null>(null)
  /** The request is on its way to the friend, or the object must tell why it wasn't sent, also after the reader closed it. */
  const [isSending, setIsSending] = useState(() => friends.draft.phase === 'SENDING' || (friends.draft.phase === 'CHECKING' && friends.problem !== null))
  if (!isOpen && hand?.isOpen && !isAnswered(hand)) setHand(putBack(hand))
  // The answer came after its card was away. Nobody can read the link then.
  const isLinkLeft = invites.newLink != null && hand?.kind !== 'invite'
  useEffect(() => {
    if (isLinkLeft) invitesModel.putAwayNewLink()
  }, [isLinkLeft, invitesModel])
  const change = (step: (hand: Hand) => Hand) => {
    if (hand) setHand(step(hand))
  }
  return {
    hand,
    isSending,
    takeFriend: (card: AddressCardView) => {
      if (!hand) setHand(takeFriend(card))
    },
    takeEmpty: () => {
      if (hand || isSending) return
      friendsModel.clearDraft()
      setHand(takeEmpty())
    },
    /** @param invite an invite of the list, or `null` for a blank one */
    takeInvite: (invite: InviteLinkView | null) => {
      if (hand) return
      invitesModel.dismissProblem()
      setHand(takeInvite(invite))
    },
    /** The blank in the hand becomes an invite. */
    inviteInstead: () => {
      if (hand?.kind !== 'empty' || isSending) return
      friendsModel.clearDraft()
      invitesModel.dismissProblem()
      setHand(takeInvite(null))
    },
    /** The first press. `null` steps back from it. */
    askFriend: (asks: Farewell | null) => { change((now) => askFriend(now, asks)) },
    askInvite: () => { change(askInvite) },
    /** The second press. @returns `true` when it ended something */
    end: (): boolean => {
      const next = hand && end(hand, state)
      if (next === hand) return false
      setHand(next)
      return true
    },
    /** @returns `false` when the hand is empty, or when the thing has no place any more */
    putBack: (): boolean => {
      if (!hand || isAnswered(hand)) return false
      setHand(putBack(hand))
      return true
    },
    /** The thing without words goes to its place. */
    layDown: () => { change(layDown) },
    /** The thing is at its place, or it is gone. */
    letGo: () => {
      if (hand?.kind === 'empty' && !isSending) friendsModel.clearDraft()
      setHand(null)
    },
    /** The card goes to its place at once. Its way is the same for each answer (P-046). */
    send: () => {
      if (sharing.mustReview) sharingModel.confirm()
      setIsSending(true)
      friendsModel.sendRequest()
      change(putBack)
    },
    /** The own server answered. @returns the address of the sent request. After a refusal, the card is in the hand again, with the reason. */
    takeAnswer: (): string | null => {
      setIsSending(false)
      const { phase, recipient } = friends.draft
      if (phase !== 'SENT') {
        setHand(takeEmpty())
        return null
      }
      friendsModel.clearDraft()
      return recipient ?? ''
    },
  }
}
