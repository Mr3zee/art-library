import { getDemoPassword, getDemoUserName, type FieldView, type ReaderCardView, type ReaderCardViewModel, type ReaderFormView } from 'art-library-client'
import { useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type PointerEvent, type ReactNode, type SyntheticEvent } from 'react'
import { isDemo } from '../../gateway.ts'
import { playSound } from '../../sound/player.ts'
import { DESK, type DeskPlan } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { DeskControls } from '../useDesk.ts'
import { hintOf, PRINTED, PRINTED_LEAVE } from './cardTexts.ts'
import { DeskPaper } from './DeskPaper.tsx'

interface ReaderCardProps {
  /** The shutter in front of the room is open, so the pen can go to the card. */
  isRoomOpen: boolean
  engine: Engine | null
  plan: DeskPlan
  card: ReaderCardView
  model: ReaderCardViewModel
  desk: DeskControls
  announce: (text: string) => void
}

type Input = Pick<InputHTMLAttributes<HTMLInputElement>, 'type' | 'autoComplete' | 'autoCapitalize' | 'enterKeyHint' | 'maxLength'>

/** The words on the card, and what a password manager needs to know. */
const FIELDS: Record<string, { label: string; input: Input }> = {
  USER_NAME: { label: 'User name', input: { type: 'text', autoComplete: 'username', autoCapitalize: 'none' } },
  PASSWORD: { label: 'Password', input: { type: 'password', autoComplete: 'current-password' } },
  DISPLAY_NAME: { label: 'Your name', input: { type: 'text', autoComplete: 'name' } },
  INVITE_CODE: { label: 'Invite', input: { type: 'text', autoComplete: 'off', autoCapitalize: 'none' } },
  CURRENT_PASSWORD: { label: 'Old password', input: { type: 'password', autoComplete: 'current-password' } },
  NEW_PASSWORD: { label: 'New password', input: { type: 'password', autoComplete: 'new-password' } },
}

const READER = 'Reader’s card'
const NEW = 'New reader'
const DEMO = isDemo ? { userName: getDemoUserName(), password: getDemoPassword() } : null

/** The hand must move the card so far that it goes into the slot or out of it, in millimeters. */
const PUSH_MM = 14
const PULL_MM = 26
const STILL_PX = 5

/** The card of the reader in the slot of the front desk, and the blank card of a new reader behind it. */
export function ReaderCard({ isRoomOpen, engine, plan, card, model, desk, announce }: ReaderCardProps) {
  const { isCardUp, isOut, cards } = desk
  const isKnown = card.phase !== 'UNKNOWN'
  /** The card keeps its last words until nobody sees it: after a sign-in, a sign-out, and the end of a session. */
  const [shown, setShown] = useState(card)
  const isSame = (shown.account === null) === (card.account === null) && (shown.phase === 'UNKNOWN') === !isKnown
  if (isSame && shown !== card) setShown(card)
  const latest = useRef(card)
  useLayoutEffect(() => {
    latest.current = card
  })
  useLayoutEffect(() => {
    if (isSame) return
    const show = () => {
      setShown(latest.current)
    }
    if (!engine || shown.phase === 'UNKNOWN') show()
    else engine.objects.desk.renewCard(show)
  }, [engine, isSame, shown.phase])

  const [userName, setUserName] = useState('')
  const written = shown.form?.fields.find(({ field }) => field === 'USER_NAME')?.text ?? ''
  if (shown.form && written !== userName) setUserName(written)

  const isActive = isRoomOpen && isCardUp && isSame && !cards.isTaken
  const onPointerDown = useHand(engine, plan.unit, isActive, { push: desk.handIn, pull: isOut ? null : desk.takeCard })
  if (!isKnown || (!engine && !isCardUp)) return null
  const library = shown.instance?.name ?? null
  const isNewFront = cards.front === 'new'
  const front = (name: 'reader' | 'new', children: ReactNode) => (
    <DeskPaper engine={engine} name={name} className="reader-card" size={DESK.card} unit={plan.unit} isInert={!isActive} onPointerDown={onPointerDown}>
      <Rules />
      {children}
      <div className="card-edge" aria-hidden />
    </DeskPaper>
  )
  const behind = (name: 'reader' | 'new', title: string, lines: readonly string[]) => (
    <DeskPaper engine={engine} name={name} className="reader-card card-behind" size={DESK.card} unit={plan.unit} isInert={!isActive || !cards.hasOther}>
      <Rules />
      <Blank title={title} library={library} lines={lines} userName={userName} />
      <button type="button" className="card-tab" onClick={() => { model.openForm(name === 'new' ? 'REGISTER' : 'SIGN_IN') }}>
        {name === 'new' ? 'New reader: pull the blank card forward' : 'Reader’s card: pull it forward'}
      </button>
    </DeskPaper>
  )
  const side = { card: shown, model, isActive, announce }
  const form = shown.form
  const isShownOut = shown.account === null
  const hasOther = shown.phase === 'SIGNED_OUT' && !shown.registerRefusal
  const newLines = ['Your name', 'Password', ...(shown.needsInvite ? ['Invite'] : [])]
  const own = form ? <Form key={form.kind} {...side} form={form} desk={desk} /> : <Account {...side} desk={desk} />
  return (
    <>
      {isShownOut && (isNewFront && form ? front('new', own) : hasOther && behind('new', NEW, newLines))}
      {isShownOut && isNewFront ? hasOther && behind('reader', READER, ['Password']) : front('reader', own)}
    </>
  )
}

/** The hand pushes the card into the slot, or pulls it out. A press on the upper edge pushes it too. */
function useHand(engine: Engine | null, unit: number, isActive: boolean, { push, pull }: { push: () => void; pull: (() => void) | null }) {
  return (event: PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (event.button !== 0 || !isActive || !engine || target.closest('input, button, .card-code')) return
    const { currentTarget: paper, pointerId, clientX: startX, clientY: startY } = event
    // The pen stays on its line, and the hand marks no words.
    event.preventDefault()
    const { desk } = engine.objects
    const isEdge = target.closest('.card-edge') !== null
    const distanceOf = ({ clientY }: { clientY: number }) => (startY - clientY) / unit
    paper.setPointerCapture(pointerId)
    paper.dataset['held'] = 'true'
    const onMove = (move: globalThis.PointerEvent) => {
      if (move.pointerId === pointerId) desk.dragCard(distanceOf(move), pull !== null)
    }
    const end = (up: globalThis.PointerEvent) => {
      if (up.pointerId !== pointerId) return
      paper.removeEventListener('pointermove', onMove)
      paper.removeEventListener('pointerup', end)
      paper.removeEventListener('pointercancel', end)
      delete paper.dataset['held']
      desk.dropCard()
      if (up.type === 'pointercancel') return
      const distance = distanceOf(up)
      const isStill = Math.hypot(up.clientX - startX, up.clientY - startY) < STILL_PX
      if (distance < -PUSH_MM || (isStill && isEdge)) push()
      else if (distance > PULL_MM) pull?.()
    }
    paper.addEventListener('pointermove', onMove)
    paper.addEventListener('pointerup', end)
    paper.addEventListener('pointercancel', end)
  }
}

/** The drawer closed and its knob has the focus back, so the card doesn't take it. */
const isAtDrawer = () => document.activeElement?.getAttribute('data-object') === 'desk-drawer'

interface SideProps {
  card: ReaderCardView
  model: ReaderCardViewModel
  desk: DeskControls
  isActive: boolean
  announce: (text: string) => void
}

function Form({ card, form, model, desk, isActive, announce }: SideProps & { form: ReaderFormView }) {
  const { kind, fields, isSending } = form
  const root = useRef<HTMLFormElement>(null)
  const noteId = useId()
  const wrong = fields.find((field) => field.problem)
  const note = form.problem?.text ?? wrong?.problem ?? card.problem?.text ?? null
  const hint = hintOf({ kind, isFirstRun: card.phase === 'FIRST_RUN', isExpired: card.isExpired, hasLostName: desk.hasLostName, demo: DEMO })

  // The pen goes to the first empty line. After a refusal, it goes to the line with the problem.
  const wrongField = wrong?.field
  const isRefused = note !== null
  useEffect(() => {
    if (!isActive || isSending || isAtDrawer()) return
    const inputs = [...(root.current?.querySelectorAll<HTMLInputElement>('.card-line input') ?? [])]
    const current = document.activeElement
    const isTyping = current instanceof HTMLInputElement && inputs.includes(current)
    if (isTyping && !isRefused) return
    const next = inputs.find((input) => input.name === wrongField) ?? inputs.find((input) => input.value === '') ?? inputs[0]
    next?.focus({ preventScroll: true })
    if (kind === 'DISPLAY_NAME') next?.select()
    // Only the answer of the server moves the pen, and not a note that comes or goes while the user types.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, isSending, kind])
  useEffect(() => {
    if (note && isActive) announce(note)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, isActive])
  useEffect(() => {
    if (isSending) announce('The desk reads your card.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSending])

  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    playSound('pen')
    desk.handIn()
  }
  const [name, ...lines] = fields
  const line = (field: FieldView) => (
    <Line key={field.field} field={field} isNew={kind === 'REGISTER'} isSending={isSending} noteId={noteId} model={model} />
  )
  const { account } = card
  const title = kind === 'REGISTER' ? NEW : READER
  return (
    <form ref={root} aria-label={title} aria-busy={isSending} onSubmit={onSubmit} noValidate>
      <header>
        {kind === 'PASSWORD' ? <Written label="Reader" text={account?.displayName ?? ''} /> : name && line(name)}
        <Title text={title} library={card.instance?.name ?? null} />
      </header>
      <div className="card-lines">
        {kind === 'DISPLAY_NAME' && <Written label="User name" text={account?.userName ?? ''} />}
        {kind === 'PASSWORD' && (
          // A password manager must know whose password changes.
          <input className="visually-hidden" type="text" name="USER_NAME" autoComplete="username" value={account?.userName ?? ''} readOnly tabIndex={-1} aria-hidden />
        )}
        {kind === 'PASSWORD' ? fields.map(line) : lines.map(line)}
      </div>
      <p id={noteId} className="card-note" data-problem={note !== null}>
        {note ?? hint}
      </p>
      <footer>
        {card.registerRefusal && kind === 'SIGN_IN' && <p>No new readers here.</p>}
        <p>{PRINTED[kind]}</p>
      </footer>
      <button type="submit" className="visually-hidden" aria-disabled={isSending}>
        Hand in the card
      </button>
    </form>
  )
}

interface LineProps {
  field: FieldView
  /** A password manager offers a new password. */
  isNew: boolean
  isSending: boolean
  noteId: string
  model: ReaderCardViewModel
}

function Line({ field, isNew, isSending, noteId, model }: LineProps) {
  const spec = FIELDS[field.field]
  const input = spec?.input ?? {}
  const isSecret = input.type === 'password'
  const element = useRef<HTMLInputElement>(null)
  // React copies a `value` into the markup of the page. A password must be only in its field.
  useLayoutEffect(() => {
    if (isSecret && element.current && element.current.value !== field.text) element.current.value = field.text
  }, [isSecret, field.text])
  return (
    <label className="card-line" data-problem={!!field.problem}>
      <span>{spec?.label ?? ''}</span>
      <input
        ref={element}
        {...input}
        {...(isNew && isSecret ? { autoComplete: 'new-password' } : {})}
        name={field.field}
        {...(isSecret ? {} : { value: field.text })}
        readOnly={isSending}
        aria-invalid={!!field.problem}
        aria-describedby={noteId}
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        dir="auto"
        onChange={(event) => {
          model.type(field.field, event.target.value)
        }}
        onBlur={() => {
          model.finishField(field.field)
        }}
      />
    </label>
  )
}

/** The printed lines: a red one below the head of the card, and four blue ones. */
function Rules() {
  const { width, height } = DESK.card
  return (
    <svg className="card-rules" viewBox={`0 0 ${String(width)} ${String(height)}`} preserveAspectRatio="none" aria-hidden>
      {[22.6, 38.8, 54.8, 70.8, 86.8].map((y) => (
        <line key={y} x1={y < 30 ? 0 : 7} x2={y < 30 ? width : width - 7} y1={y} y2={y} />
      ))}
    </svg>
  )
}

/** A card behind the front one. The words are only ink, and its title pulls it forward. */
function Blank({ title, library, lines, userName }: { title: string; library: string | null; lines: readonly string[]; userName: string }) {
  return (
    <div className="card-side" aria-hidden>
      <header>
        <Written label="User name" text={userName} />
        <Title text={title} library={library} />
      </header>
      <div className="card-lines">
        {lines.map((label) => (
          <Written key={label} label={label} text="" />
        ))}
      </div>
    </div>
  )
}

/** The own card. A press on a line starts to write on it. */
function Account({ card, model, desk, isActive, announce }: SideProps) {
  const { account, invite, canInvite, isBusy } = card
  const root = useRef<HTMLDivElement>(null)
  const note = card.problem?.text ?? card.note ?? null
  useEffect(() => {
    // The browser shows the focus only when the reader came with the keyboard.
    if (isActive && !isAtDrawer()) root.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [isActive])
  useEffect(() => {
    if (note && isActive) announce(note)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, isActive])
  const code = invite?.code
  useEffect(() => {
    if (!code) return
    announce(`The invite code is ${code}.`)
    // The code doesn't stay on the page after the card is back in the desk.
    return () => {
      announce('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])
  const displayName = account?.displayName ?? ''
  return (
    <div ref={root} className="card-side" role="group" aria-label={READER}>
      <header>
        <div className="card-line">
          <span>Your name</span>
          <button type="button" className="card-ink" dir="auto" aria-label={`Your name: ${displayName}. Write another name.`} onClick={() => { model.openForm('DISPLAY_NAME') }}>
            {displayName}
          </button>
        </div>
        <Title text={READER} library={card.instance?.name ?? null} />
      </header>
      <div className="card-lines">
        <div className="card-line">
          <span>User name</span>
          <b dir="auto">{account?.userName ?? ''}</b>
          {account?.role === 'ADMINISTRATOR' && <i className="card-stamp">Keeps the keys</i>}
        </div>
        <div className="card-line">
          <span>Password</span>
          <button type="button" className="card-ink" aria-label="Write a new password" onClick={() => { model.openForm('PASSWORD') }}>
            ••••••••
          </button>
        </div>
        {canInvite && (
          <div className="card-line">
            <span>Invite</span>
            {invite ? (
              <>
                <b className="card-code">{invite.code}</b>
                <span>until {new Date(invite.expiresAtMillis).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</span>
              </>
            ) : (
              <button type="button" className="card-ink card-pencil" aria-label="Write an invite for one new reader" onClick={() => { model.createInvite() }}>
                a code for one new reader
              </button>
            )}
          </div>
        )}
      </div>
      <p className="card-note" data-problem={!!card.problem}>{note ?? ''}</p>
      <footer>
        <p>{PRINTED['ACCOUNT']}</p>
        <button type="button" className="card-print" aria-disabled={isBusy} onClick={desk.takeCard}>
          {PRINTED_LEAVE}
        </button>
      </footer>
      <button type="button" className="visually-hidden" onClick={desk.leave}>
        Put the card back into the desk
      </button>
    </div>
  )
}

function Title({ text, library }: { text: string; library: string | null }) {
  return (
    <h2>
      {text}
      {library && <small dir="auto">{library}</small>}
    </h2>
  )
}

function Written({ label, text }: { label: string; text: string }) {
  return (
    <div className="card-line">
      <span>{label}</span>
      <b dir="auto">{text}</b>
    </div>
  )
}
