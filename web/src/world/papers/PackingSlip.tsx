import { getCartRowId, getCrateRowId, type BookcaseView, type BookView, type DeliveryViewModel, type PackingSlipView } from 'art-library-client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { paintInk } from '../books/inkPainter.ts'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import type { Public } from '../objects/RoomObject.ts'
import type { TrolleyObject } from '../objects/TrolleyObject.ts'
import { TROLLEY, trolleyPlace, trolleyRegion } from '../objects/trolleyPlan.ts'
import type { Room } from '../room.ts'
import type { SlipPage } from '../useDelivery.ts'
import { inSlot, PACKING_UNIT, packingDepth, packingRect, slipScaleOf, slipShareOf } from './packingRect.ts'
import { PaperLayer } from './PaperLayer.tsx'
import { placeOnWindow } from './slipRect.ts'
import { useNight } from '../useNight.ts'
import { useKept } from './useKept.ts'

interface PackingSlipProps {
  engine: Engine | null
  slip: PackingSlipView | null
  /** The trolley is here or on its way in. */
  isUnpacking: boolean
  /** `null` while the slip stands in its slot. */
  page: SlipPage | null
  shelves: BookcaseView['shelves']
  room: Room
  screen: { width: number; height: number }
  framing: Framing
  model: DeliveryViewModel
  /** Without it, the slip is a page with all waiting books. */
  hasScene: boolean
  onPage: (page: SlipPage) => void
  /** The reader writes the card of a line by hand. */
  onWrite: (line: SlipLine) => void
  onClose: () => void
  onLater: () => void
  announce: (text: string) => void
}

type SlipLine = PackingSlipView['linesWithoutBook'][number]

/** The height of a page without its typed lines, in CSS pixels. */
const AROUND: Record<SlipPage['kind'], number> = { list: 100, shelves: 82, book: 128, line: 140 }
const booksOf = (slip: PackingSlipView): BookView[] => slip.trips.flatMap(({ bundles }) => bundles.flat())

/** The paper on the trolley: the counts of the list with the words for the complete list, or the places for one book. */
export function PackingSlip({ engine, slip, isUnpacking, page, shelves, room, screen, framing, model, hasScene, onPage, onWrite, onClose, onLater, announce }: PackingSlipProps) {
  const isOpen = slip !== null && page !== null
  const keptSlip = useKept(isOpen ? slip : null)
  const keptPage = useKept(isOpen ? page : null)
  const kept = keptSlip && keptPage && { slip: keptSlip, page: keptPage }
  const words = useRef<HTMLDivElement>(null)
  const kind = page?.kind
  useEffect(() => {
    if (kind === undefined) return
    playSound('paper')
    words.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  }, [kind])
  // A struck line, or a book that got its place, takes its button away. The next one gets the focus.
  useEffect(() => {
    if (kind !== undefined && document.activeElement === document.body) words.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  }, [kind, slip])
  const trolley = engine?.objects.trolley
  const rectOf = ({ page, slip }: { page: SlipPage; slip: PackingSlipView }) => packingRect(screen.width, screen.height, trolleyRect, AROUND[page.kind], linesOn(page, slip, shelves.length, !hasScene))
  const trolleyRect = placeOnWindow(framing, trolleyRegion(trolleyPlace(room), 200), TROLLEY.front, engine?.rig.targetX)
  const inSlotNow = slip && rectOf({ slip, page: LIST })
  const rect = kept ? rectOf(kept) : inSlotNow
  const share = rect ? slipShareOf(rect) : 1
  const [depth, scale] = [packingDepth(framing), slipScaleOf(framing)]
  // In its slot, the slip already has the size that it has in front of the reader.
  useEffect(() => {
    trolley?.setSlipSize(scale, share)
  }, [trolley, scale, share])
  const build = useCallback(() => trolley?.takeSlip() ?? { parts: [], dispose: () => undefined }, [trolley])
  const slotWords = page === null && isUnpacking && trolley && slip && inSlotNow ? <SlotWords engine={engine} trolley={trolley} slip={slip} rect={inSlotNow} model={model} /> : null
  if (!kept || !rect) return slotWords
  const placeAll = (send: () => void) => {
    send()
    onClose()
  }
  const say = (count: number, name: string) => { announce(t('delivery.placed.spoken', { count, place: name })) }
  const place = (lineId: string, rowId: string) => {
    model.take(lineId, rowId, NEXT_FREE)
    onClose()
  }
  const { slip: list, page: shown } = kept
  const line = shown.kind === 'line' ? list.linesWithoutBook.find(({ lineId }) => lineId === shown.lineId) : undefined
  const book = shown.kind === 'book' ? booksOf(list).find(({ itemId }) => itemId === shown.lineId) : undefined
  return (
    <>
      {slotWords}
      <PaperLayer
        engine={engine}
        className="packing-slip"
        isOpen={isOpen}
        rect={rect}
        unit={PACKING_UNIT}
        style={{ '--rows': rect.rows, '--row': `${String(rect.row)}px` } as CSSProperties}
        z={depth}
        home={(at) => inSlot(at, trolley?.place ?? { x: 0, floor: 0, top: 0, spines: 0 }, rect, depth, at.field.deckTop)}
        build={build}
      >
        <div role="group" aria-label={t('delivery.slip.spoken')} className="slip-text" ref={words}>
          {shown.kind === 'list' ? (
            <ListPage key="list" slip={list} model={model} hasBooks={!hasScene} onPage={onPage} onLater={onLater} placeAll={placeAll} onWheel={() => { say(booksOf(list).length, t('delivery.place.wheel')) }} />
          ) : shown.kind === 'line' ? (
            line && <LinePage key={line.lineId} line={line} model={model} onPage={onPage} onWrite={onWrite} />
          ) : (
            <>
              {book && <p dir="auto">{book.title}</p>}
              <p>{t(book ? 'delivery.slip.where' : 'delivery.slip.which-shelf')}</p>
              <ul className="slip-places">
                {shelves.map(({ id, name }) => (
                  <li key={id}>
                    <button type="button" className="paper-word" dir="auto" onClick={() => { if (book) place(book.itemId, id); else placeAll(() => { model.takeAllToShelf(id); say(booksOf(list).length, name) }) }}>{name}</button>
                  </li>
                ))}
              </ul>
              <div className="slip-actions strip-actions">
                {book && (
                  <>
                    <button type="button" className="paper-word" onClick={() => { place(book.itemId, getCartRowId()) }}>{t('delivery.slip.wheel')}</button>
                    <button type="button" className="paper-word" onClick={() => { place(book.itemId, getCrateRowId()) }}>{t('delivery.slip.give-away')}</button>
                  </>
                )}
                <button type="button" className="paper-word" data-quiet onClick={() => { if (book) onClose(); else onPage({ kind: 'list' }) }}>{t('delivery.slip.back')}</button>
              </div>
            </>
          )}
        </div>
      </PaperLayer>
    </>
  )
}

const LIST: SlipPage = { kind: 'list' }
const nothing = () => undefined

interface SlotWordsProps {
  engine: Engine | null
  trolley: Public<TrolleyObject>
  slip: PackingSlipView
  rect: ReturnType<typeof packingRect>
  model: DeliveryViewModel
}

/**
 * Paints the words onto the slip in its slot. The page of the slip is in the document only until the painter has read it, and the browser never shows it. So
 * the words have the same places as in the hand.
 */
function SlotWords({ engine, trolley, slip, rect, model }: SlotWordsProps) {
  const page = useRef<HTMLDivElement>(null)
  // The ink of the night is darker.
  const isNight = useNight(engine)
  const { rows, row, width, height } = rect
  const words = JSON.stringify([booksOf(slip).length, slip.trips.length, slip.canBringBack, linesOf(slip), slip.linesWithoutBook.map(({ text }) => text), rows, width, height, isNight])
  const [printed, setPrinted] = useState<{ words: string; trolley: Public<TrolleyObject> } | null>(null)
  const isPrinted = printed?.words === words && printed.trolley === trolley
  useLayoutEffect(() => {
    if (isPrinted || !page.current) return
    const canvas = document.createElement('canvas')
    paintInk(page.current, canvas, Math.max(2, window.devicePixelRatio))
    trolley.printSlip(canvas, slipShareOf({ height }))
    setPrinted({ words, trolley })
  }, [isPrinted, words, trolley, height])
  if (isPrinted) return null
  return (
    <div className="paper packing-slip" data-night={isNight} inert aria-hidden="true" ref={page} style={{ '--rows': rows, '--row': `${String(row)}px`, left: 0, top: 0, width, height } as CSSProperties}>
      <div className="slip-text">
        <ListPage slip={slip} model={model} hasBooks={false} onPage={nothing} onLater={nothing} placeAll={nothing} onWheel={nothing} />
      </div>
    </div>
  )
}

/** Behind the last thing of a row. */
const NEXT_FREE = 2_147_483_647

function linesOn(page: SlipPage, slip: PackingSlipView, shelves: number, hasBooks: boolean): number {
  if (page.kind === 'list') return linesOf(slip).length + slip.linesWithoutBook.length + (hasBooks ? booksOf(slip).length : 0)
  return page.kind === 'line' ? 0 : shelves
}

/** The counts below the title. */
function linesOf({ hereAlready, twice, linesWithoutBook }: PackingSlipView): string[] {
  return [
    hereAlready > 0 && t('delivery.slip.here-already', { count: hereAlready }),
    twice > 0 && t('delivery.slip.twice', { count: twice }),
    linesWithoutBook.length > 0 && t('delivery.slip.not-found', { count: linesWithoutBook.length }),
  ].filter((text) => typeof text === 'string')
}

interface ListPageProps {
  slip: PackingSlipView
  model: DeliveryViewModel
  /** Each waiting book has its own line. */
  hasBooks: boolean
  onPage: (page: SlipPage) => void
  onLater: () => void
  placeAll: (send: () => void) => void
  /** All books go to the wheel. */
  onWheel: () => void
}

function ListPage({ slip, model, hasBooks, onPage, onLater, placeAll, onWheel }: ListPageProps) {
  const [isSure, setIsSure] = useState(false)
  const count = booksOf(slip).length
  const { canBringBack, trips, linesWithoutBook } = slip
  const title = count > 0 ? t('delivery.slip.title', { count, trips: trips.length }) : canBringBack > 0 ? t('delivery.slip.placed', { count: canBringBack }) : t('delivery.card.nothing')
  return (
    <>
      <p>{title}</p>
      <ul>
        {linesOf(slip).map((text) => <li key={text}>{text}</li>)}
        {linesWithoutBook.map(({ lineId, text }) => (
          <li key={lineId} data-line>
            <button type="button" className="paper-word" dir="auto" onClick={() => { onPage({ kind: 'line', lineId }) }}>{text}</button>
          </li>
        ))}
        {hasBooks && booksOf(slip).map(({ itemId, title: name }) => (
          <li key={itemId}>
            <button type="button" className="paper-word" dir="auto" onClick={() => { onPage({ kind: 'book', lineId: itemId }) }}>{name}</button>
          </li>
        ))}
      </ul>
      {/* Each line has its own words, so none of them stands alone on the last line. */}
      {count > 0 && (
        <div className="slip-actions strip-actions">
          <button type="button" className="paper-word" onClick={() => { placeAll(() => { model.takeAllToWishlist(); onWheel() }) }}>{t('delivery.slip.all-to-wheel')}</button>
          <button type="button" className="paper-word" onClick={() => { onPage({ kind: 'shelves' }) }}>{t('delivery.slip.all-to-shelf')}</button>
        </div>
      )}
      <div className="slip-actions strip-actions">
        {canBringBack > 0 && <button type="button" className="paper-word" onClick={() => { placeAll(() => { model.bringBack() }) }}>{t('delivery.slip.bring-back')}</button>}
        <button type="button" className="paper-word" data-quiet onClick={onLater}>{t('delivery.slip.later')}</button>
        {(count > 0 || linesWithoutBook.length > 0) && (
          <button type="button" className="paper-word" data-quiet onClick={() => { if (isSure) model.sendBack(); else setIsSure(true) }}>
            {t(isSure ? 'delivery.slip.send-back.sure' : 'delivery.slip.send-back')}
          </button>
        )}
      </div>
    </>
  )
}

interface LinePageProps {
  line: SlipLine
  model: DeliveryViewModel
  onPage: (page: SlipPage) => void
  onWrite: (line: SlipLine) => void
}

/** A line without a book: the reader corrects its number, writes its card by hand, or strikes it out. */
function LinePage({ line, model, onPage, onWrite }: LinePageProps) {
  const [text, setText] = useState(line.text)
  const back = () => { onPage({ kind: 'list' }) }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        playSound('pen')
        model.correct(line.lineId, text)
        back()
      }}
    >
      <input type="text" className="slip-line" aria-label={t('delivery.slip.line.spoken')} aria-describedby="slip-line-note" autoComplete="off" spellCheck={false} dir="auto" value={text} onChange={(event) => { setText(event.target.value) }} />
      <p id="slip-line-note" className="slip-note">{line.state === 'OPEN' ? t('delivery.slip.looking') : t('delivery.slip.line-reason', { state: line.state === 'NOT_AVAILABLE' ? line.state : 'other' })}</p>
      <div className="slip-actions strip-actions">
        <button type="submit" className="paper-word" disabled={text.trim() === ''}>{t('delivery.slip.look-again')}</button>
        <button type="button" className="paper-word" onClick={() => { onWrite(line) }}>{t('delivery.slip.by-hand')}</button>
        <button type="button" className="paper-word" onClick={() => { model.drop([line.lineId]); back() }}>{t('delivery.slip.strike-out')}</button>
        <button type="button" className="paper-word" data-quiet onClick={back}>{t('delivery.slip.back')}</button>
      </div>
    </form>
  )
}
