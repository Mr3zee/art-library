import type { RefObject } from 'react'
import { t } from '../../texts/texts.ts'
import { dateText } from '../books/text.ts'
import { useCardWords } from './cardKind.ts'
import { StillCrossedLine } from './CrossedLine.tsx'
import { NotFinished, Numbers } from './EntryForm.tsx'
import { moreWords, type useWholeLines } from './useWholeLines.ts'
import type { Writing } from './writing.ts'

interface StillLinesProps {
  lines: readonly Writing[]
  list: RefObject<HTMLOListElement | null>
  /** The crossed-out line that shows its complete text. */
  openLine: string | null
  onToggle: (id: string) => void
  folded: ReadonlySet<string>
  onUnfold: () => void
  long: ReturnType<typeof useWholeLines>
  hasShortRating?: boolean
}

/** The lines on a card that nobody can change. */
export function StillLines({ lines, list, openLine, onToggle, folded, onUnfold, long, hasShortRating = false }: StillLinesProps) {
  const words = useCardWords()
  return (
    <>
      <div className="page-columns" aria-hidden>
        <span>{words.date()}</span>
        <span>{t('card.rating')}</span>
      </div>
      <div className="page-lines">
        <ol ref={list} data-rules data-clip aria-label={words.lines()}>
          {folded.size > 0 && (
            <li className="crossed-fold">
              <button type="button" className="page-free" aria-label={t('book.crossed.fold.spoken', { count: folded.size })} onClick={onUnfold}>
                {t('book.crossed.fold', { count: folded.size })}
              </button>
            </li>
          )}
          {lines.map((line) => line.isCrossed ? (
            <StillCrossedLine key={line.id} read={line} isOpen={openLine === line.id} isHidden={folded.has(line.id)} onToggle={() => { onToggle(line.id) }} />
          ) : (
            <li key={line.id}>
              <div className="page-line">
                {line.kind === 'opinion' ? <NotFinished /> : line.date ? <span className="page-date">{dateText(line.date, 'short')}</span> : <span className="page-undated">{t('card.undated')}</span>}
                {line.venue && <span className="page-venue">{line.venue}</span>}
                {line.rating && <Numbers rating={line.rating} isShort={hasShortRating} />}
                {line.text && <p dir="auto">{line.text}</p>}
              </div>
            </li>
          ))}
          {lines.length === 0 && <li className="visually-hidden">{words.noLines()}</li>}
        </ol>
      </div>
      <div className="page-foot">
        {(long.isAbove || long.isBelow) && (
          <button type="button" className="page-foot-words" onClick={long.goOn}>
            {moreWords(long)}
          </button>
        )}
      </div>
    </>
  )
}
