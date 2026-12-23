import type { EntryView, NotesDraftView, OpenBookViewModel, RatingView } from 'art-library-client'
import { useId, useState, type KeyboardEvent } from 'react'
import { playSound } from '../../sound/player.ts'

const RATINGS = Array.from({ length: 10 }, (_, index) => index + 1)

/** The printed number that has the stamp. For 8.75, the stamp is on the 8. */
const stampedNumber = (rating: RatingView | null | undefined) => (rating ? Math.floor(rating.quarters / 4) : null)

/** The printed numbers of a line with the ring of the stamp. A rating with a quarter has its complete text in the ring. */
export function Numbers({ rating }: { rating: RatingView }) {
  const stamped = stampedNumber(rating)
  return (
    <span className="page-rating" role="img" aria-label={`Rated ${rating.text} of 10`}>
      {RATINGS.map((value) => (
        <i key={value} data-stamped={value === stamped} data-quarter={value === stamped && rating.quarters % 4 !== 0}>
          {value === stamped ? rating.text : value}
        </i>
      ))}
    </span>
  )
}

interface EntryFormProps {
  entry: EntryView
  model: OpenBookViewModel
  onStamp: (element: HTMLElement) => void
  /** `null` for a new line. */
  onRemove: (() => void) | null
}

/** A line that the user writes: real fields without a frame, and the caret is the pen. */
export function EntryForm({ entry, model, onStamp, onRemove }: EntryFormProps) {
  const id = useId()
  // A date that already has these words needs no note.
  const isUnderstood = entry.understoodDate?.toLowerCase() === entry.date.trim().toLowerCase()
  const save = () => {
    playSound('pen')
    model.saveEntry()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    const isDone = event.key === 'Enter' && (event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement)
    if (!isDone) return
    event.preventDefault()
    save()
  }
  return (
    <div className="entry" role="group" aria-label={entry.isOpinion ? 'Not finished' : onRemove ? 'Change a line' : 'New line'} onKeyDown={onKeyDown}>
      {entry.isOpinion ? (
        <div className="entry-row">
          <span className="page-printed">Not finished</span>
        </div>
      ) : (
        <>
          <div className="entry-row">
            <input
              type="text"
              className="page-date"
              aria-label="Date read"
              aria-describedby={`${id}-date`}
              aria-invalid={!!entry.dateProblem}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              value={entry.date}
              onChange={(event) => {
                model.typeDate(event.target.value)
              }}
              onBlur={() => {
                model.finishDate()
              }}
            />
          </div>
          {/* The note keeps its line, so the lines below don't jump while the user types. A long problem takes one more. */}
          <p id={`${id}-date`} className="entry-note entry-date-note" data-problem={!!entry.dateProblem} aria-live="polite">
            {entry.dateProblem ?? (isUnderstood ? '' : entry.understoodDate ? `= ${entry.understoodDate}` : entry.date ? '' : 'a day, a month, a year, or nothing')}
          </p>
        </>
      )}
      <Stamps rating={entry.rating} model={model} onStamp={onStamp} />
      <LongText
        name="Review"
        text={entry.review}
        remaining={entry.reviewRemaining}
        problem={entry.reviewProblem}
        onType={(text) => {
          model.typeReview(text)
        }}
      />
      <div className="entry-actions">
        <button type="button" className="paper-word" aria-label="Write it down and save the line" onClick={save}>
          Write it down
        </button>
        <button
          type="button"
          className="paper-word"
          data-quiet
          aria-label="Leave it and drop the changes"
          onClick={() => {
            model.cancelEntry()
          }}
        >
          Leave it
        </button>
        {onRemove && (
          <button type="button" className="paper-word" data-quiet aria-label="Cross out the line" onClick={onRemove}>
            Cross out
          </button>
        )}
      </div>
    </div>
  )
}

interface LongTextProps {
  name: string
  text: string
  /** `null` or `undefined` while there is a lot of space. */
  remaining: number | null | undefined
  problem: string | null | undefined
  onType: (text: string) => void
}

/** A field that grows with its text, on the ruled lines of the card. */
function LongText({ name, text, remaining, problem, onType }: LongTextProps) {
  const id = useId()
  return (
    <>
      <div className="entry-review">
        {/* The same text without the field gives the height, and the picture of the page shows it. */}
        <span aria-hidden data-ink dir="auto">
          {text || ' '}
          {text.endsWith('\n') && ' '}
        </span>
        <textarea
          aria-label={name}
          aria-describedby={id}
          aria-invalid={!!problem}
          placeholder="A few words"
          dir="auto"
          rows={1}
          value={text}
          onChange={(event) => {
            onType(event.target.value)
          }}
        />
      </div>
      <p id={id} className="entry-note" data-problem={!!problem} aria-live="polite">
        {problem ?? (remaining === null || remaining === undefined ? null : `Space for ${String(remaining)} more letters`)}
      </p>
    </>
  )
}

interface NoteFormProps {
  draft: NotesDraftView
  model: OpenBookViewModel
  /** `null` when the book has no saved note. */
  onRemove: (() => void) | null
}

/** The private note that the user writes. It has the look of a line, without a date and a stamp. */
export function NoteForm({ draft, model, onRemove }: NoteFormProps) {
  const save = () => {
    playSound('pen')
    model.saveNotes()
  }
  return (
    <div
      className="entry"
      data-note
      role="group"
      aria-label="Private note"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        save()
      }}
    >
      <div className="entry-row">
        <span className="page-printed">{PRIVATE_WORDS}</span>
      </div>
      <LongText
        name="Private note"
        text={draft.text}
        remaining={draft.remaining}
        problem={draft.problem}
        onType={(text) => {
          model.typeNotes(text)
        }}
      />
      <div className="entry-actions">
        <button type="button" className="paper-word" aria-label="Write it down and save the private note" onClick={save}>
          Write it down
        </button>
        <button
          type="button"
          className="paper-word"
          data-quiet
          aria-label="Leave it and drop the changes of the private note"
          onClick={() => {
            model.cancelNotes()
          }}
        >
          Leave it
        </button>
        {onRemove && (
          <button type="button" className="paper-word" data-quiet aria-label="Cross out the private note" onClick={onRemove}>
            Cross out
          </button>
        )}
      </div>
    </div>
  )
}

/** The printed words of the private note. */
export const PRIVATE_WORDS = 'Only you see this'

/** The ten numbers as places for the stamp. The arrow keys go from one to the next, and a digit stamps its number. */
function Stamps({ rating, model, onStamp }: { rating: EntryView['rating']; model: OpenBookViewModel; onStamp: (element: HTMLElement) => void }) {
  const stamped = stampedNumber(rating)
  const [active, setActive] = useState(stamped ?? 1)
  /** The number that the user stamped last. Its ink lands together with the stamp. */
  const [landing, setLanding] = useState<number | null>(null)
  const press = (value: number, element: HTMLElement | null) => {
    setActive(value)
    if (value === stamped) {
      setLanding(null)
      playSound('paper')
      model.stampRating(null)
      return
    }
    setLanding(value)
    model.stampRating(value * 4)
    if (element) onStamp(element)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
    const digit = /^\d$/.test(event.key) ? Number(event.key) || 10 : null
    const buttonOf = (value: number) => event.currentTarget.querySelectorAll('button')[value - 1] ?? null
    if (step) {
      const next = Math.min(10, Math.max(1, active + step))
      setActive(next)
      buttonOf(next)?.focus({ preventScroll: true })
    } else if (digit !== null) {
      buttonOf(digit)?.focus({ preventScroll: true })
      if (digit !== stamped) press(digit, buttonOf(digit))
    } else return
    event.preventDefault()
  }
  return (
    <div className="entry-row" role="group" aria-label="Rating">
      <span className="entry-hint">Stamp</span>
      <span className="page-rating" onKeyDown={onKeyDown}>
        {RATINGS.map((value) => (
          <button
            key={value}
            type="button"
            aria-label={`${value === stamped && rating ? rating.text : String(value)} of 10`}
            aria-pressed={value === stamped}
            tabIndex={value === active ? 0 : -1}
            data-stamped={value === stamped}
            data-quarter={value === stamped && !!rating && rating.quarters % 4 !== 0}
            data-landing={value === landing}
            onFocus={() => {
              setActive(value)
            }}
            onClick={(event) => {
              press(value, event.currentTarget)
            }}
          >
            {value === stamped && rating ? rating.text : value}
          </button>
        ))}
      </span>
    </div>
  )
}
