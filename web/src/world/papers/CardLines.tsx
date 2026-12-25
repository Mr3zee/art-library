import type { BookView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { dateText } from '../books/text.ts'
import { localDay } from '../dates.ts'
import { useCardWords, type CardModel, type CardState } from './cardKind.ts'
import { EntryForm, NotFinished, Numbers } from './EntryForm.tsx'
import type { CrossedLines } from './crossedLines.ts'
import { CrossedLine } from './CrossedLine.tsx'
import { firstLines, nextLines, type Line } from './lines.ts'
import type { RatingStamp } from './RatingStamp.ts'
import { useKept } from './useKept.ts'
import { buttonOf, useFollow } from './useFollow.ts'
import { useVisibleLine } from './useVisibleLine.ts'
import { moreWords, useWholeLines } from './useWholeLines.ts'
import { foldedLines, linesOfCard, OPINION, type Writing } from './writing.ts'

interface CardLinesProps {
  card: CardState
  model: CardModel
  stamp: RatingStamp
  crossed: CrossedLines
  /** The place of a showing, in the form of a line that has a date. */
  venues?: ReactNode
  /** A rating is only its number with the ring. Without it, all ten numbers are printed. */
  hasShortRating?: boolean
  /** Other words in the foot of the card. */
  offer?: ReactNode
}

/**
 * The lines on the card of an item (P-097). The free line is the first one. The reads follow from the newest to the oldest, and
 * the line "Not finished" is below them. A crossed-out line stays at its place (P-125). The foot of the card has the offer to write that line, or the words for a long card.
 */
export function CardLines({ card: { item: book, entry, shelfOnlyReason, offersOpinion }, model, stamp, crossed, venues, hasShortRating = false, offer }: CardLinesProps) {
  const words = useCardWords()
  const isSavingOpinion = entry?.isOpinion === true && entry.isSaving
  const writing = () => linesOfCard(book, isSavingOpinion)
  const [shown, setShown] = useState({ book, isSavingOpinion })
  const [lines, setLines] = useState(() => firstLines(writing()))
  if (shown.book !== book || shown.isSavingOpinion !== isSavingOpinion) {
    setShown({ book, isSavingOpinion })
    setLines(nextLines(lines, writing()))
  }
  const list = useRef<HTMLOListElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const free = useRef<HTMLButtonElement>(null)
  /** The user asked for the form or closed it, so the focus follows. */
  const wantsFocus = useRef(false)
  const [isRefused, setIsRefused] = useState(false)
  /** The crossed-out lines above the newest read, when there are too many for the first look at the card. */
  const [folded, setFolded] = useState(() => foldedLines(lines.map(({ read }) => read)))
  const follow = useFollow(list, () => free.current)

  const open = entry && !entry.isSaving ? entry : null
  const openKey = open ? (open.isOpinion ? OPINION : (open.lineId ?? NEW)) : null
  const lastKey = useRef(openKey)
  /** The line of the form. A crossed-out line has another ID, but it is the same line. */
  const openLine = lines.find(({ read, state }) => read.id === openKey && state !== 'leaving')?.key
  const lastLine = useRef(openLine)
  // The card comes out of its pocket until the form or the open line is visible.
  useVisibleLine(list, openKey === null ? '.crossed[data-open="true"]' : '.entry', `${openKey ?? ''} ${crossed.openKey ?? ''} ${String(lines.length)}`)
  useEffect(() => {
    const before = lastKey.current
    const line = lastLine.current
    lastKey.current = openKey
    lastLine.current = openLine
    if (before === openKey) return
    if (openKey !== null) {
      if (wantsFocus.current || document.activeElement === document.body) {
        const field = list.current?.querySelector('.entry')?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
        field?.focus({ preventScroll: true })
        // The user types over the date of today.
        if (openKey === NEW) field?.select()
      }
    } else if (document.activeElement === document.body || (document.activeElement?.closest('.page, .ink-pad') && !document.activeElement.closest('.note-layer'))) {
      const button = line === undefined
        ? before && list.current?.querySelector<HTMLElement>(`[data-read="${CSS.escape(before)}"]:not([data-state="leaving"]) button`)
        : buttonOf(list.current, line)
      const words = before === OPINION && foot.current?.querySelector<HTMLElement>('[data-opinion]')
      ;(button || words || free.current)?.focus({ preventScroll: true })
    }
    wantsFocus.current = false
  }, [openKey, openLine])

  // A line goes to its place in the order of the dates, from the place where the user wrote it.
  const places = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>(':scope > li[data-key]') ?? [])]
    const before = places.current
    const form = list.current?.querySelector('.entry')?.closest('li')
    places.current = new Map(items.map((each) => [each.dataset['key'] ?? '', each.offsetTop]))
    if (form) places.current.set(FORM, form.offsetTop)
    const old = [...before.keys()].filter((key) => places.current.has(key))
    const hasNewOrder = items.map((each) => each.dataset['key'] ?? '').filter((key) => before.has(key)).join() !== old.filter((key) => key !== FORM).join()
    for (const each of items) {
      const key = each.dataset['key'] ?? ''
      const from = before.get(key) ?? (each.dataset['wet'] === 'true' ? before.get(FORM) : undefined)
      if (from === undefined || from === each.offsetTop || (before.has(key) && !hasNewOrder) || prefersReducedMotion()) continue
      each.animate([{ transform: `translateY(${String(from - each.offsetTop)}px)`, opacity: 1 }, { transform: 'none', opacity: 1 }], { duration: tokens['motion.strike'], easing: 'ease-in-out' })
    }
  }, [lines, openKey])

  const start = (action: () => void) => {
    wantsFocus.current = true
    playSound('pen')
    action()
  }
  const hasLine = openLine !== undefined
  const hidden = new Set(lines.filter(({ key, state }) => state === 'still' && folded.has(key)).map(({ key }) => key))
  const settle = (key: string) => {
    setLines((all) => all.map((each) => (each.key === key ? { ...each, state: 'still' } : each)))
  }
  const remove = (key: string) => {
    setLines((all) => all.filter((each) => each.key !== key))
  }
  const form = open && (
    <EntryForm
      key={openKey}
      entry={open}
      model={model}
      stamp={stamp}
      onRemove={
        openKey === NEW || (open.isOpinion && !hasLine)
          ? null
          : () => {
              playSound('strike')
              if (open.isOpinion) model.crossOutOpinion()
              else model.crossOut(open.lineId ?? '')
            }
      }
    >
      {open.isOpinion ? null : venues}
    </EntryForm>
  )
  const long = useWholeLines(list, `${String(lines.length)} ${openKey ?? ''}`)
  const isLong = long.isAbove || long.isBelow
  const offers = offersOpinion && !open?.isOpinion
  const footWords = useKept(offers ? t('card.offer-opinion') : isLong ? moreWords(long) : null)
  return (
    <>
      <div className="page-columns" aria-hidden>
        <span>{words.date()}</span>
        <span>{t('card.rating')}</span>
      </div>
      <div className="page-lines">
        <ol ref={list} data-rules data-clip aria-label={words.lines()}>
          {open && !open.isOpinion && !hasLine ? (
            <li data-state="new">{form}</li>
          ) : (
            <li>
              <button
                ref={free}
                type="button"
                className="page-free"
                aria-describedby={isRefused ? 'card-reason' : undefined}
                onClick={() => {
                  if (shelfOnlyReason) setIsRefused(true)
                  else
                    start(() => {
                      model.writeEntry(dateText(localDay(new Date())))
                    })
                }}
              >
                {t('card.write')}
              </button>
              {isRefused && shelfOnlyReason && (
                <p id="card-reason" className="page-note" role="status">
                  {shelfOnlyReason}
                </p>
              )}
            </li>
          )}
          {hidden.size > 0 && (
            <li className="crossed-fold">
              <button
                type="button"
                className="page-free"
                aria-label={t('book.crossed.fold.spoken', { count: hidden.size })}
                onClick={() => {
                  setFolded(new Set())
                  follow([...hidden][0] ?? '')
                }}
              >
                {t('book.crossed.fold', { count: hidden.size })}
              </button>
            </li>
          )}
          {lines.map((line) =>
            line.read.isCrossed ? (
              <CrossedLine key={line.key} {...crossed.props(line, model, lines, follow)} isHidden={hidden.has(line.key)} onCrossed={() => { settle(line.key) }} onGone={() => { remove(line.key) }} />
            ) : line.state !== 'leaving' && openKey === line.read.id ? (
              <li key={line.key} data-key={line.key} data-read={line.read.id}>
                {form}
              </li>
            ) : (
              <ReadLine
                key={line.key}
                line={line}
                isWet={line.read.isSaving || (entry?.isSaving === true && !entry.isOpinion && entry.lineId === line.read.id)}
                hasShortRating={hasShortRating}
                onEdit={() => {
                  start(() => {
                    if (line.read.kind === 'opinion') model.writeOpinion()
                    else model.editEntry(line.read.id)
                  })
                }}
                onGone={() => { remove(line.key) }}
                onRestored={() => { settle(line.key) }}
              />
            ),
          )}
          {lines.length === 0 && !open && <li className="visually-hidden">{words.noLines()}</li>}
          {open?.isOpinion && !hasLine && <li data-state="new">{form}</li>}
        </ol>
      </div>
      {/* The private note in the pocket covers the last line of the foot. */}
      <div ref={foot} className="page-foot">
        {offer}
        {footWords && (
          <button
            type="button"
            className="page-foot-words"
            data-shown={offers || isLong}
            data-opinion={offers ? '' : undefined}
            data-stopped={offers && isStopped(book)}
            onClick={() => {
              if (offers) start(() => {
                model.writeOpinion()
              })
              else long.goOn()
            }}
          >
            {footWords}
          </button>
        )}
      </div>
    </>
  )
}

/** The name of the form among the places of the lines. */
const FORM = ' form'

/** The key of the form for a new read. */
const NEW = 'new'

/** The user stopped to read the book, so the offer to write why is in the dark ink of the print. */
const isStopped = ({ ribbon }: BookView) => ribbon?.status === 'DROPPED' || ribbon?.status === 'POSTPONED'

function nameOf({ kind, date }: Writing) {
  if (kind === 'opinion') return t('card.change.opinion.spoken')
  return date ? t('card.change.dated.spoken', { date: dateText(date) }) : t('card.change.undated.spoken')
}

interface ReadLineProps {
  line: Line<Writing>
  /** The server doesn't have the line yet, so its ink is still wet. The line can have the focus, but the user can't change it. */
  isWet: boolean
  hasShortRating: boolean
  onEdit: () => void
  onGone: () => void
  /** The strokes of the pen are gone from a line that the user wrote again. */
  onRestored: () => void
}

function ReadLine({ line: { key, read, state }, isWet, hasShortRating, onEdit, onGone, onRestored }: ReadLineProps) {
  return (
    <li
      data-key={key}
      data-read={read.id}
      data-state={state}
      data-wet={isWet}
      aria-hidden={state === 'leaving'}
      onAnimationEnd={(event) => {
        if (event.animationName === 'line-goes') onGone()
        else if (event.animationName === 'stroke-lifts') onRestored()
      }}
    >
      <div className="page-line">
        <button type="button" className="page-line-edit" aria-label={nameOf(read)} disabled={state === 'leaving'} aria-disabled={isWet} onClick={isWet ? undefined : onEdit} />
        {read.kind === 'opinion' ? <NotFinished /> : read.date ? <span className="page-date">{dateText(read.date, 'short')}</span> : <span className="page-undated">{t('card.undated')}</span>}
        {read.venue && <span className="page-venue">{read.venue}</span>}
        {read.rating && <Numbers rating={read.rating} isShort={hasShortRating} />}
        {read.text && <p dir="auto">{read.text}</p>}
      </div>
    </li>
  )
}
