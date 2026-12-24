import type { ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect, useMemo, useState } from 'react'
import { playSound } from '../sound/player.ts'
import { useLatest } from '../useLatest.ts'
import type { LabelActions } from './objects/RoomObject.ts'
import { UNDO_MS, useSlipTime } from './slipTime.ts'

/** The last move of a label by hand. */
export interface ShelfMove {
  number: number
  shelfId: string
  text: string
  /** The position before the move. */
  from: number
  startedAtMillis: number
  /** The slip lies still since this time, or `null`. */
  restedAtMillis: number | null
  windowMillis: number
}

/** The actions of the labels. A press on another label saves the open one first, so the next one waits for the server. */
export function useLabels({ draft, labels }: ShelvesView, model: ShelvesViewModel) {
  const [lastMove, setLastMove] = useState<Omit<ShelfMove, 'restedAtMillis' | 'windowMillis'> | null>(null)
  const { restedAtMillis, slipRested } = useSlipTime(lastMove, () => {
    setLastMove(null)
  })
  const [next, setNext] = useState<(() => void) | null>(null)
  const isSaving = draft?.isSaving === true
  const { run, move } = useLatest({
    move: (shelfId: string, index: number) => {
      const from = labels.findIndex((label) => label.shelfId === shelfId)
      if (from < 0 || from === index) return
      playSound('label')
      model.moveShelf(shelfId, index)
      const text = `The shelf ${labels[from]?.name ?? ''} has another place.`
      setLastMove((before) => ({ number: (before?.number ?? 0) + 1, shelfId, text, from, startedAtMillis: Date.now() }))
    },
    run: (action: () => void) => {
      if (isSaving) setNext(() => action)
      else action()
    },
  })
  useEffect(() => {
    if (isSaving || !next) return
    const frame = requestAnimationFrame(() => {
      setNext(null)
      next()
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [isSaving, next])
  const actions = useMemo(
    (): LabelActions => ({
      edit: (shelfId) => {
        run(() => {
          playSound('label')
          model.editLabel(shelfId)
        })
      },
      add: () => {
        run(() => {
          model.addShelf()
        })
      },
      move,
    }),
    [model, run, move],
  )
  // The server refused the move, or the shelf is gone.
  const isMoved = !!lastMove && labels.some(({ shelfId }) => shelfId === lastMove.shelfId) && labels[lastMove.from]?.shelfId !== lastMove.shelfId
  return {
    actions,
    lastMove: isMoved ? { ...lastMove, restedAtMillis, windowMillis: UNDO_MS } : null,
    slipRested,
    undoMove: () => {
      if (lastMove) model.moveShelf(lastMove.shelfId, lastMove.from)
      setLastMove(null)
    },
    forgetMove: () => {
      setLastMove(null)
    },
  }
}
