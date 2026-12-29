import type { DeliveryCardView, DeliveryView, DeliveryViewModel, PackingSlipView } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import { cardOf, isListEmpty, isUnpacked, orderOf, waitingBooks } from './deliveryOrder.ts'
import type { Engine } from './Engine.ts'
import { useLateScript } from './lateScript.ts'
import type { RoomItem, RoomState } from './objects/RoomObject.ts'
import { trolleyScript } from './objects/trolleyScript.ts'

/** What the packing slip shows: the list, the shelves for all books, the places for one book, or a line without a book. */
export type SlipPage = { kind: 'list' } | { kind: 'shelves' } | { kind: 'book'; lineId: string } | { kind: 'line'; lineId: string }

const LIST: SlipPage = { kind: 'list' }

export interface DeliveryControls {
  /** `null` when nothing waits. */
  card: DeliveryCardView | null
  /** The drawer that the card comes out of, or `null`. */
  cardDrawer: number | null
  /** The reader called the trolley. */
  isUnpacking: boolean
  /** The first list that waits, or `null`. */
  slip: PackingSlipView | null
  /** `null` while the slip stands in its slot. */
  page: SlipPage | null
  openSlip: () => void
  /** Asks for the place of one book. */
  askFor: (lineId: string) => void
  turnTo: (page: SlipPage) => void
  closeSlip: () => void
  /** The trolley comes with the first load. */
  open: () => void
  /** The trolley rolls out, and the list goes behind the others. */
  later: () => void
  /** The room needs the place of the trolley. The list stays the first one, and its card waits for the next press. */
  stepAside: () => void
}

interface DeliveryOptions {
  engine: Engine | null
  hasScene: boolean
  /** The room gets the delivery card and the trolley. */
  isForBooks: boolean
  /** The shutter still hides the room. */
  isCovered: boolean
  view: DeliveryView
  model: DeliveryViewModel
  /** The reader is at the desk, with a friend, or on the way to another room. */
  isElsewhere: boolean
  /** The things in front of the reader go back before the trolley comes. */
  clearRoom: () => void
  /** The object gets the focus of the keyboard. See `useFocus`. */
  giveBack: (name: string) => void
  /** The drawer with the card of the list. */
  listDrawer: number
  /** The search of the lists ended, so their card goes into its drawer. */
  onSearched: () => void
  announce: (text: string) => void
}

/** Another device gave the book its place, or the line has a book now. */
function isGone(page: SlipPage, slip: PackingSlipView | null | undefined): boolean {
  if (page.kind === 'book') return !slip?.trips.some(({ bundles }) => bundles.flat().some(({ itemId }) => itemId === page.lineId))
  return page.kind === 'line' && !slip?.linesWithoutBook.some(({ lineId }) => lineId === page.lineId)
}

/** The trolley and the packing slip of the reader. What rolls when is the work of `Porter`. */
export function useDelivery({ engine, hasScene, isForBooks, isCovered, view, model, isElsewhere, clearRoom, giveBack, announce, listDrawer, onSearched }: DeliveryOptions) {
  const { slip, isUnpacking } = view
  const [lastCard, setLastCard] = useState(view.card ?? null)
  const card = cardOf(view, lastCard)
  if (card !== lastCard) setLastCard(card)
  const [chosenPage, setPage] = useState<SlipPage | null>(null)
  // Without the 3D scene, no trolley comes. The slip is a page with all waiting books.
  const page = hasScene || !isUnpacking ? chosenPage : (chosenPage ?? LIST)
  const [, refresh] = useReducer((count: number) => count + 1, 0)
  const script = useLateScript(trolleyScript)
  const module = script.phase === 'ready' ? script.module : null
  // The script loads when the room rests. A delivery that waits already needs it at once, and also after a failure.
  const count = view.card?.books
  useEffect(() => {
    if (isForBooks && count !== undefined) trolleyScript.load()
  }, [isForBooks, count])
  // Nothing of a delivery is in a room without one. The trolley leaves later than its card, so it stays from then on.
  const [isInRoom, setIsInRoom] = useState(false)
  if ((card || isUnpacking) && !isInRoom) setIsInRoom(true)
  const porter = useMemo(() => (engine && module && isInRoom ? engine.addTrolley(module, isCovered) : null), [engine, module, isInRoom, isCovered])
  /** The slip goes back into its slot, and its book or the label of the trolley gets the focus. */
  const { closeSlip, say, searched } = useLatest({
    closeSlip: () => {
      if (!page) return
      setPage(null)
      giveBack(page.kind === 'book' ? `trolley-book ${page.lineId}` : 'trolley-label')
    },
    say: announce,
    searched: onSearched,
  })
  useEffect(() => {
    // The porter comes later than the engine, and it needs the listeners too.
    if (engine) engine.listenToTrolley(refresh, closeSlip)
  }, [engine, porter, closeSlip])

  /** The number of books when the trolley came. */
  const total = useRef(0)
  // The same change must reach the porter before the library does, so it knows which books of the library it brings.
  useLayoutEffect(() => {
    total.current = isUnpacking ? Math.max(total.current, waitingBooks(view)) : 0
    porter?.update(orderOf(view, total.current))
  }, [porter, isUnpacking, view])

  // The list of this reader comes out of its drawer again as the delivery card. A card that is there already gets only another number.
  const [cardDrawer, setCardDrawer] = useState<number | null>(null)
  const isSearching = view.searches.length > 0
  const hadCard = card !== null
  const [before, setBefore] = useState({ isSearching, hadCard })
  if (before.isSearching !== isSearching || before.hadCard !== hadCard) {
    setBefore({ isSearching, hadCard })
    if (before.isSearching && !isSearching && hadCard && !before.hadCard && hasScene) setCardDrawer(listDrawer)
    else if (!hadCard) setCardDrawer(null)
  }
  const wasSearching = useRef(false)
  useEffect(() => {
    if (wasSearching.current && !isSearching) {
      searched()
      if (view.card) say(t('delivery.ready.spoken'))
    }
    wasSearching.current = isSearching
  }, [isSearching, view.card, say, searched])
  useEffect(() => {
    engine?.listenToCard(() => { setCardDrawer(null) })
  }, [engine])

  const mustLeave = isUnpacking && (isElsewhere || (page === null && isUnpacked(view, porter)) || (!hasScene && isListEmpty(view)))
  useEffect(() => {
    if (mustLeave) model.stepAside()
  }, [mustLeave, model])
  if (!isUnpacking && chosenPage !== null) setPage(null)
  else if (chosenPage && isGone(chosenPage, slip)) setPage(null)

  const controls: DeliveryControls = {
    card,
    cardDrawer,
    isUnpacking,
    slip: slip ?? null,
    page,
    openSlip: () => { setPage(LIST) },
    askFor: (lineId) => { setPage({ kind: 'book', lineId }) },
    turnTo: setPage,
    closeSlip,
    open: () => {
      clearRoom()
      trolleyScript.load()
      model.open()
    },
    later: () => {
      setPage(null)
      giveBack('delivery-card')
      model.later()
    },
    stepAside: () => {
      setPage(null)
      model.stepAside()
    },
  }
  return {
    ...controls,
    Slip: module?.PackingSlip ?? null,
    /** Without the 3D scene, the page describes the card too. */
    describe: (state: RoomState): RoomItem[] => (module && isForBooks ? [...(module.deliveryCard.describe?.(engine?.objects.delivery ?? null, state) ?? []), ...(module.trolley.describe?.(engine?.objects.trolley ?? null, state) ?? [])] : []),
    /** The two come later than the other objects of the room, so the room doesn't update them itself. */
    update: (state: RoomState) => {
      if (engine?.objects.delivery) module?.deliveryCard.update?.(engine.objects.delivery, state)
    },
  }
}
