import type { ReaderCardView, ReaderCardViewModel } from 'art-library-client'
import { useEffect, useRef } from 'react'
import { useLatest } from '../useLatest.ts'

interface Session {
  card: ReaderCardView
  cardModel: ReaderCardViewModel
  /** The reason why the library didn't load, or `null`. */
  failure: string | null
  announce: (text: string) => void
  onSignedIn: () => void
}

/** Says what happens to the session, and asks for it again after the server didn't answer. */
export function useSession({ card, cardModel, failure, announce, onSignedIn }: Session) {
  const { phase, isExpired } = card
  const latest = useLatest({ announce, onSignedIn })
  const before = useRef(phase)
  const name = card.account?.displayName
  useEffect(() => {
    const last = before.current
    before.current = phase
    if (phase === 'SIGNED_IN' && last !== phase && last !== 'UNKNOWN') {
      latest.announce(`Welcome, ${name ?? ''}. The library opens.`)
      latest.onSignedIn()
    }
    if (phase === 'SIGNED_OUT') latest.announce(isExpired ? 'Your card has run out. Hand it in again at the front desk.' : 'You are at the front desk. Fill in your reader’s card.')
    if (phase === 'FIRST_RUN') latest.announce('This library is new. Fill in the first reader’s card.')
    // A new name isn't a new session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isExpired, latest])

  // The cord of the lamp loads the library again. When it answers, the server knows the session too.
  const hadFailure = useRef(false)
  useEffect(() => {
    if (hadFailure.current && failure === null && phase === 'UNKNOWN') cardModel.checkSession()
    hadFailure.current = failure !== null
  }, [failure, phase, cardModel])
}
