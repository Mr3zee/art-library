import type { RecordCatalogViewModel, SeasonEntryView } from 'art-library-client'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'

interface SeasonLinesProps {
  seasons: readonly SeasonEntryView[]
  model: RecordCatalogViewModel
  isSaving: boolean
  noteId: string
  onKeyDown: (event: KeyboardEvent) => void
}

const numberIn = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : null)

/** The other side of the card of a series: one line for each season, and the words that add seasons above them. */
export function SeasonLines({ seasons, model, isSaving, noteId, onKeyDown }: SeasonLinesProps) {
  const list = useRef<HTMLOListElement>(null)
  /** The reader writes many seasons at once. */
  const [many, setMany] = useState<{ count: string; episodes: string } | null>(null)
  const { length } = seasons
  const before = useRef(length)
  // A new season is below the other ones.
  useEffect(() => {
    if (length > before.current) list.current?.scrollTo({ top: list.current.scrollHeight })
    before.current = length
  }, [length])
  const count = numberIn(many?.count ?? '')
  const fill = () => {
    if (many === null || count === null || count === 0) return
    playSound('pen')
    model.fillSeasons(count, numberIn(many.episodes))
    setMany(null)
  }
  const add = (action: () => void) => () => {
    if (isSaving) return
    playSound('pen')
    action()
  }
  return (
    <div className="film-seasons" onKeyDown={onKeyDown}>
      {many ? (
        <div
          className="film-season-words"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return
            if (event.key === 'Enter' && !(event.target instanceof HTMLInputElement)) return
            // The card stays as it is: only this line is done.
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Enter') fill()
            else setMany(null)
          }}
        >
          {([['count', t('films.season.many.count'), t('films.season.many.count.spoken')], ['episodes', t('films.season.many.episodes'), t('films.season.many.episodes.spoken')]] as const).map(([field, name, spoken], index) => (
            <label key={field}>
              <span>{name}</span>
              <input type="text" inputMode="numeric" autoComplete="off" aria-label={spoken} autoFocus={index === 0} value={many[field]} onChange={({ target }) => { setMany({ ...many, [field]: target.value }) }} />
            </label>
          ))}
          <button type="button" className="paper-word" onClick={fill}>{t('films.season.many.fill')}</button>
        </div>
      ) : (
        <div className="film-season-words">
          <button type="button" className="paper-word" data-first aria-disabled={isSaving} onClick={add(() => { model.addSeason() })}>{t('films.season.add')}</button>
          <button type="button" className="paper-word" aria-disabled={isSaving} onClick={add(() => { model.addSpecials() })}>{t('films.season.specials')}</button>
          <button type="button" className="paper-word" aria-disabled={isSaving} onClick={() => { if (!isSaving) setMany({ count: '', episodes: '' }) }}>{t('films.season.many')}</button>
        </div>
      )}
      <ol ref={list} aria-label={t('films.season.title')}>
        {seasons.map((season) => (
          <SeasonLine key={season.id} season={season} model={model} isSaving={isSaving} noteId={noteId} />
        ))}
      </ol>
    </div>
  )
}

/** The name of a field for a screen reader, and its print on the card. */
const FIELDS = {
  NUMBER: { spoken: () => t('films.season.number.spoken'), print: null },
  NAME: { spoken: () => t('films.season.name'), print: null },
  EPISODES: { spoken: () => t('films.season.episodes.spoken'), print: () => t('films.season.episodes') },
  YEAR: { spoken: () => t('films.season.year'), print: () => t('films.season.year') },
} as const

function SeasonLine({ season: { id, fields }, model, isSaving, noteId }: Pick<SeasonLinesProps, 'model' | 'isSaving' | 'noteId'> & { season: SeasonEntryView }) {
  const number = fields.find(({ field }) => field === 'NUMBER')?.text ?? ''
  return (
    <li
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) model.finishRow(id)
      }}
    >
      {fields.map(({ field, text, problem }) => {
        const { spoken, print } = FIELDS[field as keyof typeof FIELDS]
        return (
          <label key={field} data-field={field}>
            {print && <span>{print()}</span>}
            <input
              type="text"
              inputMode={field === 'NAME' ? 'text' : 'numeric'}
              autoComplete="off"
              spellCheck={false}
              dir="auto"
              aria-label={t('films.season.line.spoken', { number, field: spoken() })}
              aria-invalid={problem !== null && problem !== undefined}
              aria-describedby={noteId}
              title={say(problem) ?? undefined}
              placeholder={field === 'NAME' ? (number.trim() === '0' ? t('films.season.specials.name') : t('films.season.name')) : undefined}
              readOnly={isSaving}
              value={text}
              onChange={({ target }) => { model.typeSeason(id, field, target.value) }}
            />
          </label>
        )
      })}
      <button
        type="button"
        className="paper-word"
        data-quiet
        aria-label={t('films.season.remove.spoken', { number })}
        aria-disabled={isSaving}
        onClick={() => {
          if (isSaving) return
          playSound('paper')
          model.removeSeason(id)
        }}
      >
        ×
      </button>
    </li>
  )
}
