import { createReaderCardViewModel, type ReaderCardView, type ReaderCardViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway } from '../gateway.ts'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import type { DeskView } from './deskPlan.ts'
import type { CardsState } from './objects/DeskCards.ts'
import { useNewPassword, type NewPasswordState } from './useNewPassword.ts'

/** What the objects of the front desk know and do. */
export interface DeskControls {
  view: DeskView
  /** The reader wants the desk. It can still wait for a thing that goes back to its place. */
  isCalled: boolean
  /** Nobody is signed in: the reader is at the desk, and the bookcase is empty. */
  isOut: boolean
  /** The card stands above the desk. */
  isCardUp: boolean
  /** Only the edge of the card is up. The reader pulls it to sign out, and can write nothing. */
  isCardEdge: boolean
  /** The server reads the card. */
  isSending: boolean
  isDrawerOpen: boolean
  /** The account has the role `ADMINISTRATOR`, so the brass key is on the desk. */
  isKeeper: boolean
  /** The reader is at the keeper's side of the desk. It is never `true` without the role. */
  isAtKeeper: boolean
  /** The reader is at the figures of the rooms. */
  isAtRooms: boolean
  /** The reader writes on the card. */
  hasForm: boolean
  /** A password link just set a password, and the card of the reader says it. */
  isPasswordSet: boolean
  /** The reader just signed in, and the app doesn't know the rooms yet. */
  isArriving: boolean
  /** The name on the card isn't saved, because the session ended before. */
  hasLostName: boolean
  cards: Pick<CardsState, 'front' | 'hasOther' | 'isTaken'>
  /** The bell on the bookcase: it calls the desk, and it sends it away. */
  ring: () => void
  /** Goes one step back: from the drawer, the keeper's side, or the figures, and then from the desk. */
  leave: () => void
  /** Pushes the card into the slot. A card without changes only goes back into the desk. */
  handIn: () => void
  /** Takes the card out of the slot, which ends the session. */
  takeCard: () => void
  setDrawer: (isOpen: boolean) => void
  /** Goes along the desk to the keeper's side, or back to the card. */
  setAtKeeper: (isAtKeeper: boolean) => void
  /** Calls the desk from the room, and goes along it to the keeper's side when nothing is in front of the reader any more. */
  callAtKeeper: () => void
  /** Goes along the desk to the figures of the rooms, or back to the card. */
  setAtRooms: (isAtRooms: boolean) => void
  toggleSound: () => void
}

const create = () => createReaderCardViewModel(gateway)

/** The front desk: the session, the cards, and the drawer. */
export function useDesk({ isRoomBusy, isThingLeaving, isFirst, isAsking, areRoomsKnown, onHome, onPush, toggleSound }: {
  /** An open book or a label is still on its way back to the shelves. */
  isRoomBusy: boolean
  /** The address book is on its way into its rack, or the reader comes back from the ring of old labels. The desk waits for it. */
  isThingLeaving: boolean
  /** The reader has no room yet, or the first one just came. The figures of the rooms are in front of the card slot, see `useFirstRoom`. */
  isFirst: boolean
  /** The question stands in front of the reader, who can sign out then (P-293). */
  isAsking: boolean
  /** The app knows the rooms of the reader, or it can't get them. */
  areRoomsKnown: boolean
  onHome: (item: string) => void
  /** The card gets a push from the hand. */
  onPush: () => void
  toggleSound: () => void
}): {
  card: ReaderCardView
  cardModel: ReaderCardViewModel
  desk: DeskControls
  /** The card of a password link. It is in front of the card of the reader, whoever is signed in. */
  newPassword: NewPasswordState
} {
  const [card, cardModel] = useViewModel(create)
  const newPassword = useNewPassword()
  const { phase, form } = card
  const [isCalled, setIsCalled] = useState(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [isTaken, setIsTaken] = useState(false)
  const [wantsKeeper, setWantsKeeper] = useState(false)
  const [wantsRooms, setWantsRooms] = useState(false)
  const [hasLostName, setHasLostName] = useState(false)
  const [isPasswordSet, setIsPasswordSet] = useState(false)
  const [hadPasswordCard, setHadPasswordCard] = useState(newPassword.isHere)
  const isOut = phase === 'SIGNED_OUT' || phase === 'FIRST_RUN'
  const [wasOut, setWasOut] = useState(isOut)
  /** The reader just signed in, and the desk waits for the rooms. Else it would go down and come up again for the question. */
  const [isArriving, setIsArriving] = useState(false)
  if (wasOut !== isOut) {
    setWasOut(isOut)
    // A name that the reader wrote before the end of the session waits on the card. Otherwise the library opens.
    const hasName = !isOut && form?.kind === 'DISPLAY_NAME'
    setIsCalled(hasName)
    setHasLostName(hasName)
    setIsDrawerOpen(false)
    setWantsRooms(false)
    setIsTaken(false)
    setIsPasswordSet(false)
    setIsArriving(!isOut)
  }
  if (isArriving && areRoomsKnown) setIsArriving(false)
  // The card goes away for the question, and the library opens after it.
  if (isFirst && isCalled) setIsCalled(false)
  if (hadPasswordCard && !newPassword.isHere) {
    setHadPasswordCard(false)
    setIsPasswordSet(newPassword.isSet)
    // The own card comes and says that the password is set.
    if (newPassword.isSet && !isOut && !isFirst) setIsCalled(true)
  }
  if (hasLostName && form?.kind !== 'DISPLAY_NAME') setHasLostName(false)
  // The server didn't end the session, so the card comes back.
  if (isTaken && !card.isBusy && card.problem) setIsTaken(false)

  // The role is the only condition for the keeper's side. A sign-out, the end of the session, and an answer 403 all change it, and a later role doesn't bring the reader back.
  // The key stands in front of the figures, so it comes after the first choice.
  const isKeeper = card.account?.role === 'ADMINISTRATOR' && !isFirst && !isArriving
  if (wantsKeeper && !isKeeper) setWantsKeeper(false)

  // The reader can sign in or out in another tab.
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) cardModel.checkSession()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cardModel])

  const isHere = newPassword.isHere || (isOut && !isRoomBusy) || isFirst || isArriving || (isCalled && !isThingLeaving)
  const view = !isHere ? 'library' : isDrawerOpen && !isFirst ? 'drawer' : 'desk'
  const isAtKeeper = view === 'desk' && isKeeper && wantsKeeper
  const isAtRooms = view === 'desk' && !isAtKeeper && !isOut && wantsRooms
  const isSending = newPassword.isHere ? newPassword.view.step === 'SENDING' : form?.isSending === true
  const leaveDesk = () => {
    if (!isCalled || card.isBusy || isSending) return
    cardModel.closeForm()
    cardModel.forgetInvite()
    cardModel.dismissProblem()
    setIsCalled(false)
    setIsPasswordSet(false)
    setWantsKeeper(false)
    setWantsRooms(false)
    onHome('desk-call')
  }
  /** The reader can go away from the card. */
  const canWalk = isCalled && !card.isBusy && !isSending && !isTaken
  const setAtKeeper = (isWanted: boolean) => {
    if (isWanted && (!isKeeper || !canWalk)) return
    setIsDrawerOpen(false)
    setWantsRooms(false)
    setWantsKeeper(isWanted)
    onHome('keeper-key')
  }
  const callAtKeeper = () => {
    if (!isKeeper || isOut || isCalled) return
    setIsDrawerOpen(false)
    setWantsRooms(false)
    setIsCalled(true)
    setWantsKeeper(true)
  }
  const setAtRooms = (isWanted: boolean) => {
    if (isWanted && (!canWalk || newPassword.isHere)) return
    setIsDrawerOpen(false)
    setWantsKeeper(false)
    setWantsRooms(isWanted)
    onHome('rooms-sign')
  }
  const leave = () => {
    if (isAtKeeper) setAtKeeper(false)
    else if (isAtRooms) setAtRooms(false)
    else if (isDrawerOpen) {
      setIsDrawerOpen(false)
      onHome('desk-drawer')
    } else if (newPassword.isHere) newPassword.leave()
    else leaveDesk()
  }
  const actions = useLatest({
    ring: () => {
      setIsDrawerOpen(false)
      if (newPassword.isHere) newPassword.leave()
      else if (isCalled) leaveDesk()
      else if (!isOut) setIsCalled(true)
    },
    leave,
    handIn: () => {
      if (isSending || isTaken) return
      onPush()
      if (newPassword.isHere) {
        if (newPassword.view.step === 'REFUSED') newPassword.leave()
        else newPassword.model.submit()
      } else if (!form) leave()
      else if (isUnchanged(card)) cardModel.closeForm()
      else cardModel.submit()
    },
    takeCard: () => {
      if (isOut || card.isBusy || isSending) return
      setIsTaken(true)
      cardModel.signOut()
    },
    setDrawer: setIsDrawerOpen,
    setAtKeeper,
    callAtKeeper,
    setAtRooms,
    toggleSound,
  })
  const isNew = form?.kind === 'REGISTER'
  return {
    card,
    cardModel,
    newPassword,
    desk: {
      view,
      isCalled,
      isOut,
      isCardUp: view === 'desk' && !isAtKeeper && !isAtRooms && (newPassword.isHere ? !newPassword.isLeaving : phase !== 'UNKNOWN' && !isFirst && !isArriving),
      isCardEdge: view === 'desk' && isAsking && !isOut && !newPassword.isHere,
      isSending,
      isDrawerOpen,
      isKeeper,
      isAtKeeper,
      isAtRooms,
      hasForm: !!form,
      hasLostName,
      isPasswordSet,
      isArriving,
      cards: newPassword.isHere ? { front: 'new', hasOther: false, isTaken: false } : { front: isNew ? 'new' : 'reader', hasOther: phase === 'SIGNED_OUT' && !card.registerRefusal, isTaken },
      ...actions,
    },
  }
}

/** The reader opened a line of the own card and wrote nothing new on it. */
function isUnchanged({ form, account }: ReaderCardView): boolean {
  if (form?.kind === 'DISPLAY_NAME') return form.fields[0]?.text === account?.displayName
  return form?.kind === 'PASSWORD' && form.fields.every(({ text }) => text === '')
}
