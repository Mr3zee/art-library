import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { PICTURE_TYPES, readOwnPicture } from './ownPicture.ts'

/** The print of a line on a card by hand. */
export interface LineForm {
  name: string
  /** The columns of 12, as in `grid-column`. */
  columns: string
  hint?: string
  isNumber?: boolean
  /** The name for a screen reader, when the print is short. */
  spoken?: string
}

export interface HandLine extends LineForm {
  field: string
  text: string
  problem: string | null | undefined
}

interface HandLinesProps {
  lines: readonly HandLine[]
  isSaving: boolean
  /** The element with the problem or the hint. */
  noteId: string
  onType: (field: string, text: string) => void
  /** The pen is on this line now, or on none. */
  onActive: (field: string | null) => void
  onFinish: (field: string) => void
  children?: ReactNode
}

/** The lines of a card that the reader writes by hand. The first one gets the pen. */
export function HandLines({ lines, isSaving, noteId, onType, onActive, onFinish, children }: HandLinesProps) {
  return (
    <>
      {lines.map(({ field, name, columns, isNumber, spoken, text, problem }, index) => (
        <label key={field} style={{ gridColumn: columns }}>
          <span>{name}</span>
          <input
            type="text"
            {...(index === 0 ? { 'data-first': true } : {})}
            {...(field === 'TITLE' ? { 'aria-required': true } : {})}
            {...(spoken ? { 'aria-label': spoken } : {})}
            inputMode={isNumber ? 'numeric' : 'text'}
            autoComplete="off"
            spellCheck={false}
            dir="auto"
            readOnly={isSaving}
            aria-invalid={!!problem}
            aria-describedby={noteId}
            value={text}
            onChange={(event) => {
              onType(field, event.target.value)
            }}
            onFocus={() => {
              onActive(field)
            }}
            onBlur={() => {
              onActive(null)
              onFinish(field)
            }}
          />
        </label>
      ))}
      {children}
    </>
  )
}

/** The picture on the card: `NONE`, `UPLOADING`, `READY`, or `FAILED`. */
export interface CoverOnCard {
  state: string
  coverUrl: string | null | undefined
  canRetry: boolean
}

interface PictureProps {
  cover: CoverOnCard
  isSaving: boolean
  /** What the picture shows, for a screen reader: the word that glues it, and the picture itself. */
  words: { add: string; there: string }
  onGlue: (content: ArrayBuffer, type: string) => void
  onRetry: () => void
  onRemove: () => void
}

/** The user glues a picture to the card. */
export function Picture({ cover, isSaving, words, onGlue, onRetry, onRemove }: PictureProps) {
  const input = useRef<HTMLInputElement>(null)
  const [isReading, setIsReading] = useState(false)
  const glue = async (file: File | undefined) => {
    if (!file || isSaving) return
    setIsReading(true)
    try {
      const { content, type } = await readOwnPicture(file)
      playSound('paper')
      onGlue(content, type)
    } catch {
      // The file is gone, or the browser can't read it. An empty picture shows the reason on the card.
      onGlue(new ArrayBuffer(0), file.type)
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
        accept={PICTURE_TYPES.join(',')}
        onChange={(event) => {
          void glue(event.target.files?.[0])
          // The same file can come again.
          event.target.value = ''
        }}
      />
      {cover.coverUrl && <img src={cover.coverUrl} alt={words.there} />}
      {isWet ? (
        <span>{t('catalog.picture.wet')}</span>
      ) : (
        <>
          {!cover.coverUrl && (
            <button type="button" className="paper-word" data-quiet aria-label={words.add} onClick={() => { input.current?.click() }}>
              {t('catalog.picture.add')}
            </button>
          )}
          {cover.canRetry && (
            <button type="button" className="paper-word" aria-label={t('catalog.picture.again.spoken')} onClick={onRetry}>
              {t('catalog.picture.again')}
            </button>
          )}
          {cover.state !== 'NONE' && (
            <button type="button" className="paper-word" data-quiet aria-label={t('catalog.picture.off.spoken')} onClick={onRemove}>
              {t('catalog.picture.off')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
