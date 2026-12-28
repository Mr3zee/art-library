import { useRef, useState } from 'react'

export interface LibraryCardState {
  /** The card is in the hand, or on its way there. */
  isOpen: boolean
  /** The card isn't in its block. */
  isThere: boolean
  open: () => void
  /** @returns `false` when the card is in its block already */
  close: () => boolean
  onGone: () => void
  /** Does something when the card is back in its block. Two things in motion at the keeper's side could touch each other. */
  whenHome: (act: () => void) => void
}

/** Where the card of the library is. @param isAtKeeper without it, the card goes back to its block */
export function useLibraryCard({ isAtKeeper, giveBack }: { isAtKeeper: boolean; giveBack: (item: string) => void }): LibraryCardState {
  const [phase, setPhase] = useState<'none' | 'open' | 'leaving'>('none')
  const next = useRef<(() => void) | null>(null)
  if (!isAtKeeper && phase === 'open') setPhase('leaving')
  return {
    isOpen: phase === 'open',
    isThere: phase !== 'none',
    open: () => {
      next.current = null
      setPhase('open')
    },
    close: () => {
      if (phase !== 'open') return false
      setPhase('leaving')
      giveBack('keeper-library-card')
      return true
    },
    onGone: () => {
      setPhase('none')
      const act = next.current
      next.current = null
      act?.()
    },
    whenHome: (act) => {
      if (phase === 'none') {
        act()
        return
      }
      next.current = act
      setPhase('leaving')
    },
  }
}
