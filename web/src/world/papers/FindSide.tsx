import type { CardCatalogView, CardCatalogViewModel } from 'art-library-client'
import { useState, type ReactNode } from 'react'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import type { Catalog } from '../useCatalog.ts'
import type { CatalogHand } from './catalogKind.ts'
import { CoverPrint, type PrintLook } from './CoverPrint.tsx'
import { nextPage, pageText, type ResultPage } from './resultPages.ts'

/** What each card gets, in all rooms. */
export interface CommonProps {
  catalog: Catalog
  /** The shelves of the library. */
  names: { id: string; name: string }[]
  /** The part of the alphabet of the drawer. */
  letters: string
}

/** The same for a card of the books. */
export interface SideProps extends CommonProps {
  model: CardCatalogViewModel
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
export function Tick({ children, label, isOff = false, isFirst = false, onTick }: { children: string; label: string; isOff?: boolean; isFirst?: boolean; onTick: () => void }) {
  return (
    <button
      type="button"
      className="card-tick"
      {...(isFirst ? { 'data-first': true } : {})}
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

interface SearchLineProps {
  label: string
  /** The element that says what the search found. */
  noteId: string
  text: string
  isRefused: boolean
  onType: (text: string) => void
  onSubmit: () => void
  /** The pen is on the line, or it left it. */
  onDone: (isDone: boolean) => void
}

/** The line on which the reader writes what they look for. */
export function SearchLine({ label, noteId, text, isRefused, onType, onSubmit, onDone }: SearchLineProps) {
  return (
    <input
      type="text"
      data-first
      aria-label={label}
      aria-describedby={noteId}
      aria-invalid={isRefused}
      placeholder={label}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      enterKeyHint="search"
      dir="auto"
      value={text}
      onChange={(event) => {
        onDone(false)
        onType(event.target.value)
      }}
      onBlur={() => {
        onDone(true)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
        event.preventDefault()
        onDone(true)
        onSubmit()
      }}
    />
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
  const { isBusy, cards } = view
  const [textProblem, problem] = [say(view.textProblem), say(view.problem?.message)]
  const isRefused = !!problem || (isDone && !!textProblem)
  const note = problem ?? (isBusy ? 'Looking in the catalogs…' : (textProblem ?? (cards.length > 0 ? `${String(cards.length)} ${cards.length === 1 ? 'card fits' : 'cards fit'}. Take one.` : 'The number is on the back of the book.')))
  const more = pageText(page)
  return (
    <>
      <CardHead letters={letters}>New book</CardHead>
      <SearchLine label="ISBN, title, or author" noteId="catalog-note" text={view.text} isRefused={isRefused} onType={(text) => { model.type(text) }} onSubmit={() => { model.submit() }} onDone={setIsDone} />
      <p id="catalog-note" className="card-note" aria-live="polite" data-problem={isRefused}>
        {note}
      </p>
      {cards.length > 0 && more !== null && (
        <button type="button" className="paper-word" onClick={() => { playSound('paper'); onPage(nextPage(page)) }}>
          {more}
        </button>
      )}
      {problem && (!view.offersManual || view.problem?.kind === 'UNAVAILABLE') && (
        <button type="button" className="paper-word" onClick={() => { model.submit() }}>
          Look again
        </button>
      )}
      {view.offersManual && (
        <button type="button" className="paper-word" onClick={() => { catalog.turnTo('hand') }}>
          {t('catalog.by-hand')}
        </button>
      )}
    </>
  )
}

interface FoundSideProps extends CommonProps {
  hand: CatalogHand
  /** The printed upper line: for an item that the room has, or for a new one. */
  title: string
  look?: PrintLook
  /** The two places, when they have other names than for a book. */
  places?: { cart: string; shelf: string }
  onShow: (itemId: string) => void
  /** Opens the card by hand of this item. Without it, the card has no word for this. */
  onCorrect?: (itemId: string) => void
}

/** The filled card of an item that is still in the drawer. The user says where it goes. */
export function FoundSide({ catalog, letters, hand, title, look, places, onShow, onCorrect }: FoundSideProps) {
  const { book, owned, problem, facts, canCorrect } = hand
  return (
    <>
      <CardHead letters={letters}>{title}</CardHead>
      <CoverPrint book={book} {...(look ? { look } : {})} />
      <div className="card-facts" aria-live="polite">
        <h4 dir="auto">{book.title}</h4>
        {book.authors.length > 0 && <p dir="auto">{book.authors.join(', ')}</p>}
        {facts && !problem && <p dir="auto">{facts}</p>}
      </div>
      <div className="card-choice">
        <p className="card-note" data-problem={!!problem} data-lines={owned || problem ? 2 : 1} aria-live="polite">
          {owned?.text ?? problem ?? t('catalog.where')}
        </p>
        {owned ? (
          <>
            <button type="button" className="paper-word" aria-label={t('catalog.show.spoken')} onClick={() => { onShow(owned.itemId) }}>
              {t('catalog.show')}
            </button>
            {canCorrect && onCorrect && (
              <button type="button" className="paper-word" onClick={() => { onCorrect(owned.itemId) }}>
                {t('catalog.correct')}
              </button>
            )}
          </>
        ) : (
          <PlaceTicks catalog={catalog} {...places} />
        )}
      </div>
    </>
  )
}

/** The two places for a new item. */
function PlaceTicks({ catalog, cart = t('catalog.to-cart'), shelf = t('catalog.to-shelf') }: Pick<CommonProps, 'catalog'> & { cart?: string; shelf?: string }) {
  return (
    <>
      <Tick label={cart} onTick={() => { catalog.place(null) }}>
        {cart}
      </Tick>
      <Tick label={shelf} onTick={() => { catalog.turn(true) }}>
        {shelf}
      </Tick>
    </>
  )
}

interface ShelfSideProps extends CommonProps {
  title: string
  label: string
  leaveText: string
  onChoose: (shelfId: string) => void
}

/** The other side of a card, with the names of the shelves. */
export function ShelfSide({ catalog, letters, names, title, label, leaveText, onChoose }: ShelfSideProps) {
  return (
    <>
      <CardHead letters={letters}>{title}</CardHead>
      <ul className="card-shelves" aria-label={label}>
        {names.map(({ id, name }, index) => (
          <li key={id}>
            <Tick label={name} isFirst={index === 0} onTick={() => { onChoose(id) }}>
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
