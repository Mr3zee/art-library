import type { OpenBookView, OpenBookViewModel, ShelvesView, ShelvesViewModel, UndoView, UndoViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { useLatest } from '../useLatest.ts'
import type { ShelfMove, useLabels } from './useLabels.ts'
import type { SlipNote } from './papers/UndoSlip.tsx'

interface Sources {
  undo: UndoView
  undoModel: UndoViewModel
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  book: OpenBookView
  bookModel: OpenBookViewModel
  labels: Pick<ReturnType<typeof useLabels>, 'lastMove' | 'undoMove' | 'forgetMove'>
}

/**
 * What the slip of paper says now. A problem comes before a removal, and the removal is there again after it.
 *
 * @param isOut nobody is signed in, so the keys do nothing
 */
export function useSlip({ undo, undoModel, shelves, shelvesModel, book, bookModel, labels }: Sources, isOut: boolean, announce: (text: string) => void) {
  // The label itself shows the problem of its text.
  const shelfProblem = shelves.draft ? null : shelves.problem
  const problem = undo.problem ?? book.problem ?? shelfProblem ?? null
  // The slip is about the last thing that the user did.
  const { lastMove } = labels
  const move = lastMove && !(undo.slip && undo.slip.startedAtMillis > lastMove.startedAtMillis) ? lastMove : null
  const slip = move ? null : undo.slip
  const note = noteOf(problem?.text ?? null, move, slip)

  const latest = useLatest({
    announce,
    undo: () => {
      announce('It is back.')
      if (move) labels.undoMove()
      else undoModel.undo()
    },
    leave: () => {
      if (undo.problem) undoModel.dismissProblem()
      else if (book.problem) bookModel.dismissProblem()
      else if (shelfProblem) shelvesModel.dismissProblem()
      else if (move) labels.forgetMove()
      else undoModel.finish()
    },
  })
  const { key, kind, text } = note ?? {}
  useEffect(() => {
    if (text !== undefined) latest.announce(kind !== 'problem' ? `${text} Press Control Z to take it back.` : text)
  }, [key, kind, text, latest])

  const canUndo = (!!slip || !!move) && !isOut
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

function noteOf(problem: string | null, move: ShelfMove | null, slip: UndoView['slip']): SlipNote | null {
  if (problem !== null) return { kind: 'problem', key: `problem ${problem}`, text: problem }
  if (move) return { kind: 'move', key: `move ${String(move.number)}`, text: move.text, startedAtMillis: move.startedAtMillis, windowMillis: move.windowMillis }
  return slip ? { kind: 'removal', key: `removal ${String(slip.number)}`, text: slip.text, startedAtMillis: slip.startedAtMillis, windowMillis: slip.windowMillis } : null
}
