import type { KeptThingsView, KeptThingsViewModel, OpenBookView, OpenBookViewModel, ShelvesView, ShelvesViewModel, UndoView, UndoViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { useLatest } from '../useLatest.ts'
import type { AddedBooks, Catalog } from './useCatalog.ts'
import type { ShelfMove, useLabels } from './useLabels.ts'
import { noticeText } from './papers/noticeText.ts'
import type { SlipNote } from './papers/UndoSlip.tsx'

interface Sources {
  undo: UndoView
  undoModel: UndoViewModel
  shelves: ShelvesView
  shelvesModel: ShelvesViewModel
  oldLabels: { view: KeptThingsView; model: KeptThingsViewModel; isInFront: boolean }
  book: OpenBookView
  bookModel: OpenBookViewModel
  labels: Pick<ReturnType<typeof useLabels>, 'lastMove' | 'undoMove' | 'forgetMove' | 'slipRested'>
  catalog: Pick<Catalog, 'added' | 'takeBack' | 'forgetAdded' | 'slipRested'>
}

/**
 * What the slip of paper says now. A problem comes before a removal, and the removal is there again after it.
 *
 * @param isOut nobody is signed in, so the keys do nothing
 * @param isAtDesk the slip waits below the window
 */
export function useSlip({ undo, undoModel, shelves, shelvesModel, oldLabels, book, bookModel, labels, catalog }: Sources, isOut: boolean, isAtDesk: boolean, announce: (text: string) => void) {
  // The label itself shows the problem of its text.
  const shelfProblem = shelves.draft ? null : shelves.problem
  // The tag of the ring shows its own problem.
  const ringProblem = oldLabels.isInFront ? null : noticeText(oldLabels.view.notice, 'ring')
  const problem = (undo.problem ?? book.problem ?? shelfProblem)?.text ?? ringProblem
  // The slip is about the last thing that the user did.
  const { lastMove } = labels
  const newest = Math.max(undo.slip?.startedAtMillis ?? 0, lastMove?.startedAtMillis ?? 0, catalog.added?.startedAtMillis ?? 0)
  const added = catalog.added?.startedAtMillis === newest ? catalog.added : null
  const move = !added && lastMove?.startedAtMillis === newest ? lastMove : null
  const slip = added || move ? null : undo.slip
  const note = noteOf(problem, added, move, slip)

  const latest = useLatest({
    announce,
    undo: () => {
      announce(added ? (added.isList ? 'The books are back in the drawer.' : 'The book is back in the drawer.') : 'It is back.')
      if (added) catalog.takeBack()
      else if (move) labels.undoMove()
      else undoModel.undo()
    },
    /** The user can press the slip now, so its time starts. */
    rested: () => {
      if (problem !== null) return
      if (added) catalog.slipRested()
      else if (move) labels.slipRested()
      else if (slip) undoModel.slipRested(slip.number)
    },
    leave: () => {
      if (undo.problem) undoModel.dismissProblem()
      else if (book.problem) bookModel.dismissProblem()
      else if (shelfProblem) shelvesModel.dismissProblem()
      else if (ringProblem !== null) oldLabels.model.dismissNotice()
      else if (added) catalog.forgetAdded()
      else if (move) labels.forgetMove()
      else undoModel.finish()
    },
  })
  const { key, kind, text } = note ?? {}
  // A new text on a slip that lies there already can be pressed at once. The time also goes on when the user leaves the slip
  // for the desk.
  const [isStill, setIsStill] = useState(false)
  useEffect(() => {
    if (key !== undefined && (isStill || isAtDesk)) latest.rested()
  }, [key, isStill, isAtDesk, latest])
  useEffect(() => {
    if (text !== undefined) latest.announce(kind !== 'problem' ? `${text} Press Control Z to take it back.` : text)
  }, [key, kind, text, latest])

  const canUndo = (!!slip || !!move || !!added) && !isOut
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
  return { note, undo: latest.undo, leave: latest.leave, setIsStill }
}

function noteOf(problem: string | null, added: AddedBooks | null, move: ShelfMove | null, slip: UndoView['slip']): SlipNote | null {
  if (problem !== null) return { kind: 'problem', key: `problem ${problem}`, text: problem }
  if (added) return { kind: added.isList ? 'list' : 'added', key: `added ${String(added.number)}`, text: added.text, restedAtMillis: added.restedAtMillis, windowMillis: added.windowMillis }
  if (move) return { kind: 'move', key: `move ${String(move.number)}`, text: move.text, restedAtMillis: move.restedAtMillis, windowMillis: move.windowMillis }
  return slip ? { kind: 'removal', key: `removal ${String(slip.number)}`, text: slip.text, restedAtMillis: slip.restedAtMillis ?? null, windowMillis: slip.windowMillis } : null
}
