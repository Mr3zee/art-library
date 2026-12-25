import { createCratedBookViewModel, type BookView } from 'art-library-client'
import { useEffect, useState } from 'react'
import { shelfGateway } from '../gateway.ts'
import { useViewModel } from '../useViewModel.ts'
import type { Engine } from './Engine.ts'

const create = () => createCratedBookViewModel(shelfGateway)

/** The open book from the crate. The reader can't change it (P-124). It stays on the screen until it is back in the crate. */
export function useCratedBook(engine: Engine | null) {
  const [{ book }, model] = useViewModel(create)
  const [pulled, setPulled] = useState<BookView | null>(null)
  if (book && book !== pulled) setPulled(book)
  useEffect(() => {
    if (!engine) return
    if (book) engine.open(book)
    else engine.close()
  }, [engine, book])
  return {
    // Without the 3D scene, a book has no way to go back.
    shown: book ?? (engine ? pulled : null),
    isClosing: !book,
    open: (itemId: string) => { model.pullOut(itemId) },
    close: () => { model.putBack() },
    forget: () => { setPulled(null) },
  }
}
