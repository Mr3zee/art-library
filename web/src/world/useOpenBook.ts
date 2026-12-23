import { createOpenBookViewModel, type BookView } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway } from '../gateway.ts'
import { useViewModel } from '../useViewModel.ts'
import type { Engine } from './Engine.ts'

const create = () => createOpenBookViewModel(gateway)

/** The book in front of the reader. It stays on the screen until it is back on its board. */
export function useOpenBook(engine: Engine | null) {
  const [view, model] = useViewModel(create)
  const { book } = view
  const [pulled, setPulled] = useState<BookView | null>(null)
  const [isReading, setIsReading] = useState(false)
  if (book && book !== pulled) setPulled(book)
  useEffect(() => {
    if (!engine) return
    if (book) engine.open(book)
    else engine.pulled.close()
  }, [engine, book])
  return {
    view,
    model,
    // Without the 3D scene, a book has no way to go back.
    shown: book ?? (engine ? pulled : null),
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
