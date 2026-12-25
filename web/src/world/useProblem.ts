import type { BookcaseView, createBookcaseViewModel, KeptThingsView, KeptThingsViewModel, OpenBookView, OpenBookViewModel, ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { say } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import { noticeText } from './papers/noticeText.ts'

export interface SlipProblem {
  text: string
  /** The same action can work now, for example after the connection is back. */
  canTryAgain: boolean
}

interface Sources {
  bookcase: BookcaseView
  bookcaseModel: ReturnType<typeof createBookcaseViewModel>
  book: OpenBookView
  bookModel: OpenBookViewModel
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  oldLabels: { view: KeptThingsView; model: KeptThingsViewModel; isInFront: boolean }
}

/** The failure that the slip of paper shows now. The next one comes after the user answered it. */
export function useProblem({ bookcase, bookcaseModel, book, bookModel, shelves, shelvesModel, oldLabels }: Sources, announce: (text: string) => void) {
  // The label itself shows the problem of its text, and the ring in front of the reader shows its own one.
  const shelfProblem = shelves.draft ? null : shelves.problem
  const ringNotice = oldLabels.isInFront ? null : oldLabels.view.notice
  const ringText = noticeText(ringNotice, 'ring')
  let problem: SlipProblem | null = null
  // The book is gone, so nothing can work again.
  if (book.whyClosed) problem = { text: say(book.whyClosed), canTryAgain: false }
  else if (book.problem) problem = { text: book.problem.text, canTryAgain: book.canTryAgain }
  else if (shelfProblem) problem = { text: shelfProblem.text, canTryAgain: shelves.canTryAgain }
  else if (bookcase.problem) problem = { text: bookcase.problem.text, canTryAgain: bookcase.canTryAgain }
  else if (ringText !== null) problem = { text: ringText, canTryAgain: ringNotice?.canTryAgain === true }

  const latest = useLatest({
    announce,
    tryAgain: () => {
      if (book.problem) bookModel.tryAgain()
      else if (shelfProblem) shelvesModel.tryAgain()
      else if (bookcase.problem) bookcaseModel.tryAgain()
      else oldLabels.model.tryAgain()
    },
    leave: () => {
      if (book.whyClosed || book.problem) bookModel.dismissProblem()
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
