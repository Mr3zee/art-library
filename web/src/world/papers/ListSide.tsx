import { getCartRowId, type IsbnListView } from 'art-library-client'
import { useState } from 'react'
import { playSound } from '../../sound/player.ts'
import type { SideProps } from './FindSide.tsx'
import { countLines } from './pile.ts'
import { Targets } from './Targets.tsx'

/** A list of ISBNs: the user pastes it, the books come one after the other, and the lines without a book stay. */
export function ListSide({ list, ...props }: SideProps & { list: IsbnListView | null }) {
  if (!list) return <NewList {...props} />
  if (list.isRunning) return <RunningList {...props} list={list} />
  return <EndedList key={list.lines.length} {...props} list={list} />
}

const CART = getCartRowId()

function NewList({ catalog, model, names }: SideProps) {
  const [text, setText] = useState('')
  const [isChoosing, setIsChoosing] = useState(false)
  const count = countLines(text)
  const add = (rowId: string) => {
    if (count === 0) return
    playSound('pen')
    model.addList(text, rowId)
  }
  return (
    <>
      <h3>A list of new books</h3>
      {isChoosing ? (
        <div className="catalog-places catalog-body">
          <Targets label="Shelves for the books" names={names} leaveText="Not on a shelf" onChoose={add} onCancel={() => { setIsChoosing(false) }} />
        </div>
      ) : (
        <textarea
          data-first
          className="catalog-lines"
          aria-label="ISBNs, one on each line"
          aria-describedby="catalog-note"
          placeholder={'One ISBN on each line'}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
          }}
        />
      )}
      <p id="catalog-note" className="catalog-note" aria-live="polite">
        {count === 0 ? 'Only ISBNs, no titles.' : `${String(count)} ${count === 1 ? 'line' : 'lines'}. Where do the books go?`}
      </p>
      <footer>
        <button type="button" className="paper-word" aria-label="Put them on the cart, to your wishes" aria-disabled={count === 0} onClick={() => { add(CART) }}>
          On the cart
        </button>
        <button type="button" className="paper-word" aria-label="Put them on a shelf, as unread books" aria-disabled={count === 0} onClick={() => { if (count > 0) setIsChoosing(true) }}>
          On a shelf
        </button>
        <button type="button" className="paper-word" data-quiet aria-label="Leave it and go back to one book" onClick={() => { catalog.turnTo('find') }}>
          Leave it
        </button>
      </footer>
    </>
  )
}

const countOf = (list: IsbnListView, state: string) => list.lines.filter((line) => line.state === state).length

function RunningList({ catalog, model, list }: SideProps & { list: IsbnListView }) {
  const added = countOf(list, 'ADDED')
  const failed = countOf(list, 'FAILED')
  const latest = list.lines.findLast(({ state }) => state === 'ADDED')
  return (
    <>
      <h3>A list of new books</h3>
      <div className="catalog-count">
        <p>
          <b>{added}</b> of {list.lines.length} books are in
        </p>
        {failed > 0 && <p className="catalog-note">{failed === 1 ? '1 line waits for you.' : `${String(failed)} lines wait for you.`}</p>}
        {latest?.note && <p className="catalog-small" dir="auto">{latest.note}</p>}
      </div>
      <p className="catalog-note">{list.waitsForUndo ? 'The books wait until the slip is gone.' : 'Looking in the catalogs…'}</p>
      <footer>
        <button type="button" className="paper-word" aria-label="Stop here: no more books come" onClick={() => { model.stopList() }}>
          Stop here
        </button>
        <button type="button" className="paper-word" data-quiet aria-label="Put away the card. The books still come." onClick={() => { catalog.close(true) }}>
          Put away
        </button>
      </footer>
    </>
  )
}

function EndedList({ catalog, model, list }: SideProps & { list: IsbnListView }) {
  const failed = list.lines.filter(({ state }) => state === 'FAILED')
  const [texts, setTexts] = useState<Record<number, string>>({})
  const [added, owned, waiting] = [countOf(list, 'ADDED'), countOf(list, 'OWNED'), countOf(list, 'WAITING')]
  const books = (count: number) => (count === 1 ? '1 book is' : `${String(count)} books are`)
  const news = [`${books(added)} in.`, owned > 0 ? `${books(owned)} here already.` : '', waiting > 0 ? `${String(waiting)} still to come.` : ''].filter(Boolean).join(' ')
  const lookAgain = () => {
    playSound('pen')
    const text = failed.map((line, index) => texts[index] ?? line.text).join('\n')
    // A list without a line has nothing to look for.
    if (countLines(text) === 0) model.forgetList()
    else model.addList(text, list.rowId)
  }
  const leave = () => {
    model.forgetList()
    catalog.turnTo('find')
  }
  return (
    <>
      <h3>A list of new books</h3>
      <p className={failed.length > 0 ? 'catalog-note' : 'catalog-count'} aria-live="polite">
        {news}
      </p>
      {failed.length > 0 && (
        <ol className="catalog-failed" aria-label="Lines without a book">
          {failed.map((line, index) => (
            <li key={index}>
              <input
                type="text"
                aria-label={`Line ${String(index + 1)} without a book`}
                aria-describedby={`failed-${String(index)}`}
                autoComplete="off"
                spellCheck={false}
                dir="auto"
                value={texts[index] ?? line.text}
                onChange={(event) => {
                  setTexts({ ...texts, [index]: event.target.value })
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  lookAgain()
                }}
              />
              <span id={`failed-${String(index)}`}>{line.note}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="catalog-note" data-problem={!!list.problem} aria-live="polite">
        {list.problem?.text ?? (failed.length > 0 ? 'Correct the lines, or let them go.' : '')}
      </p>
      <footer>
        {waiting > 0 ? (
          <button type="button" className="paper-word" aria-label="Go on with the list" onClick={() => { model.continueList() }}>
            Go on
          </button>
        ) : (
          failed.length > 0 && (
            <button type="button" className="paper-word" aria-label="Look again for these lines" onClick={lookAgain}>
              Look again
            </button>
          )
        )}
        <button type="button" className="paper-word" data-quiet aria-label={failed.length + waiting > 0 ? 'Let it go: forget the rest of the list' : 'Take another one: start a new card'} onClick={leave}>
          {failed.length + waiting > 0 ? 'Let it go' : 'Take another one'}
        </button>
        <button type="button" className="paper-word" data-quiet aria-label="Put away the card" onClick={() => { catalog.close(true) }}>
          Put away
        </button>
      </footer>
    </>
  )
}
