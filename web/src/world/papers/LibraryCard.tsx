import type { BookView, OpenBookView, OpenBookViewModel, RatingView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { dateText, surnames } from '../books/text.ts'
import { localDay } from '../dates.ts'
import { EntryForm, NoteForm, Numbers, PRIVATE_WORDS } from './EntryForm.tsx'
import { firstLines, nextLines, type Line } from './lines.ts'

interface LibraryCardProps {
  book: BookView
  view: OpenBookView
  model: OpenBookViewModel
  /** Presses the stamp on an element. */
  onStamp: (element: HTMLElement) => void
}

/**
 * The lines of the library card (P-097). The free line is the first one. The reads follow from the newest to the oldest, and
 * the line "Not finished" is below them. The private note is the last line, also for a book on the cart.
 */
export function LibraryCard({ book, view, model, onStamp }: LibraryCardProps) {
  const { entry, notesDraft, privateNotes, shelfOnlyReason, offersOpinion } = view
  const isSavingOpinion = entry?.isOpinion === true && entry.isSaving
  const isSavingNote = notesDraft?.isSaving === true
  const writing = () => writingOf(book, isSavingOpinion, privateNotes ?? null, isSavingNote)
  const [shown, setShown] = useState({ book, isSavingOpinion, privateNotes, isSavingNote })
  const [lines, setLines] = useState(() => firstLines(writing()))
  if (shown.book !== book || shown.isSavingOpinion !== isSavingOpinion || shown.privateNotes !== privateNotes || shown.isSavingNote !== isSavingNote) {
    setShown({ book, isSavingOpinion, privateNotes, isSavingNote })
    setLines(nextLines(lines, writing()))
  }
  const list = useRef<HTMLOListElement>(null)
  const free = useRef<HTMLButtonElement>(null)
  /** The user asked for the form or closed it, so the focus follows. */
  const wantsFocus = useRef(false)
  const [isRefused, setIsRefused] = useState(false)

  const open = entry && !entry.isSaving ? entry : null
  const openKey = open ? (open.isOpinion ? OPINION : (open.readId ?? NEW)) : null
  const lastKey = useRef(openKey)
  const note = notesDraft && !isSavingNote ? notesDraft : null
  const isNoteOpen = note !== null
  const wasNoteOpen = useRef(isNoteOpen)
  /** The user can write a line and the private note at the same time. The card shows the form that the user opened last. */
  const isNoteLast = useRef(false)
  // The card comes out of its pocket until the form is visible. It stops on a whole line, also after the form closes. The
  // sizes change while the user writes, while a line opens, and with the window.
  useLayoutEffect(() => {
    const { current } = list
    if (!current) return
    const watched = isNoteOpen && (isNoteLast.current || openKey === null) ? current.querySelector('.entry[data-note]') : openKey === null ? null : current.querySelector(ENTRY)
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
  }, [openKey, isNoteOpen, lines.length])
  useEffect(() => {
    const before = lastKey.current
    lastKey.current = openKey
    if (before === openKey) return
    if (openKey !== null) {
      if (wantsFocus.current || document.activeElement === document.body) {
        const field = list.current?.querySelector(ENTRY)?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
        field?.focus({ preventScroll: true })
        // The user types over the date of today.
        if (openKey === NEW) field?.select()
      }
    } else if (document.activeElement === document.body || document.activeElement?.closest('.page')) {
      const line = before && list.current?.querySelector<HTMLElement>(`[data-read="${CSS.escape(before)}"]:not([data-state="leaving"]) button:enabled`)
      const words = before === OPINION && list.current?.querySelector<HTMLElement>('[data-opinion]')
      ;(line || words || free.current)?.focus({ preventScroll: true })
    }
    wantsFocus.current = false
  }, [openKey])

  useEffect(() => {
    if (wasNoteOpen.current === isNoteOpen) return
    wasNoteOpen.current = isNoteOpen
    const { current } = list
    if (isNoteOpen) {
      if (wantsFocus.current || document.activeElement === document.body) current?.querySelector<HTMLElement>('.entry[data-note] textarea')?.focus({ preventScroll: true })
    } else if (document.activeElement === document.body || document.activeElement?.closest('.page')) {
      const line = current?.querySelector<HTMLElement>(`[data-read="${NOTE}"]:not([data-state="leaving"]) button:enabled`)
      ;(line ?? current?.querySelector<HTMLElement>('[data-note-words]'))?.focus({ preventScroll: true })
    }
    wantsFocus.current = false
  }, [isNoteOpen])

  // A line goes to its place in the order of the dates, from the place where the user wrote it.
  const places = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>(':scope > li[data-key]') ?? [])]
    const before = places.current
    const form = list.current?.querySelector(ENTRY)?.closest('li')
    places.current = new Map(items.map((each) => [each.dataset['key'] ?? '', each.offsetTop]))
    if (form) places.current.set(FORM, form.offsetTop)
    const old = [...before.keys()].filter((key) => places.current.has(key))
    const hasNewOrder = items.map((each) => each.dataset['key'] ?? '').filter((key) => before.has(key)).join() !== old.filter((key) => key !== FORM).join()
    for (const each of items) {
      const key = each.dataset['key'] ?? ''
      const from = before.get(key) ?? (each.dataset['wet'] === 'true' && each.dataset['read'] !== NOTE ? before.get(FORM) : undefined)
      if (from === undefined || from === each.offsetTop || (before.has(key) && !hasNewOrder) || prefersReducedMotion()) continue
      each.animate([{ transform: `translateY(${String(from - each.offsetTop)}px)`, opacity: 1 }, { transform: 'none', opacity: 1 }], { duration: tokens['motion.strike'], easing: 'ease-in-out' })
    }
  }, [lines, openKey])

  const start = (action: () => void, isNote = false) => {
    wantsFocus.current = true
    isNoteLast.current = isNote
    playSound('pen')
    action()
  }
  const hasLine = lines.some(({ read, state }) => read.id === openKey && state !== 'leaving')
  const form = open && (
    <EntryForm
      key={openKey}
      entry={open}
      model={model}
      onStamp={onStamp}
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
  const hasNoteLine = lines.some(({ read, state }) => read.id === NOTE && state !== 'leaving')
  const noteForm = note && (
    <NoteForm
      draft={note}
      model={model}
      onRemove={
        hasNoteLine
          ? () => {
              playSound('strike')
              model.removeNotes()
            }
          : null
      }
    />
  )
  const openNote = () => {
    start(() => {
      model.openNotes()
    }, true)
  }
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
          line.state !== 'leaving' && (line.read.kind === 'note' ? isNoteOpen : openKey === line.read.id) ? (
            <li key={line.key} data-key={line.key} data-read={line.read.id}>
              {line.read.kind === 'note' ? noteForm : form}
            </li>
          ) : (
            <ReadLine
              key={line.key}
              line={line}
              isWet={line.read.isSaving || (entry?.isSaving === true && !entry.isOpinion && entry.readId === line.read.id)}
              onEdit={() => {
                if (line.read.kind === 'note') openNote()
                else start(() => {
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
        {open?.isOpinion && !hasLine ? (
          <li data-state="new">{form}</li>
        ) : (
          offersOpinion && (
            <li>
              <button
                type="button"
                className="page-free"
                data-opinion
                onClick={() => {
                  start(() => {
                    model.writeOpinion()
                  })
                }}
              >
                Not finished? Write why
              </button>
            </li>
          )
        )}
        {!hasNoteLine && (
          <li data-state={isNoteOpen ? 'new' : undefined} key={isNoteOpen ? 'form' : 'words'}>
            {noteForm ?? (
              <button type="button" className="page-free" data-note-words onClick={openNote}>
                Private note
              </button>
            )}
          </li>
        )}
      </ol>
    </>
  )
}

/** The name of the form among the places of the lines. */
const FORM = ' form'

/** The key of the form for a new read. */
const NEW = 'new'

/** The ID of the line "Not finished" among the IDs of the reads. A book has at most one. */
const OPINION = 'opinion'

/** The ID of the private note among the IDs of the reads. */
const NOTE = 'note'

/** The form of a read or of the line "Not finished". */
const ENTRY = '.entry:not([data-note])'

/** The text of one line. */
interface Writing {
  id: string
  kind: 'read' | 'opinion' | 'note'
  date: string | null
  rating: RatingView | null
  review: string | null
  isSaving: boolean
}

function writingOf({ reads, opinion }: BookView, isSavingOpinion: boolean, note: string | null, isSavingNote: boolean): Writing[] {
  const writing = reads.map(({ id, date, rating, review, isSaving }): Writing => ({ id, kind: 'read', date: date ?? null, rating: rating ?? null, review: review ?? null, isSaving }))
  if (opinion) writing.push({ id: OPINION, kind: 'opinion', date: null, rating: opinion.rating ?? null, review: opinion.review ?? null, isSaving: isSavingOpinion })
  if (note !== null) writing.push({ id: NOTE, kind: 'note', date: null, rating: null, review: note, isSaving: isSavingNote })
  return writing
}

function nameOf({ kind, date }: Writing) {
  if (kind === 'note') return 'Change the private note. Only you see it.'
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
        {read.kind !== 'read' ? <span className="page-printed">{read.kind === 'note' ? PRIVATE_WORDS : 'Not finished'}</span> : <span className="page-date">{read.date && dateText(read.date, 'short')}</span>}
        {read.rating && <Numbers rating={read.rating} />}
        {read.review && <p dir="auto">{read.review}</p>}
      </div>
    </li>
  )
}
