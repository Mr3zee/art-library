import type { EntryView, OpenBookViewModel, RatingView } from 'art-library-client'
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { inkMiddle } from '../inkMiddle.ts'
import { quartersOf, ringFill, wholeOf } from '../ratingRing.ts'
import { digitOf, type RatingStamp } from './RatingStamp.ts'

const RATINGS = Array.from({ length: 10 }, (_, index) => index + 1)

/** The ring on the card, in parts of a half of its size. The thick part and the thin line have the same middle. */
const RING = { radius: 0.86, line: 0.09, fill: 0.27 }

interface RingProps {
  /** A rating in quarters. */
  rating: number
  /** `lands`: the ink comes with the stamp. `covered`: the next print takes its place then. `fades`: the user removed it. */
  change?: 'lands' | 'covered' | 'fades'
}

/**
 * Puts the middle of a ring on the middle of the ink of its number. The number stays on its printed line, and the ring
 * goes around it, as a stamp does. The browser rounds the place of a line of text, so the baseline comes from the page.
 */
function centerOnInk(ring: SVGSVGElement) {
  const cell = ring.parentElement
  const number = cell?.firstChild
  if (!cell || !(number instanceof Text)) return
  const ink = inkMiddle(number.data, '400', `"${tokens['font.typewriter']}"`)
  ring.style.translate = ''
  // An empty box without a height stands on the baseline.
  const probe = document.createElement('span')
  probe.style.cssText = 'display: inline-block; width: 0; height: 0'
  cell.insertBefore(probe, number.nextSibling)
  // The browser draws the letters on a whole pixel of the screen.
  const baseline = Math.round(probe.getBoundingClientRect().top * window.devicePixelRatio) / window.devicePixelRatio
  probe.remove()
  const range = document.createRange()
  range.selectNodeContents(number)
  const text = range.getBoundingClientRect()
  const box = ring.getBoundingClientRect()
  const size = parseFloat(getComputedStyle(cell).fontSize)
  const x = (text.left + text.right) / 2 + ink.x * size - (box.left + box.right) / 2
  const y = baseline + ink.y * size - (box.top + box.bottom) / 2
  ring.style.translate = `${String(x / size)}em ${String(y / size)}em`
}

/** The print of the stamp round a number: the same ring as on the sticker of the spine (P-083). */
function Ring({ rating, change }: RingProps) {
  const ref = useRef<SVGSVGElement>(null)
  // While the book moves, nobody sees its page. The measuring forces a layout, so it stays out of the frame that brings the page.
  const isSeen = () => !ref.current?.closest('.page[data-ready="false"]')
  useLayoutEffect(() => {
    if (ref.current && isSeen()) centerOnInk(ref.current)
  })
  useEffect(() => {
    if (ref.current && !isSeen()) centerOnInk(ref.current)
  })
  const fill = ringFill(quartersOf({ quarters: rating }), RING.radius)
  return (
    <svg className="page-ring" viewBox="-1 -1 2 2" aria-hidden data-change={change} ref={ref}>
      <circle r={RING.radius} strokeWidth={RING.line} />
      {fill && <path d={fill} strokeWidth={RING.fill} />}
    </svg>
  )
}

/**
 * The printed numbers of a line with the print of the stamp. The complete rating is in the name of the row.
 *
 * @param isShort only the stamped number
 */
export function Numbers({ rating, isShort = false }: { rating: RatingView; isShort?: boolean }) {
  const stamped = wholeOf(rating)
  return (
    <span className="page-rating" role="img" aria-label={`Rated ${rating.text} of 10`}>
      {RATINGS.filter((value) => !isShort || value === stamped).map((value) => (
        <i key={value} data-stamped={value === stamped}>
          {value}
          {value === stamped && <Ring rating={rating.quarters} />}
        </i>
      ))}
    </span>
  )
}

/** The print of a rubber stamp in the place of the date. */
export const NotFinished = () => <span className="page-unfinished">Not finished</span>

interface EntryFormProps {
  entry: EntryView
  model: OpenBookViewModel
  stamp: RatingStamp
  /** `null` for a new line. */
  onRemove: (() => void) | null
}

/** A line that the user writes: real fields without a frame, and the caret is the pen. */
export function EntryForm({ entry, model, stamp, onRemove }: EntryFormProps) {
  const id = useId()
  // A date that already has these words needs no note.
  const isUnderstood = entry.understoodDate?.toLowerCase() === entry.date.trim().toLowerCase()
  /** The date whose ink fades, after the user pressed "No date". */
  const [faded, setFaded] = useState<string | null>(null)
  // A problem takes the complete line.
  const hasDate = entry.date !== '' && !entry.dateProblem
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
          <NotFinished />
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
            {faded !== null && (
              <span
                className="page-date entry-faded"
                aria-hidden
                onAnimationEnd={() => {
                  setFaded(null)
                }}
              >
                {faded}
              </span>
            )}
          </div>
          {/* The note keeps its line, so the lines below don't jump while the user types. A long problem takes one more. */}
          <div className="entry-date-row">
            <p id={`${id}-date`} className="entry-note entry-date-note" data-problem={!!entry.dateProblem} aria-live="polite">
              {entry.dateProblem ?? (isUnderstood ? '' : entry.understoodDate ? `= ${entry.understoodDate}` : entry.date ? '' : 'a day, a month, a year, or nothing')}
            </p>
            {/* A key that erases the text does the same, so the Tab key goes past it. */}
            <button
              type="button"
              className="page-hint entry-no-date"
              tabIndex={-1}
              data-shown={hasDate}
              onClick={({ currentTarget }) => {
                setFaded(prefersReducedMotion() ? null : entry.date)
                model.typeDate('')
                currentTarget.closest('.entry')?.querySelector('input')?.focus({ preventScroll: true })
              }}
            >
              No date
            </button>
          </div>
        </>
      )}
      <Stamps rating={entry.rating} stamp={stamp} />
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

interface GrowingTextProps {
  name: string
  text: string
  describedBy: string
  isInvalid: boolean
  placeholder?: string
  onType: (text: string) => void
}

/** A field that grows with its text. */
export function GrowingText({ name, text, describedBy, isInvalid, placeholder, onType }: GrowingTextProps) {
  return (
    <div className="entry-review">
      {/* The same text without the field gives the height, and the picture of the page shows it. */}
      <span aria-hidden data-ink dir="auto">
        {text || ' '}
        {text.endsWith('\n') && ' '}
      </span>
      <textarea
        aria-label={name}
        aria-describedby={describedBy}
        aria-invalid={isInvalid}
        {...(placeholder ? { placeholder } : {})}
        dir="auto"
        rows={1}
        value={text}
        onChange={(event) => {
          onType(event.target.value)
        }}
      />
    </div>
  )
}

/** A long text of a line, with the note about its length. */
function LongText({ name, text, remaining, problem, onType }: LongTextProps) {
  const id = useId()
  return (
    <>
      <GrowingText name={name} text={text} describedBy={id} isInvalid={!!problem} placeholder="A few words" onType={onType} />
      <p id={id} className="entry-note" data-problem={!!problem} aria-live="polite">
        {problem ?? (remaining === null || remaining === undefined ? null : `Space for ${String(remaining)} more letters`)}
      </p>
    </>
  )
}

/**
 * The ten numbers as places for the stamp. The arrows to the left and to the right go from one to the next, the arrows up and
 * down turn the wheel of the stamp, and a digit stamps its number.
 */
function Stamps({ rating, stamp }: { rating: EntryView['rating']; stamp: RatingStamp }) {
  const id = useId()
  const { print, message } = useSyncExternalStore(stamp.subscribe, stamp.snapshot)
  const stamped = rating ? wholeOf(rating) : null
  const [active, setActive] = useState(stamped ?? 1)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    const turn = { ArrowUp: 1, ArrowDown: -1 }[event.key]
    const digit = digitOf(event.key)
    const focus = (value: number) => event.currentTarget.querySelectorAll('button')[value - 1]?.focus({ preventScroll: true })
    if (step) {
      const next = Math.min(10, Math.max(1, active + step))
      setActive(next)
      focus(next)
    } else if (turn) stamp.turn(turn)
    else if (digit !== null) {
      focus(digit)
      stamp.stampNumber(digit)
    } else return
    event.preventDefault()
  }
  return (
    <div className="entry-row" role="group" aria-label="Rating" aria-describedby={id}>
      <span className="entry-hint">Stamp</span>
      <span className="page-rating" onKeyDown={onKeyDown}>
        {RATINGS.map((value) => {
          const has = (quarters: number | null): quarters is number => quarters !== null && wholeOf({ quarters }) === value
          const [isShown, isOld] = [has(print.shown), has(print.old)]
          const change = print.change === 'none' ? undefined : print.change
          return (
            <button
              key={value}
              type="button"
              aria-label={`${value === stamped && rating ? rating.text : String(value)} of 10`}
              aria-pressed={value === stamped}
              tabIndex={value === active ? 0 : -1}
              data-stamped={isShown}
              // The number under a print that changes stays red.
              data-change={isShown === isOld ? undefined : isShown ? change : change === 'lands' ? 'covered' : change}
              onFocus={() => {
                setActive(value)
              }}
              onClick={() => {
                setActive(value)
                stamp.press(value)
              }}
            >
              {value}
              {isOld && has(print.old) && <Ring key={`old ${String(print.old)}`} rating={print.old} change={change === 'lands' ? 'covered' : 'fades'} />}
              {isShown && has(print.shown) && <Ring key={print.shown} rating={print.shown} {...(change ? { change } : {})} />}
            </button>
          )
        })}
      </span>
      <span id={id} hidden>
        A digit stamps a number. The up and down arrows turn the wheel of the stamp for the quarters.
      </span>
      <span className="visually-hidden" role="status">
        {message}
      </span>
    </div>
  )
}
