import { useEffect, useState } from 'react'
import { useLatest } from '../useLatest.ts'

/** The user can take a move of a shelf or new books back in this time, as long as a removal, see `UndoStore`. */
export const UNDO_MS = 8000
/** A slip that never comes to rest, for example under the note about a problem, has this time for its way. */
const REST_LIMIT_MS = 20_000

/**
 * The time of a slip that has no view model. It starts when the slip lies still and the user can press it: on a slow
 * computer, its way takes some seconds.
 *
 * @param item what the slip is about. Another object is another slip.
 */
export function useSlipTime(item: object | null, onEnd: () => void) {
  const [rest, setRest] = useState<{ item: object; at: number } | null>(null)
  const restedAtMillis = item && rest?.item === item ? rest.at : null
  const latest = useLatest({
    end: onEnd,
    slipRested: () => {
      if (item && restedAtMillis === null) setRest({ item, at: Date.now() })
    },
  })
  const { end } = latest
  useEffect(() => {
    if (!item) return
    const timer = setTimeout(end, restedAtMillis === null ? REST_LIMIT_MS + UNDO_MS : UNDO_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [item, restedAtMillis, end])
  return { restedAtMillis, slipRested: latest.slipRested }
}
