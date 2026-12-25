import type { BookView } from 'art-library-client'
import type { ReactNode } from 'react'
import { t } from '../../texts/texts.ts'
import { COPIES } from './copies.ts'

/** A longer title and longer names take two lines of small letters beside the label. */
const LONG = { title: 26, names: 16 }

interface FilmHeadProps {
  film: BookView
  children: ReactNode
  /** Opens the index card of the film. Only a record that the reader wrote by hand has it, and the head of another film is plain print. */
  onCorrect?: () => void
  /** The label for friends lies on the right part of the head, so the words end before it. */
  hasLabel?: boolean
}

/** The printed head of the inspection card: the facts of the film in their boxes. */
export function FilmHead({ film, children, onCorrect, hasLabel = false }: FilmHeadProps) {
  const { title, authors, year, runtimeMinutes } = film
  const directors = authors.join(', ')
  const box = (name: string, value: string | null, isWide = false, isLong = false) => (
    <div className="film-box" data-wide={isWide}>
      <small>{name}</small>
      <span dir="auto" data-clip data-long={isLong} title={value ?? undefined} data-unknown={value === null}>{value ?? t('film.card.unknown')}</span>
    </div>
  )
  return (
    <header className="film-head" data-label={hasLabel}>
      <h2>{t('film.card.head')}</h2>
      {onCorrect && <button type="button" className="film-correct" onClick={onCorrect}>{t('catalog.correct')}</button>}
      {/* A press on the print does the same as the word above it. */}
      <div className="film-print" {...(onCorrect ? { 'data-press': true, onClick: onCorrect } : {})}>
      {box(t('film.card.title'), title, true, hasLabel && title.length > LONG.title)}
      <div className="film-boxes">
        {box(t('film.card.director'), directors || null, true, hasLabel && directors.length > LONG.names)}
        {box(t('film.card.year'), year ? String(year) : null)}
        {box(t('film.card.minutes'), runtimeMinutes ? String(runtimeMinutes) : null)}
      </div>
      </div>
      {children}
    </header>
  )
}

interface CopyStampsProps {
  media: readonly string[]
  /** `null` for a card that nobody can change. It shows only the copies that the user has. */
  onStamp: ((medium: string, isOwned: boolean, element: HTMLElement) => void) | null
}

/** The row for the copies: pale printed words, and the stamps of the user on the ones that they own. */
export function CopyStamps({ media, onStamp }: CopyStampsProps) {
  return (
    <div className="film-copies" role="group" aria-label={t('film.copies.spoken')}>
      {COPIES.filter(([value]) => onStamp || media.includes(value)).map(([value, name]) => {
        const isOwned = media.includes(value)
        return onStamp ? (
          <button key={value} type="button" className="film-stamp" aria-pressed={isOwned} data-set={isOwned} onClick={({ currentTarget }) => { onStamp(value, !isOwned, currentTarget) }}>
            {name()}
          </button>
        ) : (
          <span key={value} className="film-stamp" data-set>{name()}</span>
        )
      })}
    </div>
  )
}
