import type { ShelfLabelView, ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect, useMemo, useState } from 'react'
import { playSound } from '../sound/player.ts'
import { t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import type { LabelActions } from './objects/RoomObject.ts'

/** The actions of the labels. A press on another label saves the open one first, so the next one waits for the server. */
export function useLabels({ draft, labels }: ShelvesView, model: ShelvesViewModel, announce: (text: string) => void, engine: Engine | null): LabelActions {
  const [next, setNext] = useState<(() => void) | null>(null)
  const isSaving = draft?.isSaving === true
  const { run, move } = useLatest({
    move: (shelfId: string, index: number) => {
      const text = describeMove(labels, shelfId, index)
      if (text === null) return
      playSound('label')
      model.moveShelf(shelfId, index)
      announce(text)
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
  return useMemo(
    () => ({
      edit: (shelfId) => {
        run(() => {
          const edit = () => {
            playSound('label')
            model.editLabel(shelfId)
          }
          if (engine) engine.bringLabelNear(shelfId, edit)
          else edit()
        })
      },
      add: () => {
        run(() => {
          model.addShelf()
        })
      },
      move,
    }),
    [engine, model, run, move],
  )
}

/**
 * Where a shelf goes and where it was, for a screen reader. The way back is the opposite move, so the old place is necessary.
 *
 * @param index the position without the moved shelf
 * @returns `null` when the shelf stays at its place
 */
export function describeMove(labels: readonly Pick<ShelfLabelView, 'shelfId' | 'name'>[], shelfId: string, index: number): string | null {
  const from = labels.findIndex((label) => label.shelfId === shelfId)
  const name = labels[from]?.name
  if (name === undefined || from === index) return null
  const before = labels[from - 1]?.name
  const after = labels.filter((label) => label.shelfId !== shelfId)[index - 1]?.name
  if (after === undefined) return t('shelf.moved.to-start.spoken', { name, before: before ?? '' })
  return before === undefined ? t('shelf.moved.from-start.spoken', { name, after }) : t('shelf.moved.spoken', { name, after, before })
}
