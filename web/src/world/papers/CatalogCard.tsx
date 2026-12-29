import type { CardCatalogView, CardCatalogViewModel, DeliveryView, DeliveryViewModel, ShelvesView } from 'art-library-client'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { lettersOf } from '../objects/drawerLetters.ts'
import type { CardKind, Catalog } from '../useCatalog.ts'
import { CardPile, placePile } from './CardPile.ts'
import type { CatalogState } from './catalogKind.ts'
import { DEPTH, type CardPlace } from './catalogRect.ts'
import { FindSide, FoundSide, ShelfSide } from './FindSide.tsx'
import { GuideCards } from './GuideCards.tsx'
import { HandSide } from './HandSide.tsx'
import { IndexCard } from './IndexCard.tsx'
import { ListProblem, NewList, RunningList } from './ListSide.tsx'
import { hasListWork, sumOf } from './listWork.ts'
import { PaperLayer } from './PaperLayer.tsx'
import { ResultCards } from './ResultCards.tsx'
import { stripsOf, useResultPage } from './resultPages.ts'
import { UNIT } from './standIn.ts'

const KINDS: readonly CardKind[] = ['find', 'hand', 'list']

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

/** The lists of new books that wait for a place, with their search. */
export interface ListDelivery {
  view: DeliveryView
  model: DeliveryViewModel
}

/** The index cards of an open drawer. The user finds a book on the first one, writes one by hand, or adds a list. */
export function CatalogCard({ engine, catalog, state, view, model, shelves, place, count, delivery, onShow }: CatalogCardsProps<CardCatalogView, CardCatalogViewModel> & { delivery: ListDelivery }) {
  const { isCardOut, kind, isTurned, drawer } = catalog
  const shelfNames = shelves.labels.map(({ shelfId, name }) => ({ id: shelfId, name }))
  const letters = engine ? lettersOf(drawer, count) : lettersOf(0, 1)
  const common = { catalog, model, names: shelfNames, letters }
  const isOut = (each: CardKind) => isCardOut && kind === each
  const card = { engine, drawer, place, onEscape: () => { catalog.back(true) }, onGone: catalog.onCardGone }
  const { searches } = delivery.view
  const isSearching = searches.length > 0
  const { hand } = state
  const both = useMemo(() => ({ view, state }), [view, state])
  const list = useMemo(() => ({ text: view.listText, delivery: delivery.view }), [view.listText, delivery.view])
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
      <IndexCard {...card} view={list} isOut={isOut('list')} face={isSearching ? 'running' : hasListWork(delivery.view) ? 'problem' : 'new'} z={DEPTH.list}>
        {(shown, face) =>
          face === 'running' ? (
            <RunningList letters={letters} searches={shown.delivery.searches} onStop={() => { for (const { deliveryId } of searches) delivery.model.stop(deliveryId) }} />
          ) : face === 'problem' ? (
            <ListProblem letters={letters} view={shown.delivery} model={delivery.model} />
          ) : (
            <NewList
              letters={letters}
              text={shown.text}
              onType={(text) => { model.typeList(text) }}
              onOrder={() => {
                delivery.model.order(view.listText)
                model.typeList('')
                catalog.close(true)
              }}
            />
          )
        }
      </IndexCard>
      {engine && <Pile engine={engine} isOpen={isOut('list') && isSearching} searches={searches} place={place} drawer={drawer} />}
    </>
  )
}

interface PileProps {
  engine: Engine
  isOpen: boolean
  searches: DeliveryView['searches']
  place: CardPlace
  drawer: number
}

/** The pile of cards on the list: it grows with each line that has a result. */
function Pile({ engine, isOpen, searches, place, drawer }: PileProps) {
  const { tilt } = place
  const { rect, z, home, drift } = placePile(engine, drawer, place)
  const { width, height } = rect
  const pile = useRef<CardPile | null>(null)
  const build = useCallback(
    (materials: Materials) => {
      const made = new CardPile(materials, engine.motor, width / UNIT, height / UNIT, engine.changeShadows)
      pile.current = made
      return { ...made.parts, tilt }
    },
    [engine, tilt, width, height],
  )
  const { done: count, total } = sumOf(searches)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (isOpen) pile.current?.fill(count, total, !wasOpen.current)
    wasOpen.current = isOpen
  }, [engine, isOpen, count, total])
  return (
    <PaperLayer engine={engine} className="catalog-pile" isOpen={isOpen} rect={rect} unit={UNIT} z={z} home={home} drift={drift} build={build}>
      {null}
    </PaperLayer>
  )
}
