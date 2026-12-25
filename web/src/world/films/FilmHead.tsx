import type { BookView } from 'art-library-client'
import type { ReactNode } from 'react'
import { t } from '../../texts/texts.ts'
import { COPIES } from './copies.ts'

interface FilmHeadProps {
  film: BookView
  children: ReactNode
  /** Opens the index card of the film. Only a record that the reader wrote by hand has it, and the head of another film is plain print. */
  onCorrect?: () => void
}

/** The printed head of the inspection card: the facts of the film in their boxes. */
export function FilmHead({ film, children, onCorrect }: FilmHeadProps) {
  const { title, authors, year, runtimeMinutes } = film
  const box = (name: string, value: string | null, isWide = false) => (
    <div className="film-box" data-wide={isWide}>
      <small>{name}</small>
      <span dir="auto" data-clip title={value ?? undefined} data-unknown={value === null}>{value ?? t('film.card.unknown')}</span>
    </div>
  )
  return (
    <header className="film-head">
      <h2>{t('film.card.head')}</h2>
      {onCorrect && <button type="button" className="film-correct" onClick={onCorrect}>{t('catalog.correct')}</button>}
      {/* A press on the print does the same as the word above it. */}
      <div {...(onCorrect ? { className: 'film-print', onClick: onCorrect } : {})}>
      {box(t('film.card.title'), title, true)}
      <div className="film-boxes">
        {box(t('film.card.director'), authors.join(', ') || null, true)}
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
