import { useSyncExternalStore } from 'react'
import { lettersSoFar, onLetters } from '../design/design.ts'

/** Another number after font files came. A paper that measures or draws its text itself does it again then. */
export const useArrivedFonts = () => useSyncExternalStore(onLetters, lettersSoFar)
