import { createReaderCardViewModel, type ReaderCardView, type ReaderCardViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway } from '../gateway.ts'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import type { DeskView } from './deskPlan.ts'

/** What the objects of the front desk know and do. */
export interface DeskControls {
  view: DeskView
  /** Nobody is signed in: the reader is at the desk, and the bookcase is empty. */
  isOut: boolean
  /** The card stands above the desk. Otherwise only the line with the name is visible. */
  isCardUp: boolean
  /** The server reads the card. */
  isSending: boolean
  isDrawerOpen: boolean
  /** An open book is in front of the desk, so the card goes down into it. */
  isBookOut: boolean
  readerName: string
  raiseCard: () => void
  /** Goes one step back: from the drawer, and then from the card. */
  leave: () => void
  handIn: () => void
  setDrawer: (isOpen: boolean) => void
  toggleSound: () => void
}

const create = () => createReaderCardViewModel(gateway)

/** The front desk: the session, the card of the reader, and the drawer. */
export function useDesk({ isWaiting, isBookOut, onHome, toggleSound }: {
  /** The room isn't on the screen yet, so the reader doesn't go to the desk. */
  isWaiting: boolean
  /** An open book is in front of the desk. */
  isBookOut: boolean
  onHome: (item: string) => void
  toggleSound: () => void
}): {
  card: ReaderCardView
  cardModel: ReaderCardViewModel
  desk: DeskControls
} {
  const [card, cardModel] = useViewModel(create)
  const [isRaised, setIsRaised] = useState(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const isOut = !isWaiting && (card.phase === 'SIGNED_OUT' || card.phase === 'FIRST_RUN')
  const [wasOut, setWasOut] = useState(isOut)
  if (wasOut !== isOut) {
    setWasOut(isOut)
    // The library opens after the sign-in, and the drawer isn't in its way.
    setIsRaised(false)
    if (!isOut) setIsDrawerOpen(false)
  }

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

  // At the end of a session, the open book goes back to its board first.
  const isCardUp = (isOut && !isBookOut) || isRaised
  const isSending = card.form?.isSending === true && isOut
  const actions = useLatest({
    raiseCard: () => {
      setIsRaised(true)
    },
    leave: () => {
      if (isDrawerOpen) {
        setIsDrawerOpen(false)
        if (!isCardUp) onHome('desk-drawer')
      } else if (isRaised && !card.isBusy && card.form?.isSending !== true) {
        cardModel.closeForm()
        cardModel.forgetInvite()
        cardModel.dismissProblem()
        setIsRaised(false)
        onHome('desk-card')
      }
    },
    handIn: () => {
      cardModel.submit()
    },
    setDrawer: setIsDrawerOpen,
    toggleSound,
  })
  return {
    card,
    cardModel,
    desk: { view: isDrawerOpen ? 'drawer' : isCardUp ? 'desk' : 'library', isOut, isCardUp, isSending, isDrawerOpen, isBookOut, readerName: card.account?.displayName ?? 'the reader', ...actions },
  }
}
