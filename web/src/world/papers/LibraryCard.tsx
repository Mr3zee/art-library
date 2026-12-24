import type { BookView, OpenBookView, OpenBookViewModel, RatingView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { dateText, surnames } from '../books/text.ts'
import { localDay } from '../dates.ts'
import { EntryForm, NotFinished, Numbers } from './EntryForm.tsx'
import { firstLines, nextLines, type Line } from './lines.ts'
import type { RatingStamp } from './RatingStamp.ts'
import { useKept } from './useKept.ts'
import { moreWords, useWholeLines } from './useWholeLines.ts'

interface LibraryCardProps {
  book: BookView
  view: OpenBookView
  model: OpenBookViewModel
  stamp: RatingStamp
}

/**
 * The lines of the library card (P-097). The free line is the first one. The reads follow from the newest to the oldest, and
 * the line "Not finished" is below them. The foot of the card has the offer to write that line, or the words for a long card.
 */
export function LibraryCard({ book, view, model, stamp }: LibraryCardProps) {
  const { entry, shelfOnlyReason, offersOpinion } = view
  const isSavingOpinion = entry?.isOpinion === true && entry.isSaving
  const writing = () => writingOf(book, isSavingOpinion)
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

  const open = entry && !entry.isSaving ? entry : null
  const openKey = open ? (open.isOpinion ? OPINION : (open.readId ?? NEW)) : null
  const lastKey = useRef(openKey)
  // The card comes out of its pocket until the form is visible. It stops on a whole line, also after the form closes. The
  // sizes change while the user writes, while a line opens, and with the window.
  useLayoutEffect(() => {
    const { current } = list
    if (!current) return
    const watched = openKey === null ? null : current.querySelector('.entry')
    const show = () => {
      const line = parseFloat(getComputedStyle(current).lineHeight)
      if (!watched) {
        current.scrollTop = Math.round(current.scrollTop / line) * line
        return
      }
      const top = current.getBoundingClientRect().top - current.scrollTop
      const { top: start, bottom: end } = watched.getBoundingClientRect()
      const least = end - top - current.clientHeight
      const most = start - top
      const wanted = Math.min(most, Math.max(least, current.scrollTop))
      current.scrollTop = Math.max(0, Math.ceil(wanted / line - 0.02) * line)
    }
    show()
    const observer = new ResizeObserver(show)
    observer.observe(current)
    if (watched) observer.observe(watched)
    return () => {
      observer.disconnect()
    }
  }, [openKey, lines.length])
  useEffect(() => {
    const before = lastKey.current
    lastKey.current = openKey
    if (before === openKey) return
    if (openKey !== null) {
      if (wantsFocus.current || document.activeElement === document.body) {
        const field = list.current?.querySelector('.entry')?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
        field?.focus({ preventScroll: true })
        // The user types over the date of today.
        if (openKey === NEW) field?.select()
      }
    } else if (document.activeElement === document.body || (document.activeElement?.closest('.page, .ink-pad') && !document.activeElement.closest('.note-layer'))) {
      const line = before && list.current?.querySelector<HTMLElement>(`[data-read="${CSS.escape(before)}"]:not([data-state="leaving"]) button:enabled`)
      const words = before === OPINION && foot.current?.querySelector<HTMLElement>('[data-opinion]')
      ;(line || words || free.current)?.focus({ preventScroll: true })
    }
    wantsFocus.current = false
  }, [openKey])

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
  const hasLine = lines.some(({ read, state }) => read.id === openKey && state !== 'leaving')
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
              if (open.isOpinion) model.removeOpinion()
              else model.removeEntry(open.readId ?? '')
            }
      }
    />
  )
  const long = useWholeLines(list, `${String(lines.length)} ${openKey ?? ''}`)
  const isLong = long.isAbove || long.isBelow
  const offers = offersOpinion && !open?.isOpinion
  const footWords = useKept(offers ? 'Not finished? Write why' : isLong ? moreWords(long) : null)
  return (
    <>
      <header>
        <span dir="auto">{surnames(book.authors) || 'Unknown author'}</span>
        <strong dir="auto">{book.title}</strong>
      </header>
      <div className="page-columns" aria-hidden>
        <span>Date read</span>
        <span>Rating</span>
      </div>
      <div className="page-lines">
        <ol ref={list} data-rules data-clip aria-label="Reads">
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
                Write a line
              </button>
              {isRefused && shelfOnlyReason && (
                <p id="card-reason" className="page-note" role="status">
                  {shelfOnlyReason}
                </p>
              )}
            </li>
          )}
          {lines.map((line) =>
            line.state !== 'leaving' && openKey === line.read.id ? (
              <li key={line.key} data-key={line.key} data-read={line.read.id}>
                {form}
              </li>
            ) : (
              <ReadLine
                key={line.key}
                line={line}
                isWet={line.read.isSaving || (entry?.isSaving === true && !entry.isOpinion && entry.readId === line.read.id)}
                onEdit={() => {
                  start(() => {
                    if (line.read.kind === 'opinion') model.writeOpinion()
                    else model.editEntry(line.read.id)
                  })
                }}
                onGone={() => {
                  setLines((all) => all.filter(({ key }) => key !== line.key))
                }}
              />
            ),
          )}
          {book.reads.length === 0 && !open && <li className="visually-hidden">No reads yet</li>}
          {open?.isOpinion && !hasLine && <li data-state="new">{form}</li>}
        </ol>
      </div>
      {/* The private note in the pocket covers the left part of the foot. */}
      <div ref={foot} className="page-foot">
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

/** The ID of the line "Not finished" among the IDs of the reads. A book has at most one. */
const OPINION = 'opinion'

/** The text of one line. */
interface Writing {
  id: string
  kind: 'read' | 'opinion'
  date: string | null
  rating: RatingView | null
  review: string | null
  isSaving: boolean
}

function writingOf({ reads, opinion }: BookView, isSavingOpinion: boolean): Writing[] {
  const writing = reads.map(({ id, date, rating, review, isSaving }): Writing => ({ id, kind: 'read', date: date ?? null, rating: rating ?? null, review: review ?? null, isSaving }))
  if (opinion) writing.push({ id: OPINION, kind: 'opinion', date: null, rating: opinion.rating ?? null, review: opinion.review ?? null, isSaving: isSavingOpinion })
  return writing
}

/** The user stopped to read the book, so the offer to write why is in the dark ink of the print. */
const isStopped = ({ ribbon }: BookView) => ribbon?.status === 'DROPPED' || ribbon?.status === 'POSTPONED'

function nameOf({ kind, date }: Writing) {
  if (kind === 'opinion') return 'Change the line “Not finished”'
  return date ? `Change the line of ${dateText(date)}` : 'Change the line without a date'
}

interface ReadLineProps {
  line: Line<Writing>
  /** The server doesn't have the line yet, so its ink is still wet. The line can have the focus, but the user can't change it. */
  isWet: boolean
  onEdit: () => void
  onGone: () => void
}

function ReadLine({ line: { key, read, state }, isWet, onEdit, onGone }: ReadLineProps) {
  return (
    <li
      data-key={key}
      data-read={read.id}
      data-state={state}
      data-wet={isWet}
      aria-hidden={state === 'leaving'}
      onAnimationEnd={(event) => {
        if (event.animationName === 'line-goes') onGone()
      }}
    >
      <div className="page-line">
        <button type="button" className="page-line-edit" aria-label={nameOf(read)} disabled={state === 'leaving'} aria-disabled={isWet} onClick={isWet ? undefined : onEdit} />
        {read.kind === 'opinion' ? <NotFinished /> : read.date ? <span className="page-date">{dateText(read.date, 'short')}</span> : <span className="page-undated">No date</span>}
        {read.rating && <Numbers rating={read.rating} />}
        {read.review && <p dir="auto">{read.review}</p>}
      </div>
    </li>
  )
}
