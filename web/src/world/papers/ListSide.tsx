import { getCartRowId, type IsbnListView } from 'art-library-client'
import { useState } from 'react'
import { playSound } from '../../sound/player.ts'
import { CardHead, Tick, type SideProps } from './FindSide.tsx'
import { countLines } from './pile.ts'

const CART = getCartRowId()
/** The lines without a book on one card. The other ones are on the next cards. */
const PER_CARD = 3

/** The empty card for a list of ISBNs. */
export function NewList({ catalog, model, letters, text }: SideProps & { text: string }) {
  const count = countLines(text)
  return (
    <>
      <CardHead letters={letters}>A list of new books</CardHead>
      <textarea
        data-first
        className="catalog-lines"
        aria-label="ISBNs, one on each line"
        aria-describedby="list-note"
        placeholder="One ISBN on each line"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          model.typeList(event.target.value)
        }}
      />
      <p id="list-note" className="card-note" data-lines="1" aria-live="polite">
        {count === 0 ? 'Only ISBNs, no titles.' : `${String(count)} ${count === 1 ? 'line' : 'lines'}. Where do the books go?`}
      </p>
      <div className="card-row">
        <Tick label="On the cart, with your wishes" isOff={count === 0} onTick={() => { catalog.startList(CART) }}>
          On the cart
        </Tick>
        <Tick label="On a shelf, as unread books" isOff={count === 0} onTick={() => { catalog.turn(true) }}>
          On a shelf
        </Tick>
      </div>
    </>
  )
}

const countOf = (list: IsbnListView, state: string) => list.lines.filter((line) => line.state === state).length

/** The other side of the list: how many books are in, and the lines without a book. */
export function ListWork({ list, ...props }: SideProps & { list: IsbnListView }) {
  return list.isRunning ? <RunningList {...props} list={list} /> : <EndedList {...props} list={list} />
}

function RunningList({ model, letters, list }: SideProps & { list: IsbnListView }) {
  const added = countOf(list, 'ADDED')
  const failed = countOf(list, 'FAILED')
  const latest = list.lines.findLast(({ state }) => state === 'ADDED')
  return (
    <>
      <CardHead letters={letters}>A list of new books</CardHead>
      <div className="catalog-count">
        <p>
          <b>{added}</b> of {list.lines.length} books are in
        </p>
        <p className="card-line" dir="auto">{latest?.note}</p>
        <p className="card-note" data-lines="1">{failed === 0 ? '' : failed === 1 ? '1 line waits for you.' : `${String(failed)} lines wait for you.`}</p>
      </div>
      <p className="card-note" data-lines="1">{list.waitsForUndo ? 'The books wait until the slip is gone.' : 'Looking in the catalogs…'}</p>
      <div className="card-row">
        <button type="button" className="paper-word" aria-label="Stop here: no more books come" onClick={() => { model.stopList() }}>
          Stop here
        </button>
      </div>
    </>
  )
}

function EndedList({ catalog, model, letters, list }: SideProps & { list: IsbnListView }) {
  const failed = list.lines.flatMap((line, index) => (line.state === 'FAILED' ? [{ line, index }] : []))
  const [wanted, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(failed.length / PER_CARD))
  const page = Math.min(wanted, pages - 1)
  const [added, owned, twice, waiting] = [countOf(list, 'ADDED'), countOf(list, 'OWNED'), countOf(list, 'TWICE'), countOf(list, 'WAITING')]
  const books = (count: number) => (count === 1 ? '1 book is' : `${String(count)} books are`)
  const news = [
    `${books(added)} in.`,
    owned > 0 ? `${books(owned)} here already.` : '',
    twice > 0 ? `${String(twice)} ${twice === 1 ? 'is' : 'are'} on the list twice.` : '',
    waiting > 0 ? `${String(waiting)} still to come.` : '',
  ].filter(Boolean).join(' ')
  const lookAgain = () => {
    playSound('pen')
    model.lookAgain()
  }
  const rest = failed.length + waiting
  return (
    <>
      <CardHead letters={letters}>A list of new books</CardHead>
      <p className="card-note" data-lines={failed.length > 0 ? 1 : 3} data-problem={!!list.problem} aria-live="polite">
        {list.problem ? list.problem.text : news}
      </p>
      {failed.length > 0 && (
        <ol className="catalog-failed" aria-label="Lines without a book" key={page}>
          {failed.slice(page * PER_CARD, (page + 1) * PER_CARD).map(({ line, index }) => (
            <li key={index}>
              <input
                type="text"
                aria-label={`Line ${String(index + 1)} without a book`}
                aria-describedby={`failed-${String(index)}`}
                autoComplete="off"
                spellCheck={false}
                dir="auto"
                value={line.correction ?? line.text}
                onChange={(event) => {
                  model.correctLine(index, event.target.value)
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  lookAgain()
                }}
              />
              <button type="button" className="paper-word" aria-label={`Write the card by hand for line ${String(index + 1)}`} onClick={() => { model.writeLineByHand(index); catalog.turnTo('hand') }}>
                By hand
              </button>
              <span id={`failed-${String(index)}`}>{line.note?.split('. ')[0]?.replace(/\.?$/, '.')}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="card-row">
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
        {pages > 1 && (
          <button type="button" className="paper-word" aria-label={`Next card, ${String(page + 1)} of ${String(pages)}`} onClick={() => { playSound('paper'); setPage((page + 1) % pages) }}>
            {`Next card ${String(page + 1)}/${String(pages)}`}
          </button>
        )}
        <button
          type="button"
          className="paper-word"
          data-quiet
          aria-label={rest > 0 ? 'Tear it up: forget the rest of the list' : 'Another list'}
          onClick={() => {
            playSound('paper')
            model.forgetList()
          }}
        >
          {rest > 0 ? 'Tear it up' : 'Another list'}
        </button>
      </div>
    </>
  )
}
