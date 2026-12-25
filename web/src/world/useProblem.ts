import type { BookcaseView, createBookcaseViewModel, KeptThingsView, KeptThingsViewModel, OpenBookView, OpenBookViewModel, SharingView, SharingViewModel, ShelvesView, ShelvesViewModel } from 'art-library-client'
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
}

interface Sources {
  bookcase: BookcaseView
  bookcaseModel: ReturnType<typeof createBookcaseViewModel>
  book: OpenBookView
  bookModel: OpenBookViewModel
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  sharing: SharingView
  sharingModel: SharingViewModel
  oldLabels: { view: KeptThingsView; model: KeptThingsViewModel; isInFront: boolean }
}

/** The failure that the slip of paper shows now. The next one comes after the user answered it. */
export function useProblem({ book, bookModel, shelves, shelvesModel, sharing, sharingModel, bookcase, bookcaseModel, oldLabels }: Sources, announce: (text: string) => void) {
  // The label itself shows the problem of its text, and the ring in front of the reader shows its own one.
  const shelfProblem = shelves.draft ? null : shelves.problem
  const ringNotice = oldLabels.isInFront ? null : oldLabels.view.notice
  const ringText = noticeText(ringNotice, 'ring')
  let problem: SlipProblem | null = null
  // The address book or a letter is in front of all other things.
  if (sharing.problem) problem = { text: sharing.problem.text, canTryAgain: sharing.canTryAgain, isForLetters: true }
  // The book is gone, so nothing can work again.
  else if (book.whyClosed) problem = { text: say(book.whyClosed), canTryAgain: false, isForLetters: false }
  else if (book.problem) problem = { text: book.problem.text, canTryAgain: book.canTryAgain, isForLetters: false }
  else if (shelfProblem) problem = { text: shelfProblem.text, canTryAgain: shelves.canTryAgain, isForLetters: false }
  else if (bookcase.problem) problem = { text: bookcase.problem.text, canTryAgain: bookcase.canTryAgain, isForLetters: false }
  else if (ringText !== null) problem = { text: ringText, canTryAgain: ringNotice?.canTryAgain === true, isForLetters: false }

  const latest = useLatest({
    announce,
    tryAgain: () => {
      if (sharing.problem) sharingModel.tryAgain()
      else if (book.problem) bookModel.tryAgain()
      else if (shelfProblem) shelvesModel.tryAgain()
      else if (bookcase.problem) bookcaseModel.tryAgain()
      else oldLabels.model.tryAgain()
    },
    leave: () => {
      if (sharing.problem) sharingModel.dismissProblem()
      else if (book.whyClosed || book.problem) bookModel.dismissProblem()
      else if (shelfProblem) shelvesModel.dismissProblem()
      else if (bookcase.problem) bookcaseModel.dismissProblem()
      else oldLabels.model.dismissNotice()
    },
  })
  const text = problem?.text
  useEffect(() => {
    if (text !== undefined) latest.announce(text)
  }, [text, latest])
  return { problem, tryAgain: latest.tryAgain, leave: latest.leave }
}
