import type { BookView, ReadView } from 'art-library-client'
import { motion, type MotionValue } from 'motion/react'
import type { Ref } from 'react'
import { surnames, dateText } from '../book/text.ts'

const RATINGS = Array.from({ length: 10 }, (_, index) => index + 1)

/** The library card in the pocket inside the front cover. Each read is an entry on the ruled lines. */
interface LibraryCardProps {
  book: BookView
  ref: Ref<HTMLDivElement>
  /** The shift down into the pocket. */
  y: MotionValue<string>
}

export function LibraryCard({ book, ref, y }: LibraryCardProps) {
  return (
    <>
      <motion.div className="library-card" style={{ y }} ref={ref} tabIndex={0} role="group" aria-label="Library card">
        <div className="library-card-head">
          <span className="library-card-author">{surnames(book.authors)}</span>
          <span className="library-card-title">{book.title}</span>
          <span className="library-card-columns" aria-hidden>
            <span>Date read</span>
            <span>Rating</span>
          </span>
        </div>
        <ol className="library-card-reads">
          {book.reads.map((read, index) => (
            <Read key={read.id} read={read} index={index} />
          ))}
          {book.reads.length === 0 && <li className="visually-hidden">No reads yet</li>}
        </ol>
      </motion.div>
      <div className="card-pocket" aria-hidden>
        <span>Art Library</span>
      </div>
    </>
  )
}

function Read({ read, index }: { read: ReadView; index: number }) {
  return (
    <li className="read">
      <span className="read-date" style={{ rotate: `${String(((index * 7) % 5) - 2)}deg` }}>
        {dateText(read.date, 'short')}
      </span>
      {read.rating && (
        <span className="read-rating" role="img" aria-label={`Rated ${String(read.rating)} of 10`}>
          {RATINGS.map((value) => (
            <i key={value} data-stamped={value === read.rating}>
              {value}
            </i>
          ))}
        </span>
      )}
      {read.review && <p className="read-review">{read.review}</p>}
    </li>
  )
}
