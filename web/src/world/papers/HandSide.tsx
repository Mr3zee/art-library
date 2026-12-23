import type { ManualCardView } from 'art-library-client'
import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { playSound } from '../../sound/player.ts'
import { CardHead, type SideProps } from './FindSide.tsx'

/** The name of each field on the card, its side, and its columns of 12. */
const FIELDS: Record<string, { name: string; columns: string; isBack?: boolean; hint?: string; isNumber?: boolean }> = {
  TITLE: { name: 'Title', columns: '1 / 10' },
  AUTHORS: { name: 'Authors', columns: '1 / 10', hint: 'Commas between the names' },
  PUBLISHER: { name: 'Publisher', columns: '1 / 10' },
  PUBLISH_DATE: { name: 'Published', columns: '1 / 10', hint: 'A day, a month, or a year' },
  SUBTITLE: { name: 'Subtitle', columns: '1 / 13', isBack: true },
  ISBN: { name: 'ISBN', columns: '1 / 13', isBack: true },
  PAGE_COUNT: { name: 'Pages', columns: '1 / 6', isBack: true, isNumber: true },
  LANGUAGE: { name: 'Language', columns: '6 / 13', isBack: true, hint: 'Two letters, such as en' },
  HEIGHT: { name: 'Height', columns: '1 / 5', isBack: true, isNumber: true, hint: 'In millimeters' },
  WIDTH: { name: 'Width', columns: '5 / 9', isBack: true, isNumber: true, hint: 'In millimeters' },
  THICKNESS: { name: 'Thick', columns: '9 / 13', isBack: true, isNumber: true, hint: 'In millimeters' },
}
const ORDER = Object.keys(FIELDS)

/** The card that the user writes by hand, with a place for a picture of the cover. The details are on its other side. */
export function HandSide({ catalog, model, letters, card, isBack }: SideProps & { card: ManualCardView; isBack: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  const { fields, cover, isSaving } = card
  const shown = ORDER.filter((field) => !!FIELDS[field]?.isBack === isBack).flatMap((name) => fields.find(({ field }) => field === name) ?? [])
  const focused = fields.find(({ field }) => field === active)
  const wrong = focused?.problem ? focused : (shown.find(({ problem }) => !!problem) ?? fields.find(({ problem }) => !!problem))
  const problem = wrong?.problem ?? card.problem?.text ?? cover.problem ?? null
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
      <CardHead letters={letters}>{isBack ? 'By hand, other side' : 'New book by hand'}</CardHead>
      <div className="catalog-fields" onKeyDown={onKeyDown}>
        {shown.map(({ field, text, problem: own }, index) => {
          const { name, columns, isNumber } = FIELDS[field] ?? { name: field, columns: 'auto' }
          return (
            <label key={field} style={{ gridColumn: columns }}>
              <span>{name}</span>
              <input
                type="text"
                {...(index === 0 ? { 'data-first': true } : {})}
                {...(field === 'TITLE' ? { 'aria-required': true } : {})}
                {...(FIELDS[field]?.hint === 'In millimeters' ? { 'aria-label': `${name === 'Thick' ? 'Thickness' : name}, mm` } : {})}
                inputMode={isNumber ? 'numeric' : 'text'}
                autoComplete="off"
                spellCheck={false}
                dir="auto"
                readOnly={isSaving}
                aria-invalid={!!own}
                aria-describedby="hand-note"
                value={text}
                onChange={(event) => {
                  model.typeManual(field, event.target.value)
                }}
                onFocus={() => {
                  setActive(field)
                }}
                onBlur={() => {
                  setActive(null)
                  model.finishManual(field)
                }}
              />
            </label>
          )
        })}
        {!isBack && <Picture model={model} card={card} />}
      </div>
      <p id="hand-note" className="card-note" data-problem={!!problem} aria-live="polite">
        {problem ? `${wrong && wrong !== focused ? `${FIELDS[wrong.field]?.name ?? ''}: ` : ''}${problem}` : isSaving ? 'The ink dries…' : hintOf(card, active)}
      </p>
      <div className="card-row">
        <button type="button" className="paper-word" aria-label="Write it down and take the book" aria-disabled={isSaving} onClick={save}>
          Write it down
        </button>
        <button type="button" className="paper-word" onClick={() => { catalog.turn(!isBack) }}>
          Turn it over
        </button>
        <button
          type="button"
          className="paper-word"
          data-quiet
          aria-label="Tear it up and forget what is on the card"
          aria-disabled={isSaving}
          onClick={() => {
            playSound('paper')
            model.cancelManual()
          }}
        >
          Tear it up
        </button>
      </div>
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

/** The user glues a picture of the cover to the card. */
function Picture({ model, card: { cover, isSaving } }: { model: SideProps['model']; card: ManualCardView }) {
  const input = useRef<HTMLInputElement>(null)
  const [isReading, setIsReading] = useState(false)
  const glue = async (file: File | undefined) => {
    if (!file || isSaving) return
    setIsReading(true)
    try {
      const content = await file.arrayBuffer()
      playSound('paper')
      model.addCover(content, file.type)
    } catch {
      // The file is gone, or the browser can't read it. An empty picture shows the reason on the card.
      model.addCover(new ArrayBuffer(0), file.type)
    } finally {
      setIsReading(false)
    }
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    void glue(event.dataTransfer.files[0])
  }
  const isWet = isReading || cover.state === 'UPLOADING'
  return (
    <div
      className="catalog-picture"
      data-state={cover.state}
      onDragOver={(event) => {
        event.preventDefault()
      }}
      onDrop={onDrop}
    >
      <input
        ref={input}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          void glue(event.target.files?.[0])
          // The same file can come again.
          event.target.value = ''
        }}
      />
      {cover.coverUrl && <img src={cover.coverUrl} alt="The cover on the card" />}
      {isWet ? (
        <span>The glue dries…</span>
      ) : (
        <>
          {!cover.coverUrl && (
            <button type="button" className="paper-word" data-quiet aria-label="Glue a picture of the cover to the card" onClick={() => { input.current?.click() }}>
              Glue a picture
            </button>
          )}
          {cover.canRetry && (
            <button type="button" className="paper-word" aria-label="Glue it again: send the same picture" onClick={() => { model.retryCover() }}>
              Glue it again
            </button>
          )}
          {cover.state !== 'NONE' && (
            <button type="button" className="paper-word" data-quiet aria-label="Take it off: remove the picture" onClick={() => { model.removeCover() }}>
              Take it off
            </button>
          )}
        </>
      )}
    </div>
  )
}
