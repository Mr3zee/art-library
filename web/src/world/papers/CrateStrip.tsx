import type { CrateBookView } from 'art-library-client'
import { useEffect, useMemo, useRef } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { thingsOf } from '../objects/crateWords.ts'
import { writingOf, type CrateControls } from '../useCrate.ts'
import { PaperLayer } from './PaperLayer.tsx'
import type { Rect } from './rect.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { behindBooks, STRIP } from './stripRect.ts'
import { useKept } from './useKept.ts'

interface CrateStripProps {
  engine: Engine | null
  crate: CrateControls
  /** The space above the crate where the strip can lie. */
  rect: Rect
  /** Its depth in front of the reader. */
  depth: number
  /** The upper edge of the highest book in the crate on the window, also while it stands higher. */
  booksTop: number
  /** The user closed the strip with one of its words. */
  onClose: () => void
  /** The strip came to rest, or it is gone. */
  onStill: () => void
}

/** What the strip is about: one book that stands higher, all books above the open floor, or a change on another device or one that failed. */
type StripNote = { kind: 'book'; crated: CrateBookView; isOpenFloor: boolean } | { kind: 'floor'; count: number; things: string } | { kind: 'news'; text: string }

/** The book whose change failed goes back first, and then the strip comes. */
const isClear = ({ field }: Engine) => !field.isCrateInUse

const UNIT = tokens['size.slip-grain']

/** A strip of paper with the words for the raised book, for all books when the floor of the crate is open a little, or for the news about the crate. */
export function CrateStrip({ engine, crate, rect, depth, booksTop, onClose, onStill }: CrateStripProps) {
  const { words, books, gap, news } = crate
  const raised = crate.books.find(({ book }) => book.itemId === crate.raisedId) ?? null
  const note = useMemo<StripNote | null>(() => {
    if (gap?.isFinal) return null
    if (gap?.isAll) return { kind: 'floor', count: gap.itemIds.length, things: thingsOf(words, gap.itemIds, books) }
    if (raised) return { kind: 'book', crated: raised, isOpenFloor: gap !== null }
    return news === null ? null : { kind: 'news', text: news }
  }, [words, books, gap, raised, news])
  const isOpen = note !== null
  const kept = useKept(note)
  const key = note && (note.kind === 'book' ? `${note.crated.book.itemId} ${String(note.isOpenFloor)}` : note.kind)
  const actions = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (key === null) return
    playSound('paper')
    // The ring keeps the focus: one more press is the second pull. The news came without an action of the reader.
    if (key === 'floor' || key === 'news') return
    // The keyboard opened the strip from the crate, or it was on the strip before the words changed.
    const active = document.activeElement
    if (active?.closest('[data-group="crate"], .crate-strip') || active === document.body) actions.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [key])
  // The strip goes back behind the book that it came from. That book can be gone already, and then the strip still goes to its place.
  const itemId = kept?.kind === 'book' ? kept.crated.book.itemId : null
  return (
    <PaperLayer engine={engine} className="crate-strip" isOpen={isOpen} rect={rect} unit={UNIT} z={depth} home={(room) => behindBooks(room, itemId, rect, depth, booksTop)} canCome={isClear} build={build} onStill={onStill}>
      {kept && (
        <div role="group" aria-label={kept.kind === 'book' ? t('crate.strip.spoken', { title: kept.crated.book.title }) : t('crate.strip.all.spoken')} className="slip-text">
          <StripText note={kept} words={crate.words} />
          <div className="slip-actions strip-actions" ref={actions}>
            {kept.kind === 'book' && !kept.isOpenFloor && <BookWords crated={kept.crated} crate={crate} />}
            {kept.kind === 'book' && kept.isOpenFloor && <Word onClick={() => { crate.letFall(kept.crated.book.itemId) }}>{t('crate.strip.for-good')}</Word>}
            {kept.kind === 'floor' && <Word onClick={crate.pull}>{t('crate.strip.all', { count: kept.count })}</Word>}
            {(kept.kind === 'floor' || (kept.kind === 'book' && kept.isOpenFloor)) && <Word isQuiet onClick={onClose}>{t('crate.strip.close')}</Word>}
            {kept.kind === 'news' && <Word onClick={onClose}>{t('crate.strip.put-away')}</Word>}
          </div>
        </div>
      )}
    </PaperLayer>
  )
}

function StripText({ note, words }: { note: StripNote; words: CrateControls['words'] }) {
  if (note.kind === 'news') return <p dir="auto" data-problem>{note.text}</p>
  if (note.kind === 'floor') {
    return (
      <>
        <p dir="auto">{t('crate.strip.will-fall', { things: note.things })}</p>
        <small>{t('crate.strip.gone', { count: note.count })}</small>
      </>
    )
  }
  const { crated, isOpenFloor } = note
  const writing = writingOf(crated)
  const small = isOpenFloor
    ? writing ? t('crate.strip.card-gone', { writing }) : t('crate.strip.book-gone', words.wordOf(Boolean(crated.book.case)))
    : crated.origin ? (writing ?? t('crate.strip.empty-card')) : t('crate.strip.shelf-is-gone')
  return (
    <>
      <p dir="auto" data-title title={crated.book.title}>{crated.book.title}</p>
      <small>{small}</small>
    </>
  )
}

/** The words for a book that stands higher. A book without its shelf goes into the hand, because the reader must choose a new place. */
function BookWords({ crated, crate }: { crated: CrateBookView; crate: CrateControls }) {
  const { itemId } = crated.book
  const { origin } = crated
  return (
    <>
      {origin
        ? <Word onClick={() => { crate.takeBack(itemId) }}>{origin.shelfName ? t('crate.strip.put-back', { shelf: origin.shelfName }) : t('crate.strip.put-back.cart')}</Word>
        : <Word onClick={() => { crate.lift(itemId) }}>{t('crate.strip.carry')}</Word>}
      {crate.canRead(crated.book) && <Word onClick={() => { crate.read(itemId) }}>{t('crate.strip.open')}</Word>}
      <Word isQuiet onClick={() => { crate.letFall(itemId) }}>{t('crate.strip.let-fall')}</Word>
    </>
  )
}

function Word({ isQuiet = false, onClick, children }: { isQuiet?: boolean; onClick: () => void; children: string }) {
  return <button type="button" className="paper-word" data-quiet={isQuiet} onClick={onClick}>{children}</button>
}

const build = (materials: Materials) => createPaperSheet(materials, STRIP.width / UNIT, STRIP.height / UNIT, materials.nearSlip)
