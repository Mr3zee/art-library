import type { BookInHandView, CardCatalogView, CardCatalogViewModel } from 'art-library-client'
import { useState } from 'react'
import { playSound } from '../../sound/player.ts'
import type { Catalog } from '../useCatalog.ts'
import { Targets } from './Targets.tsx'

export interface SideProps {
  catalog: Catalog
  model: CardCatalogViewModel
  /** The shelves of the library. */
  names: { id: string; name: string }[]
}

/** The empty card: one line for an ISBN, a title, or an author. */
export function FindSide({ catalog, model, view }: SideProps & { view: CardCatalogView }) {
  /** The pen left the line. Before that, a wrong text can be only unfinished. */
  const [isDone, setIsDone] = useState(false)
  const { textProblem, problem, isBusy, cards } = view
  const isRefused = !!problem || (isDone && !!textProblem)
  const note = problem?.text ?? (isBusy ? 'Looking in the catalogs…' : (textProblem ?? (cards.length > 0 ? `${String(cards.length)} ${cards.length === 1 ? 'card fits' : 'cards fit'}. Pick one.` : 'The number is on the back of the book.')))
  const canRepeat = !!problem && !view.offersManual
  return (
    <>
      <h3>New book</h3>
      <input
        type="text"
        data-first
        className="catalog-line"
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
      <p id="catalog-note" className="catalog-note" aria-live="polite" data-problem={isRefused}>
        {note}
      </p>
      <div className="catalog-body">
        {(canRepeat || problem?.kind === 'UNAVAILABLE') && (
          <button type="button" className="paper-word" onClick={() => { model.submit() }}>
            Look again
          </button>
        )}
        {view.offersManual && (
          <button type="button" className="paper-word" onClick={() => { catalog.turnTo('hand') }}>
            Write the card by hand
          </button>
        )}
      </div>
      <footer>
        {!view.offersManual && (
          <button type="button" className="paper-word" data-quiet aria-label="Write it by hand: a card without a lookup" onClick={() => { catalog.turnTo('hand') }}>
            Write it by hand
          </button>
        )}
        <button type="button" className="paper-word" data-quiet aria-label="Bring a list: many ISBNs at once" onClick={() => { catalog.turnTo('list') }}>
          Bring a list
        </button>
        <button type="button" className="paper-word" data-quiet aria-label="Put away the card" onClick={() => { catalog.close(true) }}>
          Put away
        </button>
      </footer>
    </>
  )
}

/** The filled card of a book that is still in the drawer. The user says where it goes. */
export function FoundSide({ catalog, model, names, hand, onShowBook }: SideProps & { hand: BookInHandView; onShowBook: (itemId: string) => void }) {
  const [isChoosing, setIsChoosing] = useState(false)
  const { book, owned, problem } = hand
  const facts = [book.publisher, book.publishDate?.slice(0, 4), book.pageCount ? `${String(book.pageCount)} pages` : null].filter((fact) => !!fact).join(', ')
  return (
    <div className="catalog-found">
      <Cover url={book.mediumCoverUrl ?? book.coverUrl ?? null} title={book.title} color={book.spineColor} ink={book.textColor} />
      <div className="catalog-facts" aria-live="polite">
        <h3 dir="auto">{book.title}</h3>
        {book.authors.length > 0 && <p dir="auto">{book.authors.join(', ')}</p>}
        {facts && <p className="catalog-small" dir="auto">{facts}</p>}
      </div>
      <div className="catalog-places">
        {owned ? (
          <>
            <p className="catalog-note">{owned.text}</p>
            <button type="button" className="paper-word" aria-label="Show it to me in the room" onClick={() => { onShowBook(owned.itemId) }}>
              Show it to me
            </button>
          </>
        ) : isChoosing ? (
          <Targets
            label="Shelves for the book"
            names={names}
            leaveText="Not on a shelf"
            onChoose={(id) => { catalog.place(id) }}
            onCancel={() => { setIsChoosing(false) }}
          />
        ) : (
          <>
            <p className="catalog-note" data-problem={!!problem} aria-live="polite">
              {problem?.text ?? 'Where does it go? The cart is for wishes.'}
            </p>
            <button type="button" className="paper-word" aria-label="Put it on the cart, to your wishes" onClick={() => { catalog.place(null) }}>
              Put it on the cart
            </button>
            <button type="button" className="paper-word" aria-label="Put it on a shelf, as an unread book" onClick={() => { setIsChoosing(true) }}>
              Put it on a shelf
            </button>
          </>
        )}
      </div>
      <footer>
        <button
          type="button"
          className="paper-word"
          data-quiet
          aria-label="Take another one and leave this book in the drawer"
          onClick={() => {
            playSound('paper')
            model.putAway()
            model.type('')
          }}
        >
          Take another one
        </button>
        <button type="button" className="paper-word" data-quiet aria-label="Put away the card" onClick={() => { catalog.close(true) }}>
          Put away
        </button>
      </footer>
    </div>
  )
}

/** The picture of the cover, glued to the card. Until it is there, and without one, a plain cover has the title. */
function Cover({ url, title, color, ink }: { url: string | null; title: string; color: string; ink: string }) {
  const [isLoaded, setIsLoaded] = useState(false)
  return (
    <div className="catalog-cover" aria-hidden style={{ background: color, color: ink }}>
      <span dir="auto">{title}</span>
      {url !== null && <img src={url} alt="" data-loaded={isLoaded} onLoad={() => { setIsLoaded(true) }} />}
    </div>
  )
}
