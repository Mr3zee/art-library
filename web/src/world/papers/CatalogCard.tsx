import type { CardCatalogView, CardCatalogViewModel, ShelvesView } from 'art-library-client'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { lettersOf } from '../objects/drawerLetters.ts'
import type { CardKind, Catalog } from '../useCatalog.ts'
import { CardPile } from './CardPile.ts'
import type { CatalogState } from './catalogKind.ts'
import { DEPTH, type CardPlace } from './catalogRect.ts'
import { FindSide, FoundSide, ShelfSide } from './FindSide.tsx'
import { GuideCards } from './GuideCards.tsx'
import { HandSide } from './HandSide.tsx'
import { IndexCard } from './IndexCard.tsx'
import { ListWork, NewList } from './ListSide.tsx'
import { PaperLayer } from './PaperLayer.tsx'
import { ResultCards } from './ResultCards.tsx'
import { stripsOf, useResultPage } from './resultPages.ts'
import { standIn, UNIT } from './standIn.ts'

const KINDS: readonly CardKind[] = ['find', 'hand', 'list']
/** The pile of cards on the list, in CSS pixels from the upper right corner of the card. */
const PILE = { right: 22, top: 46, width: 104, height: 84 }

/** What the cards of each room get. */
export interface CatalogCardsProps<View, Model> {
  engine: Engine | null
  catalog: Catalog
  /** The same state in the form of all rooms. */
  state: CatalogState
  view: View
  model: Model
  shelves: ShelvesView
  place: CardPlace
  /** The number of the drawers. */
  count: number
  onShow: (itemId: string) => void
}

/** The index cards of an open drawer. The user finds a book on the first one, writes one by hand, or adds a list. */
export function CatalogCard({ engine, catalog, state, view, model, shelves, place, count, onShow }: CatalogCardsProps<CardCatalogView, CardCatalogViewModel>) {
  const { isCardOut, kind, isTurned, drawer } = catalog
  const shelfNames = shelves.labels.map(({ shelfId, name }) => ({ id: shelfId, name }))
  const letters = engine ? lettersOf(drawer, count) : lettersOf(0, 1)
  const common = { catalog, model, names: shelfNames, letters }
  const isOut = (each: CardKind) => isCardOut && kind === each
  const card = { engine, drawer, place, onEscape: () => { catalog.back(true) }, onGone: catalog.onCardGone }
  const { list } = view
  const { hand } = state
  const both = useMemo(() => ({ view, state }), [view, state])
  const hasResults = isOut('find') && !hand && state.cards.length > 0
  const [page, setPage] = useResultPage(state.cards)
  const names: Record<CardKind, string> = { find: t(hand ? 'catalog.tab.other' : 'catalog.tab.one'), hand: t('catalog.tab.hand'), list: t('catalog.tab.list') }
  const tabs = KINDS.map((each) => ({
    name: names[each],
    // The first card has a book on it, so its tab brings an empty one.
    isHere: kind === each && !(each === 'find' && hand),
    onTurn: () => {
      if (each === 'find' && hand) {
        model.putAway()
        model.type('')
      }
      catalog.turnTo(each)
    },
  }))
  return (
    <>
      <GuideCards engine={engine} drawer={drawer} isOpen={isCardOut} place={place} tabs={tabs} rise={hasResults ? stripsOf(state.cards) : 0} />
      <ResultCards engine={engine} isOpen={hasResults} label={t('catalog.found.spoken')} catalog={state} model={model} place={place} drawer={drawer} page={page} />
      <IndexCard {...card} view={both} isOut={isOut('find')} face={!hand ? 'new' : isTurned ? 'shelves' : `found ${hand.book.itemId}`} z={DEPTH.find}>
        {(shown, face) =>
          !shown.state.hand || face === 'new' ? (
            <FindSide {...common} view={shown.view} page={page} onPage={setPage} />
          ) : face === 'shelves' ? (
            <ShelfSide {...common} title={t('catalog.which-shelf')} label="Shelves for the book" leaveText="Back to the book" onChoose={(id) => { catalog.place(id) }} />
          ) : (
            <FoundSide {...common} hand={shown.state.hand} title={shown.state.hand.owned ? 'Your book' : 'New book'} onShow={onShow} />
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
            <ShelfSide {...common} title={t('catalog.which-shelf')} label="Shelves for the books" leaveText="Back to the list" onChoose={(id) => { catalog.startList(id) }} />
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
