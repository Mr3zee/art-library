import type { ManualCardView } from 'art-library-client'
import { useState, type KeyboardEvent } from 'react'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import { CardHead, type SideProps } from './FindSide.tsx'
import { HandActions } from './HandActions.tsx'
import { HandLines, Picture, type LineForm } from './HandParts.tsx'

/** The name of each field on the card, its side, and its columns of 12. */
const FIELDS: Record<string, LineForm & { isBack?: boolean }> = {
  TITLE: { name: 'Title', columns: '1 / 10' },
  AUTHORS: { name: 'Authors', columns: '1 / 10', hint: 'Commas between the names' },
  PUBLISHER: { name: 'Publisher', columns: '1 / 10' },
  PUBLISH_DATE: { name: 'Published', columns: '1 / 10', hint: 'A day, a month, or a year' },
  SUBTITLE: { name: 'Subtitle', columns: '1 / 13', isBack: true },
  ISBN: { name: 'ISBN', columns: '1 / 13', isBack: true },
  PAGE_COUNT: { name: 'Pages', columns: '1 / 6', isBack: true, isNumber: true },
  LANGUAGE: { name: 'Language', columns: '6 / 13', isBack: true, hint: 'Two letters, such as en' },
  HEIGHT: { name: 'Height', columns: '1 / 5', spoken: 'Height, mm', isBack: true, isNumber: true, hint: 'In millimeters' },
  WIDTH: { name: 'Width', columns: '5 / 9', spoken: 'Width, mm', isBack: true, isNumber: true, hint: 'In millimeters' },
  THICKNESS: { name: 'Thick', columns: '9 / 13', spoken: 'Thickness, mm', isBack: true, isNumber: true, hint: 'In millimeters' },
}
const ORDER = Object.keys(FIELDS)

/** The card that the user writes by hand, with a place for a picture of the cover. The details are on its other side. */
export function HandSide({ catalog, model, letters, card, isBack }: SideProps & { card: ManualCardView; isBack: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  const { fields, cover, isSaving } = card
  const shown = ORDER.filter((field) => !!FIELDS[field]?.isBack === isBack).flatMap((name) => fields.find(({ field }) => field === name) ?? [])
  const focused = fields.find(({ field }) => field === active)
  const wrong = focused?.problem ? focused : (shown.find(({ problem }) => !!problem) ?? fields.find(({ problem }) => !!problem))
  const problem = say(wrong?.problem ?? card.problem?.message ?? cover.problem)
  const save = () => {
    playSound('pen')
    model.saveManual()
    // The reason is beside its line.
    const refused = model.getSnapshot().manual?.fields.filter((field) => !!field.problem) ?? []
    if (refused.length > 0 && !refused.some(({ field }) => !!FIELDS[field]?.isBack === isBack)) catalog.turn(!isBack)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    save()
  }
  return (
    <>
      <CardHead letters={letters}>{card.editionId ? t(isBack ? 'catalog.correct.back' : 'catalog.correct.title') : isBack ? 'By hand, other side' : 'New book by hand'}</CardHead>
      <div className="catalog-fields" onKeyDown={onKeyDown}>
        <HandLines
          lines={shown.map(({ field, text, problem: own }) => ({ field, text, problem: say(own), ...(FIELDS[field] ?? { name: field, columns: 'auto' }) }))}
          isSaving={isSaving}
          noteId="hand-note"
          onType={(field, text) => { model.typeManual(field, text) }}
          onActive={setActive}
          onFinish={(field) => { model.finishManual(field) }}
        >
          {!isBack && (
            <Picture
              cover={cover}
              isSaving={isSaving}
              words={{ add: t('catalog.picture.cover.spoken'), there: t('catalog.picture.there.spoken') }}
              onGlue={(content, type) => { model.addCover(content, type) }}
              onRetry={() => { model.retryCover() }}
              onRemove={() => { model.removeCover() }}
            />
          )}
        </HandLines>
      </div>
      <p id="hand-note" className="card-note" data-problem={!!problem} aria-live="polite">
        {problem ? `${wrong && wrong !== focused ? `${FIELDS[wrong.field]?.name ?? ''}: ` : ''}${problem}` : isSaving ? t('catalog.saving') : hintOf(card, active)}
      </p>
      <HandActions
        isSaving={isSaving}
        isCorrection={!!card.editionId}
        saveLabel={card.editionId ? t('catalog.correct.save.spoken') : 'Write it down and take the book'}
        onSave={save}
        onTurn={() => { catalog.turn(!isBack) }}
        onCancel={() => { model.cancelManual() }}
      />
    </>
  )
}

/** What the app reads in the field, or what the field needs. */
function hintOf({ fields, understoodAuthors, understoodDate }: ManualCardView, active: string | null): string {
  const text = fields.find(({ field }) => field === active)?.text.trim()
  if (active === 'AUTHORS' && text && understoodAuthors.length > 1) return `= ${understoodAuthors.join(' and ')}`
  if (active === 'PUBLISH_DATE' && text && understoodDate) return `= ${understoodDate}`
  return (active && !text && FIELDS[active]?.hint) || 'Only the title is needed.'
}
