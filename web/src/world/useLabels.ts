import type { ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect, useMemo, useState } from 'react'
import { playSound } from '../sound/player.ts'
import { useLatest } from '../useLatest.ts'
import type { LabelActions } from './objects/RoomObject.ts'

/** The actions of the labels. A press on another label saves the open one first, so the next one waits for the server. */
export function useLabels({ draft }: ShelvesView, model: ShelvesViewModel): LabelActions {
  const [next, setNext] = useState<(() => void) | null>(null)
  const isSaving = draft?.isSaving === true
  const { run } = useLatest({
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
  return useMemo(
    () => ({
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
      move: (shelfId, index) => {
        playSound('label')
        model.moveShelf(shelfId, index)
      },
    }),
    [model, run],
  )
}
