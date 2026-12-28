import { useEffect, useLayoutEffect, useRef, useState, type AnimationEvent, type MouseEvent, type Ref } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { useLatest } from '../../useLatest.ts'
import { t } from '../../texts/texts.ts'
import { dateText } from '../books/text.ts'
import { useCardWords } from './cardKind.ts'
import { NotFinished, Numbers } from './EntryForm.tsx'
import { holdStill } from './holdStill.ts'
import type { Line } from './lines.ts'
import { PenStrokes } from './PenStrokes.tsx'
import type { Rubbing } from './useRubbing.ts'
import { describeWriting, type Writing } from './writing.ts'

export interface CrossedLineProps {
  line: Line<Writing>
  /** The line shows its complete text and the two ways: back, or away for good. */
  isOpen: boolean
  /** The user pressed "Rub it out" once. */
  isArmed: boolean
  isHidden?: boolean
  rubbing: Rubbing
  onToggle: () => void
  onWriteAgain: () => void
  onRubOut: () => void
  /** The line stays, after the first press. */
  onLeave: () => void
  /** The line is gone from the book, and it goes away from the paper now. */
  onLeaving: () => void
  /** The pen struck the line through, so it can close to one row. */
  onCrossed: () => void
  /** The place of the line is closed. */
  onGone: () => void
}

/**
 * A line that the user crossed out (P-125). It is one row high, faded, and struck through. A press opens it. The first press on "Rub it out" takes only
 * the ink of the first words away and tells what the second one does.
 */
export function CrossedLine({ line: { key, read, state }, isOpen: isChosen, isArmed: isAsking, isHidden = false, rubbing, onToggle, onWriteAgain, onRubOut, onLeave, onLeaving, onCrossed, onGone }: CrossedLineProps) {
  const words = useCardWords()
  const root = useRef<HTMLLIElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const ways = useRef<HTMLDivElement>(null)
  /** The second press sent the line to the rubber. Without it, another device removed the line. */
  const isRubbedOut = useRef(false)
  const isLeaving = state === 'leaving'
  // The text and the words of the two ways stay as they are until the rubber takes them.
  const [isOpen, setIsOpen] = useState(isChosen)
  if (!isLeaving && isOpen !== isChosen) setIsOpen(isChosen)
  const [isArmed, setIsArmed] = useState(isAsking)
  if (!isLeaving && isArmed !== isAsking) setIsArmed(isAsking)
  useEffect(() => {
    if (!isArmed) return
    const first = ink.current?.querySelector<HTMLElement>('[data-first]')
    if (!first) return
    rubbing.start(first)
    return () => {
      // The second press goes on with the faint ink.
      if (isRubbedOut.current) return
      rubbing.leave()
      first.style.opacity = ''
    }
  }, [isArmed, rubbing])
  const latest = useLatest({ onLeaving })
  useEffect(() => {
    if (isLeaving) latest.onLeaving()
  }, [isLeaving, latest])
  useEffect(() => {
    const [item, text] = [root.current, ink.current]
    if (!isLeaving || !item || !text) return
    const close = () => {
      item.dataset['closing'] = ''
    }
    const inks = ways.current ? [text, ways.current] : [text]
    if (isRubbedOut.current) rubbing.finish(inks, close)
    else close()
    return () => {
      // The server refused it, so the line is there again.
      if (item.dataset['closing'] === undefined) rubbing.leave()
      isRubbedOut.current = false
      delete item.dataset['closing']
      for (const each of inks) delete each.dataset['rubbed']
      const first = text.querySelector<HTMLElement>('[data-first]')
      if (first) first.style.opacity = ''
    }
  }, [isLeaving, rubbing])

  const isFull = isOpen || state === 'crossing'
  // The paper opens and closes the space of the text.
  const height = useRef<number | null>(null)
  useLayoutEffect(() => {
    const place = ink.current?.closest<HTMLElement>('.crossed-place')
    if (!place) return
    const before = height.current
    const now = place.offsetHeight
    height.current = now
    if (before === null || before === now || prefersReducedMotion()) return
    holdStill(place, place.animate([{ height: `${String(before)}px` }, { height: `${String(now)}px` }], { duration: tokens['motion.write'], easing: 'ease-in-out' }))
  }, [isFull, isOpen])
  const isOff = read.isSaving || isLeaving
  /** The second click of a double click isn't the second press. */
  const isRepeated = ({ detail }: MouseEvent) => detail > 1
  return (
    <li
      ref={root}
      className="crossed"
      data-key={key}
      data-read={read.id}
      data-crossed
      data-state={state}
      data-open={isFull}
      data-armed={isArmed}
      data-wet={read.isSaving}
      data-folded={isHidden}
      aria-hidden={isLeaving || isHidden}
      inert={isLeaving || isHidden}
      onAnimationEnd={({ animationName }: AnimationEvent) => {
        if (animationName === 'line-closes') onGone()
        else if (animationName === 'stroke' && state === 'crossing') onCrossed()
      }}
    >
      <div className="crossed-place">
        <div className="page-line">
          <button
            type="button"
            className="page-line-edit"
            aria-label={t('card.crossed.line.spoken', { line: describeWriting(read, words) })}
            aria-expanded={isOpen}
            aria-disabled={read.isSaving}
            onClick={isOff ? undefined : onToggle}
          />
          <CrossedInk ref={ink} read={read} isFull={isFull} isShort={state !== 'crossing'} />
        </div>
        {isOpen && (
          <div ref={ways} className="entry-actions crossed-actions">
            <button
              type="button"
              className="paper-word"
              data-quiet={isArmed}
              aria-label={isArmed ? t('card.crossed.leave.spoken') : t('card.crossed.write-again.spoken')}
              onClick={() => {
                if (isArmed) onLeave()
                else {
                  playSound('pen')
                  onWriteAgain()
                }
              }}
            >
              {isArmed ? t('card.crossed.leave') : t('card.crossed.write-again')}
            </button>
            <button
              type="button"
              className="paper-word"
              data-quiet={!isArmed}
              aria-label={isArmed ? t('card.crossed.rub-all.spoken') : t('card.crossed.rub-out.spoken')}
              onClick={(event) => {
                if (isArmed && isRepeated(event)) return
                if (isArmed) isRubbedOut.current = true
                onRubOut()
              }}
            >
              {isArmed ? t('card.crossed.rub-all') : t('card.crossed.rub-out')}
            </button>
          </div>
        )}
      </div>
    </li>
  )
}

interface CrossedInkProps {
  ref?: Ref<HTMLDivElement>
  read: Writing
  /** The complete text, and not only its start. */
  isFull: boolean
  /** The rating has no circles. */
  isShort: boolean
}

function CrossedInk({ ref, read: { kind, date, venue, rating, text }, isFull, isShort }: CrossedInkProps) {
  const words = kind === 'note' && text ? /^\S{1,18}/.exec(text)?.[0] : null
  const review = text && (words ? <><span data-first>{words}</span>{text.slice(words.length)}</> : text)
  return (
    <div ref={ref} className="crossed-ink" data-kind={kind}>
      {kind === 'opinion' ? (
        <span data-first>
          <NotFinished />
        </span>
      ) : (
        kind === 'read' && (
          <span className={date ? 'page-date' : 'page-undated'} data-first>
            {date ? dateText(date, 'short') : t('card.crossed.undated')}
          </span>
        )
      )}
      {venue && <span className="page-venue">{venue}</span>}
      {!isFull && (
        <span className="crossed-start" dir="auto" data-clip>
          {review}
        </span>
      )}
      {rating && <Numbers rating={rating} isShort={isShort} />}
      {isFull && review && <p dir="auto">{review}</p>}
      <PenStrokes />
    </div>
  )
}

interface StillCrossedLineProps {
  read: Writing
  isOpen: boolean
  isHidden?: boolean
  onToggle: () => void
}

/** A crossed-out line in a book that nobody can change (P-124). A press shows its complete text, and nothing else. */
export function StillCrossedLine({ read, isOpen, isHidden = false, onToggle }: StillCrossedLineProps) {
  const words = useCardWords()
  return (
    <li className="crossed" data-crossed data-state="still" data-open={isOpen} data-folded={isHidden} aria-hidden={isHidden} inert={isHidden}>
      <div className="crossed-place">
        <div className="page-line">
          <button type="button" className="page-line-edit" aria-label={t('crate.crossed.line.spoken', { line: describeWriting(read, words) })} aria-expanded={isOpen} onClick={onToggle} />
          <CrossedInk read={read} isFull={isOpen} isShort />
        </div>
      </div>
    </li>
  )
}
