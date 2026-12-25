import type { BookcaseView, CrateView } from 'art-library-client'
import { useState } from 'react'

/**
 * The shelves and the crate have their own view models, and one of them can know a new library a moment before the other one. The room waits for both.
 * Otherwise a book on its way into the crate would be in both of them, or in none, for one frame.
 */
export function useSameLibrary(room: string, view: BookcaseView, crateView: CrateView): { view: BookcaseView; crateView: CrateView } {
  const [shown, setShown] = useState({ room, view, crateView })
  // Another room has other libraries.
  if (shown.room === room && (view.libraryNumber !== crateView.libraryNumber || (shown.view === view && shown.crateView === crateView))) return shown
  const next = { room, view, crateView }
  setShown(next)
  return next
}
