import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import { useLatest } from '../../useLatest.ts'
import { DESK, type DeskPlan } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { DeskControls } from '../useDesk.ts'
import type { NewPasswordState } from '../useNewPassword.ts'
import { DeskPaper } from './DeskPaper.tsx'
import { Rules, Title } from './cardParts.tsx'
import { useHand } from './useHand.ts'

interface NewPasswordCardProps {
  /** The shutter in front of the room is open, so the pen can go to the card. */
  isRoomOpen: boolean
  engine: Engine | null
  plan: DeskPlan
  card: NewPasswordState
  library: string | null
  desk: DeskControls
  announce: (text: string) => void
}

/** The blank card that a password link brings: one line for the new password. The reader pushes it into the slot, as each card. */
export function NewPasswordCard({ isRoomOpen, engine, plan, card, library, desk, announce }: NewPasswordCardProps) {
  const { view, model, isLeaving } = card
  const { step, password } = view
  const isRefused = step === 'REFUSED'
  const isActive = isRoomOpen && desk.isCardUp && !isLeaving
  const onPointerDown = useHand(engine, plan.unit, isActive, { press: desk.handIn, push: desk.handIn, pull: null })
  const line = useRef<HTMLInputElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const noteId = useId()
  const note = say(view.problem)
  const isSending = step === 'SENDING'
  const latest = useLatest({ announce, onGone: card.onGone })

  useLayoutEffect(() => {
    if (!isLeaving) return
    const end = () => { latest.onGone() }
    if (engine) engine.objects.desk.renewCard(end)
    else end()
  }, [engine, isLeaving, latest])
  // React copies a `value` into the markup of the page. A password must be only in its field.
  useLayoutEffect(() => {
    if (line.current && line.current.value !== password) line.current.value = password
  }, [password])
  useEffect(() => {
    if (isActive && !isSending) (line.current ?? close.current)?.focus({ preventScroll: true })
  }, [isActive, isSending, isRefused])
  useEffect(() => {
    if (note && isActive) latest.announce(note)
  }, [note, isActive, latest])
  useEffect(() => {
    if (isSending) latest.announce(t('desk.card.reading.spoken'))
    if (step === 'DONE') latest.announce(t('desk.link.set'))
  }, [isSending, step, latest])

  if (!engine && !desk.isCardUp) return null
  const title = t('desk.link.title')
  return (
    <DeskPaper engine={engine} name="new" className="reader-card" size={DESK.card} unit={plan.unit} isInert={!isActive} onPointerDown={onPointerDown}>
      <Rules />
      <form
        aria-label={title}
        aria-busy={isSending}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          playSound('pen')
          desk.handIn()
        }}
      >
        <header>
          <span className="card-line" />
          <Title text={title} library={library} />
        </header>
        <div className="card-lines">
          {!isRefused && (
            <label className="card-line" data-problem={note !== null}>
              <span>{t('desk.card.field.password')}</span>
              <input
                ref={line}
                type="password"
                autoComplete="new-password"
                name="NEW_PASSWORD"
                readOnly={isSending}
                aria-invalid={note !== null}
                aria-describedby={noteId}
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                dir="auto"
                onChange={(event) => { model.type(event.target.value) }}
              />
            </label>
          )}
        </div>
        <p id={noteId} className="card-note" data-problem={note !== null}>{note ?? t('desk.link.hint')}</p>
        <footer>
          <p>{isRefused ? '' : t('desk.link.print')}</p>
          <button ref={close} type="button" className="card-print" onClick={desk.leave}>{t('desk.link.leave')}</button>
        </footer>
        {!isRefused && <button type="submit" className="visually-hidden" aria-disabled={isSending}>{t('desk.card.hand-in.spoken')}</button>}
      </form>
      <div className="card-edge" aria-hidden />
    </DeskPaper>
  )
}
