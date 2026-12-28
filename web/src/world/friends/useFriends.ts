import { createFriendsViewModel, createInvitesViewModel, createSharingViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway } from '../../gateway.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'
import { useLateScript, type LateScript } from '../lateScript.ts'
import type { Visit } from '../visit/useVisit.ts'
import type { FriendsState } from './FriendsState.ts'
import { AT_HOME, cardArrived, close, closeFor, comeHome, open, settle, type Flow } from './flow.ts'

const createFriends = () => createFriendsViewModel(gateway)
const createInvites = () => createInvitesViewModel(gateway)
const createSharing = () => createSharingViewModel(gateway)

interface FriendsParts {
  /** The papers of the object. It doesn't open without them. */
  papers: LateScript<unknown>
  hasScene: boolean
  /** The session ended, or a visit goes on. */
  isAway: boolean
  isItemOut: boolean
  /** The open book, the cards, and the labels go back first. */
  clearRoom: () => void
  /** Gives the focus to the object in the render that closes it. */
  giveBack: () => void
  visit: Pick<Visit, 'sign' | 'isActive' | 'isFriendRoom' | 'start' | 'giveToPassage' | 'goHome' | 'tryAgain'>
}

/** The friends of the reader, and the object of the room that has them: where it is, and what comes after it. It doesn't know what the object looks like. */
export function useFriends({ papers, hasScene, isAway, isItemOut, clearRoom, giveBack, visit }: FriendsParts): FriendsState {
  const [friends, friendsModel] = useViewModel(createFriends)
  const [invites, invitesModel] = useViewModel(createInvites)
  const [sharing, sharingModel] = useViewModel(createSharing)
  const [before, setFlow] = useState<Flow>(AT_HOME)
  const isScriptLost = useLateScript(papers).phase === 'failed'
  const flow = settle(before, { isAway, isItemOut, isRead: friends.isLoaded && (sharing.isLoaded || !!sharing.failure), isScriptLost })
  if (flow !== before) setFlow(flow)
  const { isWanted, phase, arriving, isAtSharing } = flow
  const isClasped = !friends.isLoaded && !!friends.failure
  const { onHome } = useLatest({
    onHome: () => {
      const { flow: next, visit: friendId } = comeHome(flow, isAway)
      setFlow(next)
      visit.giveToPassage()
      if (friendId !== null) visit.start(friendId)
    },
  })
  // Without the 3D scene, the object has no way back.
  const isLeavingAtOnce = phase === 'leaving' && !hasScene
  useEffect(() => {
    if (isLeavingAtOnce) onHome()
  }, [isLeavingAtOnce, onHome])
  const openAt = (at: Parameters<typeof open>[1]) => {
    if (isItemOut) return
    clearRoom()
    setFlow(open(flow, at))
    papers.load()
    // The card was sent after the reader closed the object.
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
    isThere: phase !== 'none',
    isClasped,
    hasSlip: isWanted && (isClasped || (isScriptLost && phase === 'none')),
    tryAgain: () => {
      papers.load()
      friendsModel.refresh()
    },
    open: () => { openAt({}) },
    isAtSharing,
    openSharing: () => { openAt({ isAtSharing: true }) },
    arriving,
    openForCard: (friendId: string) => { openAt({ arriving: friendId }) },
    cardArrived: () => { setFlow(cardArrived) },
    close: () => {
      if (!isWanted) return
      setFlow(close)
      giveBack()
    },
    closeAndVisit: (friendId: string) => { setFlow((now) => closeFor(now, friendId)) },
    visit: {
      sign: visit.sign,
      isActive: visit.isActive,
      isInside: visit.isFriendRoom,
      start: (friendId: string) => { visit.start(friendId, true) },
      goOn: () => {
        setFlow(close)
        giveBack()
      },
      cancel: visit.goHome,
      tryAgain: visit.tryAgain,
    },
    onHome,
  }
}
