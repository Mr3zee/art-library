import type { ManualCardView } from 'art-library-client'
import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { playSound } from '../../sound/player.ts'
import type { SideProps } from './FindSide.tsx'

/** The name of each field on the card, and its columns of 12. */
const FIELDS: Record<string, { name: string; columns: string; hint?: string; isNumber?: boolean }> = {
  TITLE: { name: 'Title', columns: '1 / 10' },
  SUBTITLE: { name: 'Subtitle', columns: '1 / 10' },
  AUTHORS: { name: 'Authors', columns: '1 / 10', hint: 'Commas between the names' },
  PUBLISHER: { name: 'Publisher', columns: '1 / 8' },
  PUBLISH_DATE: { name: 'Published', columns: '8 / 13', hint: 'A day, a month, or a year' },
  PAGE_COUNT: { name: 'Pages', columns: '1 / 4', isNumber: true },
  LANGUAGE: { name: 'Language', columns: '4 / 7', hint: 'Two letters, such as en' },
  ISBN: { name: 'ISBN', columns: '7 / 13' },
  HEIGHT: { name: 'Height, mm', columns: '1 / 5', isNumber: true },
  WIDTH: { name: 'Width, mm', columns: '5 / 9', isNumber: true },
  THICKNESS: { name: 'Thickness, mm', columns: '9 / 13', isNumber: true },
}

/** The card that the user writes by hand, with a place for a picture of the cover. */
export function HandSide({ catalog, model, card }: SideProps & { card: ManualCardView }) {
  const [active, setActive] = useState<string | null>(null)
  const { fields, cover, isSaving } = card
  const focused = fields.find(({ field }) => field === active)
  const wrong = focused?.problem ? focused : fields.find(({ problem }) => !!problem)
  const problem = wrong?.problem ?? card.problem?.text ?? cover.problem ?? null
  const save = () => {
    playSound('pen')
    model.saveManual()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    save()
  }
  return (
    <>
      <h3>New book by hand</h3>
      <div className="catalog-fields" onKeyDown={onKeyDown}>
        {fields.map(({ field, text, problem: own }) => {
          const { name, columns, isNumber } = FIELDS[field] ?? { name: field, columns: 'auto' }
          return (
            <label key={field} style={{ gridColumn: columns }}>
              <span>{name}</span>
              <input
                type="text"
                {...(field === 'TITLE' ? { 'data-first': true, 'aria-required': true } : {})}
                inputMode={isNumber ? 'numeric' : 'text'}
                autoComplete="off"
                spellCheck={false}
                dir="auto"
                readOnly={isSaving}
                aria-invalid={!!own}
                aria-describedby="catalog-note"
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
        <Picture model={model} card={card} />
      </div>
      <p id="catalog-note" className="catalog-note" data-problem={!!problem} aria-live="polite">
        {problem ? `${wrong && wrong !== focused ? `${FIELDS[wrong.field]?.name ?? ''}: ` : ''}${problem}` : isSaving ? 'The ink dries…' : hintOf(card, active)}
      </p>
      <footer>
        <button type="button" className="paper-word" aria-label="Write it down and take the book" aria-disabled={isSaving} onClick={save}>
          Write it down
        </button>
        <button
          type="button"
          className="paper-word"
          data-quiet
          aria-label="Leave it and forget what is on the card"
          onClick={() => {
            model.cancelManual()
          }}
        >
          Leave it
        </button>
        <button type="button" className="paper-word" data-quiet aria-label="Put away the card and keep what is on it" onClick={() => { catalog.close(true) }}>
          Put away
        </button>
      </footer>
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
