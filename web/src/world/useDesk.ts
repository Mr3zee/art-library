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
  /** The server reads the card. */
  isSending: boolean
  isDrawerOpen: boolean
  /** The account has the role `ADMINISTRATOR`, so the brass key is on the desk. */
  isKeeper: boolean
  /** The reader is at the keeper's side of the desk. It is never `true` without the role. */
  isAtKeeper: boolean
  /** The reader writes on the card. */
  hasForm: boolean
  /** A password link just set a password, and the card of the reader says it. */
  isPasswordSet: boolean
  /** The name on the card isn't saved, because the session ended before. */
  hasLostName: boolean
  cards: Pick<CardsState, 'front' | 'hasOther' | 'isTaken'>
  /** The bell on the bookcase: it calls the desk, and it sends it away. */
  ring: () => void
  /** Goes one step back: from the drawer or the keeper's side, and then from the desk. */
  leave: () => void
  /** Pushes the card into the slot. A card without changes only goes back into the desk. */
  handIn: () => void
  /** Takes the card out of the slot, which ends the session. */
  takeCard: () => void
  setDrawer: (isOpen: boolean) => void
  /** Goes along the desk to the keeper's side, or back to the card. */
  setAtKeeper: (isAtKeeper: boolean) => void
  toggleSound: () => void
}

const create = () => createReaderCardViewModel(gateway)

/** The front desk: the session, the cards, and the drawer. */
export function useDesk({ isRoomBusy, isThingLeaving, onHome, onPush, toggleSound }: {
  /** An open book or a label is still on its way back to the shelves. */
  isRoomBusy: boolean
  /** The address book is on its way into its rack, or the reader comes back from the ring of old labels. The desk waits for it. */
  isThingLeaving: boolean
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
  const [hasLostName, setHasLostName] = useState(false)
  const [isPasswordSet, setIsPasswordSet] = useState(false)
  const [hadPasswordCard, setHadPasswordCard] = useState(newPassword.isHere)
  const isOut = phase === 'SIGNED_OUT' || phase === 'FIRST_RUN'
  const [wasOut, setWasOut] = useState(isOut)
  if (wasOut !== isOut) {
    setWasOut(isOut)
    // A name that the reader wrote before the end of the session waits on the card. Otherwise the library opens.
    const hasName = !isOut && form?.kind === 'DISPLAY_NAME'
    setIsCalled(hasName)
    setHasLostName(hasName)
    setIsDrawerOpen(false)
    setIsTaken(false)
    setIsPasswordSet(false)
  }
  if (hadPasswordCard && !newPassword.isHere) {
    setHadPasswordCard(false)
    setIsPasswordSet(newPassword.isSet)
    // The own card comes and says that the password is set.
    if (newPassword.isSet && !isOut) setIsCalled(true)
  }
  if (hasLostName && form?.kind !== 'DISPLAY_NAME') setHasLostName(false)
  // The server didn't end the session, so the card comes back.
  if (isTaken && !card.isBusy && card.problem) setIsTaken(false)

  // The role is the only condition for the keeper's side. A sign-out, the end of the session, and an answer 403 all change it, and a later role doesn't bring the reader back.
  const isKeeper = card.account?.role === 'ADMINISTRATOR'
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

  const isHere = newPassword.isHere || (isOut && !isRoomBusy) || (isCalled && !isThingLeaving)
  const view = !isHere ? 'library' : isDrawerOpen ? 'drawer' : 'desk'
  const isAtKeeper = view === 'desk' && isKeeper && wantsKeeper
  const isSending = newPassword.isHere ? newPassword.view.step === 'SENDING' : form?.isSending === true
  const leaveDesk = () => {
    if (!isCalled || card.isBusy || isSending) return
    cardModel.closeForm()
    cardModel.forgetInvite()
    cardModel.dismissProblem()
    setIsCalled(false)
    setIsPasswordSet(false)
    setWantsKeeper(false)
    onHome('desk-call')
  }
  const setAtKeeper = (isWanted: boolean) => {
    if (isWanted && (!isKeeper || !isCalled || card.isBusy || isSending || isTaken)) return
    setIsDrawerOpen(false)
    setWantsKeeper(isWanted)
    onHome('keeper-key')
  }
  const leave = () => {
    if (isAtKeeper) setAtKeeper(false)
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
      isCardUp: view === 'desk' && !isAtKeeper && (newPassword.isHere ? !newPassword.isLeaving : phase !== 'UNKNOWN'),
      isSending,
      isDrawerOpen,
      isKeeper,
      isAtKeeper,
      hasForm: !!form,
      hasLostName,
      isPasswordSet,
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
