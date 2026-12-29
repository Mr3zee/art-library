import { useState } from 'react'
import type { Engine } from './Engine.ts'

/**
 * The engine for the things that go from room to room, as the desk does.
 *
 * @param engineNow it is `null` for a moment while another room comes, so the things of a room connect again. A thing of the desk stays then: a new
 * one would cost time in the change, and nobody would see a difference.
 */
export function useLastingEngine(engineNow: Engine | null, hasScene: boolean): Engine | null {
  const [kept, setKept] = useState(engineNow)
  if (engineNow !== null && engineNow !== kept) setKept(engineNow)
  return hasScene ? (engineNow ?? kept) : null
}
