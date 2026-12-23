import type { BookInHandView, CardCatalogView, CardCatalogViewModel } from 'art-library-client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { playSound } from '../../sound/player.ts'
import type { Catalog } from '../useCatalog.ts'
import { CoverPrint } from './CoverPrint.tsx'
import { nextPage, pageText, type ResultPage } from './resultPages.ts'

export interface SideProps {
  catalog: Catalog
  model: CardCatalogViewModel
  /** The shelves of the library. */
  names: { id: string; name: string }[]
  /** The part of the alphabet of the drawer. */
  letters: string
}

/** The printed upper line of each card. */
export function CardHead({ letters, children }: { letters: string; children: ReactNode }) {
  return (
    <header>
      <h3>{children}</h3>
      <span aria-hidden>{letters}</span>
    </header>
  )
}

/** A line with a small box in front of it. The user ticks the one that is right. */
export function Tick({ children, label, isOff = false, onTick }: { children: string; label: string; isOff?: boolean; onTick: () => void }) {
  return (
    <button
      type="button"
      className="card-tick"
      aria-label={label}
      aria-disabled={isOff}
      onClick={() => {
        if (isOff) return
        playSound('pen')
        onTick()
      }}
    >
      <svg viewBox="0 0 12 12" aria-hidden>
        <path d="M1.2 1.6 L10.6 1.1 L10.9 10.7 L1.4 10.9 Z" />
        <path d="M2.8 6.2 L5.2 9 L11.6 0.4" />
      </svg>
      {children}
    </button>
  )
}

interface FindSideProps extends SideProps {
  view: CardCatalogView
  page: ResultPage
  onPage: (page: ResultPage) => void
}

/** The empty card: one line for an ISBN, a title, or an author. */
export function FindSide({ catalog, model, letters, view, page, onPage }: FindSideProps) {
  /** The pen left the line. Before that, a wrong text can be only unfinished. */
  const [isDone, setIsDone] = useState(false)
  const { textProblem, problem, isBusy, cards } = view
  const isRefused = !!problem || (isDone && !!textProblem)
  const note = problem?.text ?? (isBusy ? 'Looking in the catalogs…' : (textProblem ?? (cards.length > 0 ? `${String(cards.length)} ${cards.length === 1 ? 'card fits' : 'cards fit'}. Take one.` : 'The number is on the back of the book.')))
  const more = pageText(page)
  return (
    <>
      <CardHead letters={letters}>New book</CardHead>
      <input
        type="text"
        data-first
        aria-label="ISBN, title, or author"
        aria-describedby="catalog-note"
        aria-invalid={isRefused}
        placeholder="ISBN, title, or author"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
        dir="auto"
        value={view.text}
        onChange={(event) => {
          setIsDone(false)
          model.type(event.target.value)
        }}
        onBlur={() => {
          setIsDone(true)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          setIsDone(true)
          model.submit()
        }}
      />
      <p id="catalog-note" className="card-note" aria-live="polite" data-problem={isRefused}>
        {note}
      </p>
      {cards.length > 0 && more !== null && (
        <button type="button" className="paper-word" onClick={() => { playSound('paper'); onPage(nextPage(page)) }}>
          {more}
        </button>
      )}
      {problem && (!view.offersManual || problem.kind === 'UNAVAILABLE') && (
        <button type="button" className="paper-word" onClick={() => { model.submit() }}>
          Look again
        </button>
      )}
      {view.offersManual && (
        <button type="button" className="paper-word" onClick={() => { catalog.turnTo('hand') }}>
          Write the card by hand
        </button>
      )}
    </>
  )
}

/** The filled card of a book that is still in the drawer. The user says where it goes. */
export function FoundSide({ catalog, letters, hand, onShowBook }: SideProps & { hand: BookInHandView; onShowBook: (itemId: string) => void }) {
  const { book, owned, problem } = hand
  const facts = [book.publisher, book.publishDate?.slice(0, 4), book.pageCount ? `${String(book.pageCount)} pages` : null].filter((fact) => !!fact).join(', ')
  return (
    <>
      <CardHead letters={letters}>{owned ? 'Your book' : 'New book'}</CardHead>
      <CoverPrint book={book} />
      <div className="card-facts" aria-live="polite">
        <h4 dir="auto">{book.title}</h4>
        {book.authors.length > 0 && <p dir="auto">{book.authors.join(', ')}</p>}
        {facts && !problem && <p dir="auto">{facts}</p>}
      </div>
      <div className="card-choice">
        <p className="card-note" data-problem={!!problem} data-lines={owned || problem ? 2 : 1} aria-live="polite">
          {owned?.text ?? problem?.text ?? 'Where does it go?'}
        </p>
        {owned ? (
          <button type="button" className="paper-word" aria-label="Show it to me in the room" onClick={() => { onShowBook(owned.itemId) }}>
            Show it to me
          </button>
        ) : (
          <>
            <Tick label="On the cart, with your wishes" onTick={() => { catalog.place(null) }}>
              On the cart, with your wishes
            </Tick>
            <Tick label="On a shelf, unread" onTick={() => { catalog.turn(true) }}>
              On a shelf, unread
            </Tick>
          </>
        )}
      </div>
    </>
  )
}

interface ShelfSideProps extends SideProps {
  title: string
  label: string
  leaveText: string
  onChoose: (shelfId: string) => void
}

/** The other side of a card, with the names of the shelves. */
export function ShelfSide({ catalog, letters, names, title, label, leaveText, onChoose }: ShelfSideProps) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <CardHead letters={letters}>{title}</CardHead>
      <ul ref={list} className="card-shelves" aria-label={label}>
        {names.map(({ id, name }) => (
          <li key={id}>
            <Tick label={name} onTick={() => { onChoose(id) }}>
              {name}
            </Tick>
          </li>
        ))}
      </ul>
      <button type="button" className="paper-word" onClick={() => { catalog.turn(false) }}>
        {leaveText}
      </button>
    </>
  )
}
