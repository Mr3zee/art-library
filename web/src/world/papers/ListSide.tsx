import type { DeliveryView, DeliveryViewModel } from 'art-library-client'
import { say, t } from '../../texts/texts.ts'
import { CardHead, Tick } from './FindSide.tsx'
import { sumOf } from './listWork.ts'
import { countLines } from './pile.ts'

/** The letters of the drawer, for the head of the card. */
interface Letters {
  letters: string
}

/** The empty card for a list of ISBNs. */
export function NewList({ letters, text, onType, onOrder }: Letters & { text: string; onType: (text: string) => void; onOrder: () => void }) {
  const count = countLines(text)
  return (
    <>
      <CardHead letters={letters}>{t('list.title')}</CardHead>
      <textarea
        data-first
        className="catalog-lines"
        aria-label={t('list.lines.spoken')}
        aria-describedby="list-note"
        placeholder={t('list.lines')}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          onType(event.target.value)
        }}
      />
      <p id="list-note" className="card-note" data-lines="1" aria-live="polite">
        {count === 0 ? t('list.only-isbn') : t('list.count', { count })}
      </p>
      <div className="card-row">
        <Tick label={t('list.order')} isOff={count === 0} onTick={onOrder}>
          {t('list.order')}
        </Tick>
      </div>
    </>
  )
}

/** The card of a list while the app looks for its books. */
export function RunningList({ letters, searches, onStop }: Letters & { searches: DeliveryView['searches']; onStop: () => void }) {
  const { done, total } = sumOf(searches)
  return (
    <>
      <CardHead letters={letters}>{t('list.title')}</CardHead>
      <div className="catalog-count">
        <p>{t('list.progress', { done: String(done), total: String(total) })}</p>
      </div>
      <p className="card-note" data-lines="1">{t('list.looking')}</p>
      <div className="card-row">
        <button type="button" className="paper-word" aria-label={t('list.stop.spoken')} onClick={onStop}>
          {t('list.stop')}
        </button>
      </div>
    </>
  )
}

/** The server didn't get the list, or the search stopped. */
export function ListProblem({ letters, view, model }: Letters & { view: DeliveryView; model: DeliveryViewModel }) {
  const { unsent, searchProblem } = view
  const problem = unsent?.problem ?? searchProblem
  return (
    <>
      <CardHead letters={letters}>{t('list.title')}</CardHead>
      <p className="card-note" data-lines="3" data-problem aria-live="polite">{say(problem?.message)}</p>
      <div className="card-row">
        <button type="button" className="paper-word" onClick={() => { if (unsent) model.sendAgain(); else model.searchAgain() }}>
          {t('list.again')}
        </button>
        {unsent && (
          <button type="button" className="paper-word" data-quiet aria-label={t('list.forget.spoken')} onClick={() => { model.forgetUnsent() }}>
            {t('list.forget')}
          </button>
        )}
      </div>
    </>
  )
}
