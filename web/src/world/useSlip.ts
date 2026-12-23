import type { OpenBookView, OpenBookViewModel, ShelvesView, ShelvesViewModel, UndoView, UndoViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { useLatest } from '../useLatest.ts'
import type { SlipNote } from './papers/UndoSlip.tsx'

interface Sources {
  undo: UndoView
  undoModel: UndoViewModel
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  book: OpenBookView
  bookModel: OpenBookViewModel
}

/** What the slip of paper says now. A problem comes before a removal, and the removal is there again after it. */
export function useSlip({ undo, undoModel, shelves, shelvesModel, book, bookModel }: Sources, announce: (text: string) => void) {
  // The label itself shows the problem of its text.
  const shelfProblem = shelves.draft ? null : shelves.problem
  const problem = undo.problem ?? book.problem ?? shelfProblem ?? null
  const { slip } = undo
  const note: SlipNote | null = problem
    ? { kind: 'problem', key: `problem ${problem.text}`, text: problem.text }
    : slip
      ? { kind: 'removal', key: `removal ${String(slip.number)}`, text: slip.text, startedAtMillis: slip.startedAtMillis, windowMillis: slip.windowMillis }
      : null

  const latest = useLatest({
    announce,
    undo: () => {
      announce('It is back.')
      undoModel.undo()
    },
    leave: () => {
      if (undo.problem) undoModel.dismissProblem()
      else if (book.problem) bookModel.dismissProblem()
      else if (shelfProblem) shelvesModel.dismissProblem()
      else undoModel.finish()
    },
  })
  const { key, kind, text } = note ?? {}
  useEffect(() => {
    if (text !== undefined) latest.announce(kind === 'removal' ? `${text} Press Control Z to take it back.` : text)
  }, [key, kind, text, latest])

  const canUndo = !!slip
  useEffect(() => {
    if (!canUndo) return
    const onKeyDown = (event: KeyboardEvent) => {
      const isUndo = event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
      // A field undoes its own text.
      if (!isUndo || (event.target instanceof HTMLElement && event.target.matches('input, textarea'))) return
      event.preventDefault()
      latest.undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [canUndo, latest])
  return { note, undo: latest.undo, leave: latest.leave }
}
