import type { CardCatalogView, CardCatalogViewModel, ShelvesView } from 'art-library-client'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import type { Catalog } from '../useCatalog.ts'
import { CardPile } from './CardPile.ts'
import { FindSide, FoundSide } from './FindSide.tsx'
import { HandSide } from './HandSide.tsx'
import { ListSide } from './ListSide.tsx'
import { PaperLayer } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { ResultCards } from './ResultCards.tsx'
import { createPaperSheet } from './Sheet3D.ts'
import { useKept } from './useKept.ts'

const CARD_Z = 150
const UNIT = tokens['size.slip-grain']
/** The pile of cards on the list, in CSS pixels from the upper left corner of the card. */
const PILE = { right: 24, top: 62, width: 112, height: 176 }

export interface CatalogCardProps {
  engine: Engine | null
  catalog: Catalog
  view: CardCatalogView
  model: CardCatalogViewModel
  shelves: ShelvesView
  rect: Rect
  onShowBook: (itemId: string) => void
}

/** The index card of an open drawer. The user finds a book on it, writes one by hand, or adds a list. */
export function CatalogCard({ engine, catalog, view, model, shelves, rect, onShowBook }: CatalogCardProps) {
  const { isCardOut, side } = catalog
  // The card keeps its text on its way back into the drawer.
  const shown = useKept(isCardOut ? view : null) ?? view
  const shownSide = useKept(isCardOut ? side : null) ?? side
  const { width, height } = rect
  const [build, setBuild] = useState(() => builder(width, height))
  const [size, setSize] = useState({ width, height })
  if (size.width !== width || size.height !== height) {
    setSize({ width, height })
    setBuild(() => builder(width, height))
  }
  const found = shownSide === 'find' ? shown.inHand : null
  const { list } = shown
  // Another text on the card has a short fade.
  const page = found ? `found ${found.book.itemId}` : shownSide !== 'list' ? shownSide : !list ? 'new list' : list.isRunning ? 'running list' : 'ended list'
  const root = useRef<HTMLDivElement>(null)
  useCardFocus(root, isCardOut, `${String(catalog.drawer)} ${page}`)
  useEffect(() => {
    if (isCardOut) playSound('paper')
  }, [isCardOut])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    catalog.close(true)
  }
  const home = (scene: Engine) => homeOf(scene, catalog.drawer, width)
  const names = shelves.labels.map(({ shelfId, name }) => ({ id: shelfId, name }))
  const common = { catalog, model, names }
  return (
    <>
      <PaperLayer engine={engine} className="catalog-card" isOpen={isCardOut} rect={rect} unit={UNIT} z={CARD_Z} home={home} build={build}>
        <div ref={root} key={page} className="catalog-text" role="group" aria-label="Index card" tabIndex={-1} onKeyDown={onKeyDown}>
          {found ? (
            <FoundSide {...common} hand={found} onShowBook={onShowBook} />
          ) : shownSide === 'find' ? (
            <FindSide {...common} view={shown} />
          ) : shownSide === 'hand' && shown.manual ? (
            <HandSide {...common} card={shown.manual} />
          ) : (
            <ListSide {...common} list={shown.list ?? null} />
          )}
        </div>
      </PaperLayer>
      <ResultCards engine={engine} isOpen={isCardOut && side === 'find' && !view.inHand && view.cards.length > 0} view={view} model={model} card={rect} home={home} />
      {engine && <Pile engine={engine} isOpen={isCardOut && side === 'list' && hasPile(view)} view={view} card={rect} home={home} />}
    </>
  )
}

/** The failed lines need the place of the pile. */
const hasPile = ({ list }: CardCatalogView) => !!list && (list.isRunning || !list.lines.some(({ state }) => state === 'FAILED'))

const builder = (width: number, height: number) => (materials: Materials) => createPaperSheet(materials, width / UNIT, height / UNIT, materials.indexCard)

/** The card stands in its drawer. */
function homeOf(engine: Engine, drawer: number, width: number): ScreenPose {
  const { x, z, width: inner, bottom, top } = engine.objects.drawers.spaceOf(drawer)
  const { scale, ...point } = engine.project(x, (bottom + top) / 2 - 8, z)
  return { ...point, scale: (inner * scale) / width, angle: 0, z }
}

/**
 * The pen is on the first line of a new page of the card. A page without a line gets the focus itself and not one of its
 * words, because the user can still press Enter. A user who is somewhere else in the room keeps the focus there.
 */
function useCardFocus(root: RefObject<HTMLDivElement | null>, isOut: boolean, page: string) {
  const wasOut = useRef(false)
  useEffect(() => {
    const isNew = !wasOut.current
    wasOut.current = isOut
    if (!isOut) return
    const focus = () => {
      const { activeElement } = document
      if (!isNew && activeElement !== document.body && !root.current?.contains(activeElement)) return
      const field = root.current?.querySelector<HTMLElement>('[data-first]')
      ;(field ?? root.current)?.focus({ preventScroll: true })
    }
    // A key that the user presses right after the turn of the card is for the new text.
    if (!isNew) {
      focus()
      return
    }
    // The layer is active after this render.
    const frame = requestAnimationFrame(focus)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [root, isOut, page])
}

interface PileProps {
  engine: Engine
  isOpen: boolean
  view: CardCatalogView
  card: Rect
  home: (engine: Engine) => ScreenPose
}

/** The pile of cards on the list: it grows with each book that is in the library. */
function Pile({ engine, isOpen, view, card, home }: PileProps) {
  const pile = useRef<CardPile | null>(null)
  const build = useCallback(
    (materials: Materials) => {
      const made = new CardPile(materials, engine.motor, PILE.width / UNIT, PILE.height / UNIT, engine.changeShadows)
      pile.current = made
      return made.parts
    },
    [engine],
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
  return (
    <PaperLayer engine={engine} className="catalog-pile" isOpen={isOpen} rect={rect} unit={UNIT} z={CARD_Z + 1} home={home} build={build}>
      {null}
    </PaperLayer>
  )
}
