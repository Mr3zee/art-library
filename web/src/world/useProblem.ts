import type { KeptThingsView, KeptThingsViewModel, ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { useLatest } from '../useLatest.ts'
import { noticeText } from './papers/noticeText.ts'

export interface SlipProblem {
  text: string
  /** The same action can work now, for example after the connection is back. */
  canTryAgain: boolean
}

interface Sources {
  /** The problem of the open item. */
  item: (SlipProblem & { tryAgain: () => void; leave: () => void }) | null | undefined
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  oldLabels: { view: KeptThingsView; model: KeptThingsViewModel; isInFront: boolean }
}

/** The failure that the slip of paper shows now. The next one comes after the user answered it. */
export function useProblem({ item, shelves, shelvesModel, oldLabels }: Sources, announce: (text: string) => void) {
  // The label itself shows the problem of its text, and the ring in front of the reader shows its own one.
  const shelfProblem = shelves.draft ? null : shelves.problem
  const ringNotice = oldLabels.isInFront ? null : oldLabels.view.notice
  const ringText = noticeText(ringNotice, 'ring')
  let problem: SlipProblem | null = null
  if (item) problem = item
  else if (shelfProblem) problem = { text: shelfProblem.text, canTryAgain: shelves.canTryAgain }
  else if (ringText !== null) problem = { text: ringText, canTryAgain: ringNotice?.canTryAgain === true }

  const latest = useLatest({
    announce,
    tryAgain: () => {
      if (item) item.tryAgain()
      else if (shelfProblem) shelvesModel.tryAgain()
      else oldLabels.model.tryAgain()
    },
    leave: () => {
      if (item) item.leave()
      else if (shelfProblem) shelvesModel.dismissProblem()
      else oldLabels.model.dismissNotice()
    },
  })
  const text = problem?.text
  useEffect(() => {
    if (text !== undefined) latest.announce(text)
  }, [text, latest])
  return { problem, tryAgain: latest.tryAgain, leave: latest.leave }
}
