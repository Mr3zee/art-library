import type { BookcaseView, createBookcaseViewModel, DeliveryView, DeliveryViewModel, KeptThingsView, KeptThingsViewModel, SharingView, SharingViewModel, ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { say } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import { noticeText } from './papers/noticeText.ts'

export interface SlipProblem {
  text: string
  /** The same action can work now, for example after the connection is back. */
  canTryAgain: boolean
  /** A letter has the boxes of the card "What friends see", so the slip comes in front of it too. */
  isForLetters: boolean
  /** The desk is in the view, so the slip comes in front of it. */
  isAtDesk?: boolean
}

interface Sources {
  bookcase: BookcaseView
  bookcaseModel: ReturnType<typeof createBookcaseViewModel>
  /** The problem of the open item. */
  item: (Omit<SlipProblem, 'isForLetters'> & { tryAgain: () => void; leave: () => void }) | null | undefined
  /** The problem of the card catalog, when a second try can solve it. */
  catalog: (Omit<SlipProblem, 'isForLetters'> & { tryAgain: () => void; leave: () => void }) | null
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  sharing: SharingView
  sharingModel: SharingViewModel
  oldLabels: { view: KeptThingsView; model: KeptThingsViewModel; isInFront: boolean }
  delivery: DeliveryView
  deliveryModel: DeliveryViewModel
}

/** The failure that the slip of paper shows now. The next one comes after the user answered it. */
export function useProblem({ item, catalog, shelves, shelvesModel, sharing, sharingModel, bookcase, bookcaseModel, oldLabels, delivery, deliveryModel }: Sources, announce: (text: string) => void) {
  // The label itself shows the problem of its text, and the ring in front of the reader shows its own one.
  const shelfProblem = shelves.draft ? null : shelves.problem
  const ringNotice = oldLabels.isInFront ? null : oldLabels.view.notice
  const ringText = noticeText(ringNotice, 'ring')
  let problem: SlipProblem | null = null
  // The address book or a letter is in front of all other things.
  if (sharing.problem) problem = { text: say(sharing.problem.message), canTryAgain: sharing.canTryAgain, isForLetters: true }
  else if (item) problem = { text: item.text, canTryAgain: item.canTryAgain, isForLetters: false }
  else if (catalog) problem = { text: catalog.text, canTryAgain: catalog.canTryAgain, isForLetters: false }
  else if (shelfProblem) problem = { text: say(shelfProblem.message), canTryAgain: shelves.canTryAgain, isForLetters: false }
  else if (bookcase.problem) problem = { text: say(bookcase.problem.message), canTryAgain: bookcase.canTryAgain, isForLetters: false }
  // The book is on the deck again, so the reader gives it its place again. The slip has nothing to repeat.
  else if (delivery.notice) problem = { text: say(delivery.notice.message), canTryAgain: false, isForLetters: false }
  else if (ringText !== null) problem = { text: ringText, canTryAgain: ringNotice?.canTryAgain === true, isForLetters: false }

  const latest = useLatest({
    announce,
    tryAgain: () => {
      if (sharing.problem) sharingModel.tryAgain()
      else if (item) item.tryAgain()
      else if (catalog) catalog.tryAgain()
      else if (shelfProblem) shelvesModel.tryAgain()
      else if (bookcase.problem) bookcaseModel.tryAgain()
      else oldLabels.model.tryAgain()
    },
    leave: () => {
      if (sharing.problem) sharingModel.dismissProblem()
      else if (item) item.leave()
      else if (catalog) catalog.leave()
      else if (shelfProblem) shelvesModel.dismissProblem()
      else if (bookcase.problem) bookcaseModel.dismissProblem()
      else if (delivery.notice) deliveryModel.dismissNotice()
      else oldLabels.model.dismissNotice()
    },
  })
  const text = problem?.text
  useEffect(() => {
    if (text !== undefined) latest.announce(text)
  }, [text, latest])
  return { problem, tryAgain: latest.tryAgain, leave: latest.leave }
}
