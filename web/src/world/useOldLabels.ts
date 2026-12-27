import type { createOldShelvesViewModel } from 'art-library-client'
import { useState } from 'react'
import { useView } from '../useViewModel.ts'
import type { OldLabelsControls } from './objects/RoomObject.ts'
import type { ShelfWords } from './objects/shelfWords.ts'

/** The ring with the labels of the removed shelves on the wall, also while the reader is near it. */
export function useOldLabels(model: ReturnType<typeof createOldShelvesViewModel>, words: ShelfWords, announce: (text: string) => void, onHome: (item: string) => void) {
  const view = useView(model)
  const [isOpen, setIsOpen] = useState(false)
  const [isThere, setIsThere] = useState(false)
  const hangUp = (id: string, index: number | null) => {
    const name = view.things.find((thing) => thing.id === id)?.name ?? ''
    model.bringBack(id, index ?? undefined)
    announce(words.isBack(name))
    // The label of the shelf gets the focus, and it brings its board into the view.
    onHome(`label ${id}`)
  }
  const close = () => {
    if (!isOpen) return
    setIsOpen(false)
    model.fasten()
    onHome('old-labels')
  }
  return {
    view, model, isOpen, close, hangUp,
    /** The ring is in front of the reader, or on its way there or back. */
    isInFront: isThere,
    open: () => {
      setIsOpen(true)
      setIsThere(true)
    },
    onGone: () => {
      setIsThere(false)
    },
  } satisfies OldLabelsControls & Record<string, unknown>
}
