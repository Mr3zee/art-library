import { createOpenBookViewModel, type OpenBookView } from 'art-library-client'
import { useEffect, useState } from 'react'
import { shelfGatewayOf } from '../gateway.ts'
import { formats, writeDate } from '../texts/texts.ts'
import { useViewModel } from '../useViewModel.ts'
import type { Engine } from './Engine.ts'

const create = (wing: string) => createOpenBookViewModel(shelfGatewayOf(wing), formats().dateOrder, writeDate)

/** The book in front of the reader. It stays on the screen until it is back on its board. */
export function useOpenBook(engine: Engine | null, wing: string) {
  const [view, model] = useViewModel(create, wing)
  const { book } = view
  /** The last state of the open book, with its unfinished line. */
  const [pulled, setPulled] = useState<OpenBookView | null>(null)
  const [isReading, setIsReading] = useState(false)
  if (book && view !== pulled) setPulled(view)
  useEffect(() => {
    if (!engine) return
    if (book) engine.open(book)
    else {
      engine.close()
      engine.stamp.withdraw()
    }
  }, [engine, book])
  return {
    view,
    model,
    // Without the 3D scene, a book has no way to go back.
    shown: book ? view : engine ? pulled : null,
    /** The book goes back to its board. */
    isClosing: !book,
    isReading,
    setIsReading,
    open: (itemId: string) => {
      model.pullOut(itemId)
    },
    close: () => {
      model.putBack()
    },
    forget: () => {
      setPulled(null)
    },
  }
}
