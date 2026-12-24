import type { OpenBookView, OpenBookViewModel } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { playSound } from '../../sound/player.ts'
import { paintInk } from '../books/inkPainter.ts'
import { NOTE_CORNER_MM, noteSheets } from '../books/noteShape.ts'
import type { pagesOf, Sheet } from '../books/spread.ts'
import type { Engine } from '../Engine.ts'
import { GrowingText } from './EntryForm.tsx'
import { useKept } from './useKept.ts'
import { moreWords, useWholeLines } from './useWholeLines.ts'

export interface NoteHandle {
  /**
   * Saves the text and folds the note.
   *
   * @returns `false` when the text isn't valid. The note stays open then and shows the reason.
   */
  putBack: () => boolean
  paint: () => void
}

/** The text on the open note. */
export interface NoteDraft {
  text: string
  isSaving: boolean
  problem?: string | null | undefined
  remaining?: number | null | undefined
}

interface PrivateNoteProps {
  ref: Ref<NoteHandle>
  /** `null` without the 3D scene. */
  engine: Engine | null
  view: { notesDraft?: NoteDraft | null | undefined; privateNotes?: OpenBookView['privateNotes'] }
  /** `null` for a note that the user can only read. `onOpen` and `onFold` take its place. */
  model: OpenBookViewModel | null
  onOpen?: () => void
  onFold?: () => void
  pages: ReturnType<typeof pagesOf>
  at: (sheet: Sheet) => CSSProperties
  pixelRatio: number
  /** The note can be out now: the book lies open, and it doesn't go back. */
  canOpen: boolean
  isClosing: boolean
  /** The stamp is on its way over the card, so the note waits. */
  isStampBusy: boolean
  /** Another paper is over the book. */
  isInert: boolean
  /** Something covers the pages, so the 3D scene must have the words of the corner. */
  isCovered: boolean
  /** The note leaves its pocket, comes to rest on the page, or is back. */
  onState: (state: NoteState) => void
}

export type NoteState = 'in' | 'moving' | 'out'

/**
 * The private note of the reader: a folded slip in the pocket of the library card (P-084). One line of it stands out of the
 * pocket. The open note lies on the title page and is always ready for the pen. Friends never see it.
 */
export function PrivateNote({ ref, engine, view, model, onOpen, onFold, pages, at, pixelRatio, canOpen, isClosing, isStampBusy, isInert, isCovered, onState }: PrivateNoteProps) {
  const { notesDraft, privateNotes } = view
  const root = useRef<HTMLDivElement>(null)
  const corner = useRef<HTMLButtonElement>(null)
  const draft = notesDraft && !notesDraft.isSaving ? notesDraft : null
  const kept = useKept(notesDraft)
  const [restState, setRestState] = useState<NoteState>('in')
  const isWanted = draft !== null && canOpen
  const state = engine ? restState : isWanted ? 'out' : 'in'
  const change = (next: NoteState) => {
    setRestState(next)
    onState(next)
  }

  const paint = () => {
    const { current } = root
    if (!engine || !current) return
    const canvas = document.createElement('canvas')
    // The picture has the words of the corner and the text of the sheet, because the folds show both.
    current.dataset['painting'] = ''
    engine.pulled.note.setInk(canvas, paintInk(current, canvas, pixelRatio))
    delete current.dataset['painting']
  }
  const latest = useRef({ paint, change })
  useLayoutEffect(() => {
    latest.current = { paint, change }
  })
  useLayoutEffect(() => {
    if (!engine) return
    const { note } = engine.pulled
    note.attach(root.current, (isOut) => {
      latest.current.change(isOut ? 'out' : 'in')
    })
    latest.current.paint()
    return () => {
      note.attach(null)
    }
  }, [engine])
  // The text can change on the way, for example when the user already types.
  useLayoutEffect(() => {
    if (isClosing || isCovered || restState === 'moving') latest.current.paint()
  }, [isClosing, isCovered, restState, kept?.text, pixelRatio])

  const isUp = state !== 'in'
  const canLeave = isWanted && (isUp || !isStampBusy)
  useLayoutEffect(() => {
    const note = engine?.pulled.note
    if (!note || canLeave === (note.isAway && note.isWanted)) return
    if (canLeave) {
      latest.current.change('moving')
      note.pull()
    } else if (!isWanted) {
      latest.current.change('moving')
      note.putBack(isClosing)
    }
  }, [engine, canLeave, isWanted, isClosing])

  const wasWanted = useRef(false)
  /** The user pressed the corner. Safari doesn't give the focus to a button that the mouse presses. */
  const wantsFocus = useRef(false)
  useEffect(() => {
    // The corner can't have the focus while the note lies on the page.
    if (wasWanted.current === isWanted || (!isWanted && state === 'out')) return
    wasWanted.current = isWanted
    const { activeElement } = document
    if (isWanted) {
      const field = root.current?.querySelector<HTMLElement>('textarea, .note-text')
      if (activeElement === document.body || wantsFocus.current) {
        field?.focus({ preventScroll: true })
        if (field instanceof HTMLTextAreaElement) field.setSelectionRange(field.value.length, field.value.length)
      }
      wantsFocus.current = false
    } else if (activeElement === document.body || activeElement?.closest('.note-sheet')) corner.current?.focus({ preventScroll: true })
  }, [isWanted, state])

  const putBack = () => {
    if (!draft) return true
    if (!model) {
      onFold?.()
      return true
    }
    if (draft.problem) {
      // The browser takes the focus from the field after the press.
      requestAnimationFrame(() => root.current?.querySelector('textarea')?.focus({ preventScroll: true }))
      return false
    }
    if (draft.text !== (privateNotes ?? '')) playSound('pen')
    model.saveNotes()
    return true
  }
  useImperativeHandle(ref, () => ({ putBack, paint }))

  const { folded, open } = noteSheets(pages)
  const isWritten = !!privateNotes
  const isSaving = notesDraft?.isSaving === true
  return (
    <div ref={root} className="note-layer" data-state={state} inert={isInert}>
      <button
        ref={corner}
        type="button"
        className="note-corner"
        data-written={isWritten}
        aria-label={isWritten ? 'Open the private note. Only you see it.' : undefined}
        aria-expanded={isUp}
        aria-disabled={isSaving}
        disabled={!model && !isWritten}
        style={at({ ...folded, height: NOTE_CORNER_MM })}
        onClick={() => {
          if (isSaving) return
          wantsFocus.current = true
          if (model) model.openNotes()
          else onOpen?.()
        }}
      >
        Private note
      </button>
      {kept && (isWanted || isUp) && (
        <NoteSheet
          draft={kept}
          isOpen={isWanted}
          style={at(open)}
          model={model}
          onPutBack={putBack}
          onRemove={
            model && isWritten
              ? () => {
                  playSound('strike')
                  model.removeNotes()
                }
              : null
          }
        />
      )}
    </div>
  )
}

interface NoteSheetProps {
  draft: NoteDraft
  isOpen: boolean
  style: CSSProperties
  model: OpenBookViewModel | null
  onPutBack: () => void
  /** `null` when the book has no saved note. */
  onRemove: (() => void) | null
}

function NoteSheet({ draft, isOpen, style, model, onPutBack, onRemove }: NoteSheetProps) {
  const rows = useRef<HTMLDivElement>(null)
  const lines = useWholeLines(rows, isOpen)
  const { problem, remaining } = draft
  return (
    <div
      className="note-sheet"
      role="group"
      aria-label="Private note"
      inert={!isOpen}
      style={style}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        onPutBack()
      }}
    >
      <p className="note-head">Only you see this</p>
      <div className="note-place">
        <div ref={rows} className="note-rows" data-clip>
          {model ? (
            <GrowingText
              name="Private note"
              text={draft.text}
              describedBy="note-remark"
              isInvalid={!!problem}
              onType={(text) => {
                model.typeNotes(text)
              }}
            />
          ) : (
            <p className="note-text" tabIndex={0} dir="auto">{draft.text}</p>
          )}
        </div>
      </div>
      <p id="note-remark" className="note-remark" data-problem={!!problem} aria-live="polite">
        {problem ?? (remaining === null || remaining === undefined ? null : `Space for ${String(remaining)} more letters`)}
      </p>
      {(lines.isAbove || lines.isBelow) && !problem && (remaining === null || remaining === undefined) && (
        <button type="button" className="paper-word note-more" data-quiet onClick={lines.goOn}>
          {moreWords(lines)}
        </button>
      )}
      <div className="note-actions">
        <button type="button" className="paper-word" aria-label={model ? 'Fold it back and save the private note' : 'Fold the private note back'} onClick={onPutBack}>
          Fold it back
        </button>
        {model && (
          <button
            type="button"
            className="paper-word"
            data-quiet
            aria-label="Leave it and drop the changes of the private note"
            onClick={() => {
              model.cancelNotes()
            }}
          >
            Leave it
          </button>
        )}
        {onRemove && (
          <button type="button" className="paper-word" data-quiet aria-label="Cross out the private note" onClick={onRemove}>
            Cross out
          </button>
        )}
      </div>
    </div>
  )
}
