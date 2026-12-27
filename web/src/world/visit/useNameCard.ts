import { useLayoutEffect, useMemo, useState } from 'react'
import type { Engine } from '../Engine.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'
import { loadedText, nameOf } from './friendRoom.ts'
import { NameCard } from './NameCard.ts'
import type { Visit } from './useVisit.ts'

/** The card with the name of the friend stands on the bookcase as long as the friend's books are in the room. */
export function useNameCard(engine: Engine | null, { visit, isFriendRoom }: Visit) {
  const [host, setHost] = useState<{ name: string; address: string; isLoading: boolean } | null>(null)
  const { address } = visit
  if (isFriendRoom && address && (host?.address !== address || host.name !== nameOf(visit))) setHost({ name: nameOf(visit), address, isLoading: visit.phase === 'LOADING' })
  if (!isFriendRoom && host) setHost(null)
  const { name, address: shown, isLoading = false } = host ?? {}
  // The size of the card is the one of its letters, so other letters need another card.
  const arrivedFonts = useArrivedFonts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const card = useMemo(() => (engine && name !== undefined && shown !== undefined ? new NameCard(engine, name, shown, isLoading) : null), [engine, name, shown, isLoading, arrivedFonts])
  useLayoutEffect(() => {
    if (!engine || !card) return
    const remove = engine.addExtra('name card', card)
    engine.changeShadows()
    return remove
  }, [engine, card])
  const status = loadedText(visit)
  useLayoutEffect(() => {
    card?.setStatus(status)
  }, [card, status])
}
