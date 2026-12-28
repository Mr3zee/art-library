import type { ReaderCardView, ReaderCardViewModel } from 'art-library-client'
import { useEffect, useRef } from 'react'
import { t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'

interface Session {
  card: ReaderCardView
  cardModel: ReaderCardViewModel
  /** The reason why the library didn't load, or `null`. */
  failure: string | null
  announce: (text: string) => void
  onSignedIn: () => void
  /** The reader signed in, and the app doesn't know the rooms yet. */
  isArriving: boolean
  /** The question about the first room comes, so the library doesn't open. */
  isFirst: boolean
}

/** Says what happens to the session, and asks for it again after the server didn't answer. */
export function useSession({ card, cardModel, failure, announce, onSignedIn, isArriving, isFirst }: Session) {
  const { phase, isExpired } = card
  const latest = useLatest({ announce, onSignedIn })
  const before = useRef(phase)
  const name = card.account?.displayName
  const owesWelcome = useRef(false)
  useEffect(() => {
    const last = before.current
    before.current = phase
    if (phase === 'SIGNED_IN' && last !== phase && last !== 'UNKNOWN') {
      owesWelcome.current = true
      latest.onSignedIn()
    }
    if (phase !== 'SIGNED_IN') owesWelcome.current = false
    if (phase === 'SIGNED_OUT') latest.announce(t(isExpired ? 'desk.arrive.expired.spoken' : 'desk.arrive.spoken'))
    if (phase === 'FIRST_RUN') latest.announce(t('desk.arrive.first-run.spoken'))
  }, [phase, isExpired, latest])

  // The welcome says that the library opens, so it waits until the app knows whether a question comes first.
  useEffect(() => {
    if (!owesWelcome.current || isArriving) return
    owesWelcome.current = false
    if (!isFirst) latest.announce(t('desk.welcome.spoken', { name: name ?? '' }))
  }, [phase, isArriving, isFirst, name, latest])

  // The cord of the lamp loads the library again. When it answers, the server knows the session too.
  const hadFailure = useRef(false)
  useEffect(() => {
    if (hadFailure.current && failure === null && phase === 'UNKNOWN') cardModel.checkSession()
    hadFailure.current = failure !== null
  }, [failure, phase, cardModel])
}
