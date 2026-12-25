import type { OpenBookView, OpenBookViewModel } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { NOTE_CORNER_MM, noteSheets } from '../books/noteShape.ts'
import type { pagesOf, Sheet } from '../books/spread.ts'
import type { Engine } from '../Engine.ts'
import type { CrossedLines } from './crossedLines.ts'
import { CrossedLine, StillCrossedLine } from './CrossedLine.tsx'
import { holdStill } from './holdStill.ts'
import { GrowingText } from './EntryForm.tsx'
import { firstLines, nextLines } from './lines.ts'
import { useFollow } from './useFollow.ts'
import { useKept } from './useKept.ts'
import { useVisibleLine } from './useVisibleLine.ts'
import { moreWords, useWholeLines } from './useWholeLines.ts'
import { linesOfNote } from './writing.ts'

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
  view: { notesDraft?: NoteDraft | null | undefined; privateNotes?: OpenBookView['privateNotes']; crossedOutNotes: OpenBookView['crossedOutNotes'] }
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
  /** The stamp or the rubber is on its way, so the note waits in its pocket. */
  isToolBusy: boolean
  /** The rubber can lie on the open note, so the note folds after it is gone. */
  isRubberAway: boolean
  /** `null` for a note that the user can only read. `openKey` and `onToggle` take its place. */
  crossed: CrossedLines | null
  openKey?: string | null
  onToggle?: (key: string) => void
  /** Another paper is over the book. */
  isInert: boolean
  /** Something covers the pages, so the 3D scene must have the words of the corner. */
  isCovered: boolean
  /** The note leaves its pocket, comes to rest on the page, or is back. */
  onState: (state: NoteState) => void
}

/** The first picture of a shut book. */
const FIRST_PAINT_MS = 120

export type NoteState = 'in' | 'moving' | 'out'

/**
 * The private note of the reader: a folded slip in the pocket of the library card (P-084). One line of it stands out of the
 * pocket. The open note lies on the title page and is always ready for the pen. Friends never see it.
 * The notes that the user crossed out are below the text (P-125).
 */
export function PrivateNote({ ref, engine, view, model, onOpen, onFold, pages, at, pixelRatio, canOpen, isClosing, isToolBusy, isRubberAway, crossed, openKey, onToggle, isInert, isCovered, onState }: PrivateNoteProps) {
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
    // The picture has the words of the corner and the text of the sheet, because the folds show both.
    current.dataset['painting'] = ''
    engine.pulled.note.paintInk(current, pixelRatio)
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
    // The page paints its own picture first, see `FIRST_PAINT_MS` there.
    const timer = engine.pulled.isShut ? setTimeout(() => { latest.current.paint() }, FIRST_PAINT_MS) : undefined
    if (timer === undefined) latest.current.paint()
    return () => {
      clearTimeout(timer)
      note.attach(null)
    }
  }, [engine])
  // The text can change on the way, for example when the user already types.
  useLayoutEffect(() => {
    if (isClosing || isCovered || restState === 'moving') latest.current.paint()
  }, [isClosing, isCovered, restState, kept?.text, pixelRatio])

  const isUp = state !== 'in'
  const canLeave = isWanted && (isUp || !isToolBusy)
  useLayoutEffect(() => {
    const note = engine?.pulled.note
    if (!note || canLeave === (note.isAway && note.isWanted)) return
    if (canLeave) {
      latest.current.change('moving')
      note.pull()
    } else if (!isWanted && (isRubberAway || isClosing)) {
      latest.current.change('moving')
      note.putBack(isClosing)
    }
  }, [engine, canLeave, isWanted, isClosing, isRubberAway])

  const wasWanted = useRef(false)
  /** The user pressed the corner. Safari doesn't give the focus to a button that the mouse presses. */
  const wantsFocus = useRef(false)
  useEffect(() => {
    // The corner can't have the focus while the note lies on the page.
    if (wasWanted.current === isWanted || (!isWanted && state === 'out')) return
    wasWanted.current = isWanted
    const { activeElement } = document
    if (isWanted) {
      const field = root.current?.querySelector<HTMLElement>('textarea, .note-text, .crossed button')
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
        aria-label={isWritten ? t('note.open.spoken') : undefined}
        aria-expanded={isUp}
        aria-disabled={isSaving}
        disabled={!model && !isWritten && view.crossedOutNotes.length === 0}
        style={at({ ...folded, height: NOTE_CORNER_MM })}
        onClick={() => {
          if (isSaving) return
          wantsFocus.current = true
          if (model) model.openNotes()
          else onOpen?.()
        }}
      >
        {t('note.label')}
      </button>
      {kept && (isWanted || isUp) && (
        <NoteSheet
          draft={kept}
          isOpen={isWanted}
          style={at(open)}
          view={view}
          model={model}
          crossed={crossed}
          openKey={crossed ? crossed.openKey : (openKey ?? null)}
          onToggle={onToggle}
          onPutBack={putBack}
          onRemove={
            model && isWritten
              ? () => {
                  playSound('strike')
                  model.crossOutNotes()
                  // The sheet is ready for the next text.
                  root.current?.querySelector('textarea')?.focus({ preventScroll: true })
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
  view: PrivateNoteProps['view']
  model: OpenBookViewModel | null
  crossed: CrossedLines | null
  openKey: string | null
  onToggle: ((key: string) => void) | undefined
  onPutBack: () => void
  /** `null` when the book has no saved note. */
  onRemove: (() => void) | null
}

function NoteSheet({ draft, isOpen, style, view, model, crossed, openKey, onToggle, onPutBack, onRemove }: NoteSheetProps) {
  const rows = useRef<HTMLDivElement>(null)
  const { privateNotes, crossedOutNotes } = view
  const [shown, setShown] = useState({ privateNotes, crossedOutNotes })
  const [notes, setNotes] = useState(() => firstLines(linesOfNote(privateNotes ?? null, crossedOutNotes)))
  if (shown.privateNotes !== privateNotes || shown.crossedOutNotes !== crossedOutNotes) {
    setShown({ privateNotes, crossedOutNotes })
    setNotes(nextLines(notes, linesOfNote(privateNotes ?? null, crossedOutNotes)))
  }
  const crossedNotes = notes.filter(({ read }) => read.isCrossed)
  const lines = useWholeLines(rows, `${String(isOpen)} ${String(crossedNotes.length)}`)
  const follow = useFollow(rows, () => rows.current?.querySelector('textarea') ?? null)
  const crossing = crossedNotes.find(({ state }) => state === 'crossing')?.key
  // The pen strikes the text through at its place, and then the text goes down to the other ones.
  useLayoutEffect(() => {
    const { current } = rows
    const line = crossing === undefined ? null : current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(crossing)}"]`)
    if (!current || !line) return
    current.scrollTop = 0
    if (prefersReducedMotion()) return
    const from = `translateY(${String(current.getBoundingClientRect().top - line.getBoundingClientRect().top)}px)`
    holdStill(line, line.animate([{ transform: from }, { transform: from, offset: 0.5 }, { transform: 'none' }], { duration: tokens['motion.strike'] * 1.6, easing: 'ease-in-out' }))
  }, [crossing])
  useVisibleLine(rows, '.crossed[data-open="true"]', `${openKey ?? ''} ${String(crossedNotes.length)}`)
  const { problem, remaining } = draft
  return (
    <div
      className="note-sheet"
      role="group"
      aria-label={t('note.label')}
      inert={!isOpen}
      style={style}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        onPutBack()
      }}
    >
      <p className="note-head">{t('note.head')}</p>
      <div className="note-place">
        <div ref={rows} className="note-rows" data-clip data-crossed={crossedNotes.length > 0}>
          {model ? (
            <GrowingText
              name={t('note.label')}
              text={draft.text}
              describedBy="note-remark"
              isInvalid={!!problem}
              onType={(text) => {
                model.typeNotes(text)
              }}
            />
          ) : (
            draft.text && <p className="note-text" tabIndex={0} dir="auto">{draft.text}</p>
          )}
          {crossedNotes.length > 0 && (
            <ol className="crossed-notes" aria-label={t('book.crossed.notes.spoken')}>
              {crossedNotes.map((line) => !model || !crossed ? (
                <StillCrossedLine key={line.key} read={line.read} isOpen={openKey === line.key} onToggle={() => { onToggle?.(line.key) }} />
              ) : (
                <CrossedLine
                  key={line.key}
                  {...crossed.props(line, model, crossedNotes, follow)}
                  onCrossed={() => {
                    setNotes((all) => all.map((each) => (each.key === line.key ? { ...each, state: 'still' } : each)))
                  }}
                  onGone={() => {
                    setNotes((all) => all.filter(({ key }) => key !== line.key))
                  }}
                />
              ))}
            </ol>
          )}
        </div>
      </div>
      <p id="note-remark" className="note-remark" data-problem={!!problem} aria-live="polite">
        {problem ?? (remaining === null || remaining === undefined ? null : t('note.space-left', { count: remaining }))}
      </p>
      {(lines.isAbove || lines.isBelow) && !problem && (remaining === null || remaining === undefined) && (
        <button type="button" className="paper-word note-more" data-quiet onClick={lines.goOn}>
          {moreWords(lines)}
        </button>
      )}
      <div className="note-actions">
        <button type="button" className="paper-word" aria-label={model ? t('note.fold.save.spoken') : t('note.fold.spoken')} onClick={onPutBack}>
          {t('note.fold')}
        </button>
        {model && (
          <button
            type="button"
            className="paper-word"
            data-quiet
            aria-label={t('note.leave.spoken')}
            onClick={() => {
              model.cancelNotes()
            }}
          >
            {t('note.leave')}
          </button>
        )}
        {onRemove && (
          <button type="button" className="paper-word" data-quiet aria-label={t('note.remove.spoken')} onClick={onRemove}>
            {t('note.remove')}
          </button>
        )}
      </div>
    </div>
  )
}
