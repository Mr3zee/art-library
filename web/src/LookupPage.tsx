import { type SubmitEvent, useRef, useState } from 'react'
import { type Book, lookupBook, validateIsbn } from 'art-library-client'

type Lookup =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'found'; book: Book }
  | { state: 'failed'; message: string }

export function LookupPage() {
  const [text, setText] = useState('')
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' })
  const latestRequest = useRef(0)
  const { isbn13, error } = validateIsbn(text)

  function changeText(value: string) {
    latestRequest.current++
    setText(value)
    setLookup({ state: 'idle' })
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    if (!isbn13) return
    const request = ++latestRequest.current
    setLookup({ state: 'loading' })
    let result: Lookup
    try {
      result = { state: 'found', book: await lookupBook(isbn13) }
    } catch (e) {
      result = { state: 'failed', message: e instanceof Error ? e.message : String(e) }
    }
    if (request === latestRequest.current) setLookup(result)
  }

  return (
    <main>
      <h1>Art Library</h1>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          ISBN{' '}
          <input
            value={text}
            onChange={(event) => {
              changeText(event.target.value)
            }}
            aria-describedby="isbn-hint"
          />
        </label>{' '}
        <button type="submit" disabled={!isbn13 || lookup.state === 'loading'}>
          Look up
        </button>
        <p id="isbn-hint">{isbn13 ? `ISBN-13: ${isbn13}` : error}</p>
      </form>
      <section aria-live="polite">
        {lookup.state === 'loading' && <p>Looking up…</p>}
        {lookup.state === 'failed' && <p role="alert">{lookup.message}</p>}
        {lookup.state === 'found' && (
          <dl>
            <dt>Title</dt>
            <dd>{lookup.book.title}</dd>
            <dt>Authors</dt>
            <dd>{lookup.book.authors.join(', ')}</dd>
            <dt>ISBN-13</dt>
            <dd>{lookup.book.isbn13}</dd>
          </dl>
        )}
      </section>
    </main>
  )
}
