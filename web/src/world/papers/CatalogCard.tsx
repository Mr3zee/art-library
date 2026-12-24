import type { CardCatalogView, CardCatalogViewModel, ShelvesView } from 'art-library-client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { lettersOf } from '../objects/drawerLetters.ts'
import type { CardKind, Catalog } from '../useCatalog.ts'
import { CardPile } from './CardPile.ts'
import { CARD_Z, type CardPlace } from './catalogRect.ts'
import { FindSide, FoundSide, ShelfSide } from './FindSide.tsx'
import { GuideCards } from './GuideCards.tsx'
import { HandSide } from './HandSide.tsx'
import { IndexCard } from './IndexCard.tsx'
import { ListWork, NewList } from './ListSide.tsx'
import { PaperLayer } from './PaperLayer.tsx'
import { ResultCards } from './ResultCards.tsx'
import { isSameSearch, stripsOf } from './resultPages.ts'
import { standIn, UNIT } from './standIn.ts'

/** The pile of cards on the list, in CSS pixels from the upper right corner of the card. */
const PILE = { right: 22, top: 46, width: 104, height: 84 }
/** The cards change their places in the drawer without touching each other. */
const DEPTH: Record<CardKind, number> = { find: CARD_Z, hand: CARD_Z + 1.4, list: CARD_Z + 2.8 }

export interface CatalogCardProps {
  engine: Engine | null
  catalog: Catalog
  view: CardCatalogView
  model: CardCatalogViewModel
  shelves: ShelvesView
  place: CardPlace
  onShowBook: (itemId: string) => void
}

/** The index cards of an open drawer. The user finds a book on the first one, writes one by hand, or adds a list. */
export function CatalogCard({ engine, catalog, view, model, shelves, place, onShowBook }: CatalogCardProps) {
  const { isCardOut, kind, isTurned, drawer } = catalog
  const names = shelves.labels.map(({ shelfId, name }) => ({ id: shelfId, name }))
  const letters = lettersOf(drawer, engine?.objects.drawers.count ?? 1)
  const common = { catalog, model, names, letters }
  const isOut = (each: CardKind) => isCardOut && kind === each
  const card = { engine, drawer, place, onEscape: () => { catalog.back(true) }, onGone: catalog.onCardGone }
  const { inHand, list } = view
  const hasResults = isOut('find') && !inHand && view.cards.length > 0
  const [page, setPage] = useState({ cards: view.cards, first: 0 })
  // A new search starts with its first card. The place of an owned book can change without a search.
  if (page.cards !== view.cards) setPage({ cards: view.cards, first: isSameSearch(page.cards, view.cards) ? page.first : 0 })
  return (
    <>
      <GuideCards {...common} engine={engine} isOpen={isCardOut} place={place} hasBook={!!inHand} rise={hasResults ? stripsOf(view.cards) : 0} />
      <ResultCards engine={engine} isOpen={hasResults} view={view} model={model} place={place} drawer={drawer} page={page} />
      <IndexCard {...card} view={view} isOut={isOut('find')} face={!inHand ? 'new' : isTurned ? 'shelves' : `found ${inHand.book.itemId}`} z={DEPTH.find}>
        {(shown, face) =>
          !shown.inHand || face === 'new' ? (
            <FindSide {...common} view={shown} page={page} onPage={setPage} />
          ) : face === 'shelves' ? (
            <ShelfSide {...common} title="On which shelf?" label="Shelves for the book" leaveText="Back to the book" onChoose={(id) => { catalog.place(id) }} />
          ) : (
            <FoundSide {...common} hand={shown.inHand} onShowBook={onShowBook} />
          )
        }
      </IndexCard>
      <IndexCard {...card} view={view} isOut={isOut('hand')} face={isTurned ? 'back' : 'front'} z={DEPTH.hand}>
        {(shown, face) => shown.manual && <HandSide {...common} card={shown.manual} isBack={face === 'back'} />}
      </IndexCard>
      <IndexCard {...card} view={view} isOut={isOut('list')} face={list ? 'work' : isTurned ? 'shelves' : 'new'} z={DEPTH.list}>
        {(shown, face) =>
          face === 'work' && shown.list ? (
            <ListWork key={shown.list.isRunning ? 'running' : 'ended'} {...common} list={shown.list} />
          ) : face === 'shelves' ? (
            <ShelfSide {...common} title="On which shelf?" label="Shelves for the books" leaveText="Back to the list" onChoose={(id) => { catalog.startList(id) }} />
          ) : (
            <NewList {...common} text={shown.listText} />
          )
        }
      </IndexCard>
      {engine && <Pile engine={engine} isOpen={isOut('list') && !!list?.isRunning} view={view} place={place} drawer={drawer} />}
    </>
  )
}

interface PileProps {
  engine: Engine
  isOpen: boolean
  view: CardCatalogView
  place: CardPlace
  drawer: number
}

/** The pile of cards on the list: it grows with each book that is in the library. */
function Pile({ engine, isOpen, view, place, drawer }: PileProps) {
  const { rect: card, tilt } = place
  const pile = useRef<CardPile | null>(null)
  const build = useCallback(
    (materials: Materials) => {
      const made = new CardPile(materials, engine.motor, PILE.width / UNIT, PILE.height / UNIT, engine.changeShadows)
      pile.current = made
      return { ...made.parts, tilt }
    },
    [engine, tilt],
  )
  const lines = view.list?.lines ?? []
  const count = lines.filter(({ state }) => state === 'ADDED').length
  const total = lines.length
  const wasOpen = useRef(false)
  useEffect(() => {
    if (isOpen) pile.current?.fill(count, total, !wasOpen.current)
    wasOpen.current = isOpen
  }, [engine, isOpen, count, total])
  const rect = { left: card.left + card.width - PILE.width - PILE.right, top: card.top + PILE.top, width: PILE.width, height: PILE.height }
  // The pile goes with its card, so it stands on the same drawer.
  const { home, stands } = standIn(engine, drawer, place)
  return (
    <PaperLayer engine={engine} className="catalog-pile" isOpen={isOpen} rect={rect} unit={UNIT} z={DEPTH.list + 0.6} home={home} drift={stands.drift} build={build}>
      {null}
    </PaperLayer>
  )
}
