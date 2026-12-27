import type { CrateBookView } from 'art-library-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { thingsOf, wordOf } from '../objects/crateWords.ts'
import { writingOf, type CrateControls } from '../useCrate.ts'
import { PaperLayer } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { SLIP_Z } from './slipRect.ts'
import { STRIP } from './stripRect.ts'
import { useKept } from './useKept.ts'

interface CrateStripProps {
  engine: Engine | null
  crate: CrateControls
  /** The space above the crate where the strip can lie. */
  rect: Rect
  /** The user closed the strip with one of its words. */
  onClose: () => void
  /** The strip came to rest, or it is gone. */
  onStill: () => void
}

/** What the strip is about: one book that stands higher, all books above the open floor, or a change on another device. */
type StripNote = { kind: 'book'; crated: CrateBookView; isOpenFloor: boolean } | { kind: 'floor'; count: number; things: string } | { kind: 'news'; text: string }

const UNIT = tokens['size.slip-grain']

/** A strip of paper with the words for the raised book, for all books when the floor of the crate is open a little, or for the news about the crate. */
export function CrateStrip({ engine, crate, rect, onClose, onStill }: CrateStripProps) {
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
  // While the books fall, the strip leaves upward, so it doesn't hide them.
  const [isFalling, setIsFalling] = useState(false)
  if (gap?.isFinal && !isFalling) setIsFalling(true)
  if (isOpen && isFalling) setIsFalling(false)
  const home = (): ScreenPose => ({ x: rect.left + rect.width / 2, y: isFalling ? -rect.height : rect.top + rect.height + 40, scale: isFalling ? 1 : 0.3, angle: 0.08, z: SLIP_Z })
  return (
    <PaperLayer engine={engine} className="crate-strip" isOpen={isOpen} rect={rect} unit={UNIT} z={SLIP_Z} home={home} build={build} onStill={onStill}>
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
    ? writing ? t('crate.strip.card-gone', { writing }) : t('crate.strip.book-gone', wordOf(words, Boolean(crated.book.case)))
    : crated.origin ? (writing ?? t('crate.strip.empty-card')) : t('crate.strip.shelf-is-gone')
  return (
    <>
      <p dir="auto">{crated.book.title}</p>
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
