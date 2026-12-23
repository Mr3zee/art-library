import type { BookView, OpenBookView, OpenBookViewModel, ReadView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { dateText, surnames } from '../books/text.ts'
import { localDay } from '../dates.ts'
import { EntryForm, Numbers } from './EntryForm.tsx'
import { firstLines, nextLines, type Line } from './lines.ts'

interface LibraryCardProps {
  book: BookView
  view: OpenBookView
  model: OpenBookViewModel
  /** Presses the stamp on an element. */
  onStamp: (element: HTMLElement) => void
}

/** The lines of the library card. The oldest read is the first line, and the next free line is below the last one. */
export function LibraryCard({ book, view: { entry, shelfOnlyReason }, model, onStamp }: LibraryCardProps) {
  const [reads, setReads] = useState(book.reads)
  const [lines, setLines] = useState(() => firstLines(oldestFirst(book.reads)))
  if (reads !== book.reads) {
    setReads(book.reads)
    setLines(nextLines(lines, oldestFirst(book.reads)))
  }
  const list = useRef<HTMLOListElement>(null)
  const free = useRef<HTMLButtonElement>(null)
  /** The user asked for the form or closed it, so the focus follows. */
  const wantsFocus = useRef(false)
  const [isRefused, setIsRefused] = useState(false)

  const open = entry && !entry.isSaving ? entry : null
  const openKey = open ? (open.readId ?? 'new') : null
  const lastKey = useRef(openKey)
  const target = open ? '.entry' : '.page-free'
  // The card comes out of its pocket until the form, or the free line, is visible. It stops on a whole line. The sizes
  // change while the user writes, while a line opens, and with the window.
  useLayoutEffect(() => {
    const { current } = list
    const watched = current?.querySelector(target)
    if (!current || !watched) return
    const show = () => {
      const line = parseFloat(getComputedStyle(current).lineHeight)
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
    observer.observe(watched)
    return () => {
      observer.disconnect()
    }
  }, [target, openKey, lines.length])
  useEffect(() => {
    const before = lastKey.current
    lastKey.current = openKey
    if (before === openKey) return
    if (openKey !== null) {
      if (wantsFocus.current || document.activeElement === document.body) {
        const field = list.current?.querySelector<HTMLInputElement>('.entry input')
        field?.focus({ preventScroll: true })
        // The user types over the date of today.
        if (openKey === 'new') field?.select()
      }
    } else if (document.activeElement === document.body || document.activeElement?.closest('.page')) {
      const line = before && list.current?.querySelector<HTMLElement>(`[data-read="${CSS.escape(before)}"]:not([data-state="leaving"]) button:enabled`)
      ;(line || free.current)?.focus({ preventScroll: true })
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
  const form = open && (
    <EntryForm
      key={open.readId ?? 'new'}
      entry={open}
      model={model}
      onStamp={onStamp}
      onRemove={
        open.readId === null || open.readId === undefined
          ? null
          : () => {
              playSound('strike')
              model.removeEntry(open.readId ?? '')
            }
      }
    />
  )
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
        {lines.map((line) =>
          open?.readId === line.read.id && line.state !== 'leaving' ? (
            <li key={line.key} data-key={line.key} data-read={line.read.id}>
              {form}
            </li>
          ) : (
            <ReadLine
              key={line.key}
              line={line}
              isWet={line.read.isSaving || (entry?.isSaving === true && entry.readId === line.read.id)}
              onEdit={() => {
                start(() => {
                  model.editEntry(line.read.id)
                })
              }}
              onGone={() => {
                setLines((all) => all.filter(({ key }) => key !== line.key))
              }}
            />
          ),
        )}
        {book.reads.length === 0 && !open && <li className="visually-hidden">No reads yet</li>}
        {open && !book.reads.some(({ id }) => id === open.readId) ? (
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
      </ol>
    </>
  )
}

/** The name of the form among the places of the lines. */
const FORM = ' form'

const oldestFirst = (reads: readonly ReadView[]) => reads.toReversed()

interface ReadLineProps {
  line: Line<ReadView>
  /** The server doesn't have the line yet, so its ink is still wet. */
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
        <button type="button" className="page-line-edit" aria-label={read.date ? `Change the line of ${dateText(read.date)}` : 'Change the line without a date'} disabled={isWet || state === 'leaving'} onClick={onEdit} />
        <span className="page-date">{read.date && dateText(read.date, 'short')}</span>
        {read.rating && <Numbers rating={read.rating} />}
        {read.review && <p dir="auto">{read.review}</p>}
      </div>
    </li>
  )
}
