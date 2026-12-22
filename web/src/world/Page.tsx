import type { BookView } from 'art-library-client'
import { useEffect, useRef, type CSSProperties } from 'react'
import { dateText, formatName, statusName, surnames } from '../book/text.ts'
import type { Spread } from './books/PulledBook.ts'
import './page.css'

const RATINGS = Array.from({ length: 10 }, (_, index) => index + 1)

/** The text of the open book. It is a layer of real elements over the pages of the 3D scene. */
export function Page({ book, spread, isReading, onClose }: { book: BookView; spread: Spread; isReading: boolean; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (isReading) card.current?.focus({ preventScroll: true })
  }, [isReading])
  const { left, top, width, height, scale } = spread
  return (
    <div
      className="page"
      role="dialog"
      aria-modal
      aria-label={book.title}
      data-scale
      data-ready={isReading}
      inert={!isReading}
      style={{ left, top, width: width * 2, height, '--mm': `${String(scale)}px` } as CSSProperties}
    >
      <div className="page-left">
        <div className="page-card" ref={card} tabIndex={0} role="group" aria-label="Library card">
          <header>
            <span className="page-card-author">{surnames(book.authors)}</span>
            <span className="page-card-title">{book.title}</span>
          </header>
          <ol>
            {book.reads.map((read) => (
              <li key={read.id}>
                <span className="page-date">{dateText(read.date, 'short')}</span>
                {read.rating && (
                  <span className="page-rating" role="img" aria-label={`Rated ${String(read.rating)} of 10`}>
                    {RATINGS.map((value) => (
                      <i key={value} data-stamped={value === read.rating}>
                        {value}
                      </i>
                    ))}
                  </span>
                )}
                {read.review && <p>{read.review}</p>}
              </li>
            ))}
            {book.reads.length === 0 && <li className="page-none">No reads yet</li>}
          </ol>
        </div>
      </div>
      <div className="page-right">
        <header>
          <p className="page-authors">{book.authors.join(', ')}</p>
          <h2 dir="auto">{book.title}</h2>
          {book.subtitle && <p>{book.subtitle}</p>}
        </header>
        <footer>
          {book.ribbon && <p className="page-status">{statusName(book.ribbon)}</p>}
          {book.format && <p>{formatName(book.format)}</p>}
          {book.publisher && <p>{book.publisher}</p>}
          <p>{[book.publishDate && dateText(book.publishDate), book.pageCount && `${String(book.pageCount)} pages`].filter(Boolean).join(' · ')}</p>
          {book.isPlaceholder && <p>The catalog has no data about this book.</p>}
        </footer>
        <button type="button" onClick={onClose}>
          Put back
        </button>
      </div>
    </div>
  )
}
