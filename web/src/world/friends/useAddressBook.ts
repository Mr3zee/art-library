import { createFriendsViewModel, createInvitesViewModel, createSharingViewModel } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { gateway } from '../../gateway.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'
import { useLateScript } from '../lateScript.ts'
import { bookScript } from './bookScript.ts'

const createFriends = () => createFriendsViewModel(gateway)
const createInvites = () => createInvitesViewModel(gateway)
const createSharing = () => createSharingViewModel(gateway)

interface BookParts {
  hasScene: boolean
  /** The session ended, or a visit goes on. */
  isAway: boolean
  /** The open book, the cards, and the labels go back first. */
  clearRoom: () => void
  /** Gives the focus to the rack in the render that closes the book. */
  giveBack: () => void
  visit: (friendId: string) => void
}

/** `none`: the book is in its rack. `leaving`: it is on its way back. */
type Phase = 'none' | 'open' | 'leaving'

/** The address book of the room: where it is, and what comes after it. */
export function useAddressBook({ hasScene, isAway, clearRoom, giveBack, visit }: BookParts) {
  const [friends, friendsModel] = useViewModel(createFriends)
  const [invites, invitesModel] = useViewModel(createInvites)
  const [sharing, sharingModel] = useViewModel(createSharing)
  const [isWanted, setIsWanted] = useState(false)
  const [phase, setPhase] = useState<Phase>('none')
  /** The new friend whose card comes from a letter. Its place in the book stays empty until then. */
  const [arriving, setArriving] = useState<string | null>(null)
  /** The book opens at the card "What friends see". */
  const [isAtSharing, setIsAtSharing] = useState(false)
  /** The friend whose door comes when the book is in its rack again. */
  const next = useRef<string | null>(null)
  if (isAway && isWanted) setIsWanted(false)
  if (isAway && arriving !== null) setArriving(null)
  const isClasped = !friends.isLoaded && !!friends.failure
  const isScriptLost = useLateScript(bookScript).phase === 'failed'
  // The first load can still be on its way. The book opens when its cards are there, and when it knows if the reader must see "What friends see" first.
  const isRead = friends.isLoaded && (sharing.isLoaded || !!sharing.failure)
  if (isWanted && !isAway && isRead && !isScriptLost && phase !== 'open') setPhase('open')
  if ((!isWanted || isScriptLost) && phase === 'open') setPhase('leaving')
  const { goOn } = useLatest({
    goOn: () => {
      const { current } = next
      next.current = null
      if (current !== null && !isAway) visit(current)
    },
  })
  const onHome = () => {
    setPhase('none')
    goOn()
  }
  // Without the 3D scene, the book has no way back.
  const isLeavingAtOnce = phase === 'leaving' && !hasScene
  const latest = useLatest({ onHome })
  useEffect(() => {
    if (isLeavingAtOnce) latest.onHome()
  }, [isLeavingAtOnce, latest])
  const open = () => {
    clearRoom()
    next.current = null
    setIsWanted(true)
    bookScript.load()
    // The card was sent after the reader closed the book.
    if (friends.draft.phase === 'SENT') friendsModel.clearDraft()
    invitesModel.dismissProblem()
    friendsModel.refresh()
    sharingModel.refresh()
  }
  return {
    friends,
    friendsModel,
    invites,
    invitesModel,
    sharing,
    sharingModel,
    isOpen: phase === 'open',
    /** The book or the slip at its rack is in front of the room. */
    isThere: phase !== 'none',
    isClasped,
    /** The slip with the reason. A book without its pages goes back into the rack first. */
    hasSlip: isWanted && (isClasped || (isScriptLost && phase === 'none')),
    /** The slip has this word too. */
    tryAgain: () => {
      bookScript.load()
      friendsModel.refresh()
    },
    open: () => {
      setIsAtSharing(false)
      open()
    },
    isAtSharing,
    openSharing: () => {
      setIsAtSharing(true)
      open()
    },
    arriving,
    /** The book comes for the card of a new friend. */
    openForCard: (friendId: string) => {
      setIsAtSharing(false)
      setArriving(friendId)
      open()
    },
    cardArrived: () => {
      setArriving(null)
    },
    close: () => {
      if (!isWanted) return
      setIsWanted(false)
      giveBack()
    },
    /** One motion after the other: the book closes and goes into its rack, and then the door comes. */
    closeAndVisit: (friendId: string) => {
      next.current = friendId
      setIsWanted(false)
    },
    onHome,
  }
}

export type AddressBookState = ReturnType<typeof useAddressBook>
