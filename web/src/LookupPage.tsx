import type { SubmitEvent } from 'react'
import { createLookupViewModel } from 'art-library-client'
import { useViewModel } from './useViewModel'

export function LookupPage() {
  const [view, model] = useViewModel(createLookupViewModel)

  function submit(event: SubmitEvent) {
    event.preventDefault()
    model.submit()
  }

  return (
    <main>
      <h1>Art Library</h1>
      <form onSubmit={submit}>
        <label>
          ISBN{' '}
          <input
            value={view.text}
            onChange={(event) => {
              model.changeText(event.target.value)
            }}
            aria-describedby="isbn-hint"
          />
        </label>{' '}
        <button type="submit" disabled={!view.canSubmit}>
          Look up
        </button>
        <p id="isbn-hint">{view.isbn13 ? `ISBN-13: ${view.isbn13}` : view.isbnError}</p>
      </form>
      <section aria-live="polite">
        {view.isLoading && <p>Looking up…</p>}
        {view.failure && <p role="alert">{view.failure}</p>}
        {view.book && (
          <dl>
            <dt>Title</dt>
            <dd>{view.book.title}</dd>
            <dt>Authors</dt>
            <dd>{view.book.authors.join(', ')}</dd>
            <dt>ISBN-13</dt>
            <dd>{view.book.isbn13}</dd>
          </dl>
        )}
      </section>
    </main>
  )
}
