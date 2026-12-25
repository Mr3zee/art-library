import { createOldShelvesViewModel } from 'art-library-client'
import { useState } from 'react'
import { shelfGateway } from '../gateway.ts'
import { t } from '../texts/texts.ts'
import { useViewModel } from '../useViewModel.ts'
import type { OldLabelsControls } from './objects/RoomObject.ts'

const createOldShelves = () => createOldShelvesViewModel(shelfGateway)

/** The ring with the labels of the removed shelves, on the wall or in front of the reader. */
export function useOldLabels(announce: (text: string) => void, onHome: (item: string) => void) {
  const [view, model] = useViewModel(createOldShelves)
  const [isOpen, setIsOpen] = useState(false)
  const [isThere, setIsThere] = useState(false)
  const hangUp = (id: string, index: number | null) => {
    const name = view.things.find((thing) => thing.id === id)?.name ?? ''
    model.bringBack(id, index ?? undefined)
    announce(t('ring.hang-up.done', { name }))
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
