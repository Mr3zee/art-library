import { getDemoPassword, getDemoUserName, type FieldView, type ReaderCardView, type ReaderCardViewModel, type ReaderFormView } from 'art-library-client'
import { useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type SyntheticEvent } from 'react'
import { isDemo } from '../../gateway.ts'
import { playSound } from '../../sound/player.ts'
import { DESK, type DeskPlan } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { DeskControls } from '../useDesk.ts'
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

const TITLES: Record<string, string> = { SIGN_IN: "Reader's card", REGISTER: 'New reader' }

/** The side of the card that the reader needs now. */
const sideOf = (card: ReaderCardView): string => card.form?.kind ?? 'ACCOUNT'

/** The card of the reader in the slot of the front desk. Each new form is on the other side of the card. */
export function ReaderCard({ isRoomOpen, engine, plan, card, model, desk, announce }: ReaderCardProps) {
  const { isCardUp } = desk
  const isKnown = card.phase !== 'UNKNOWN'
  const wanted = sideOf(card)
  /** The side that the reader sees, with its last words: the card turns, or it goes down, before it shows other words. */
  const [side, setSide] = useState(wanted)
  const [shown, setShown] = useState(card)
  if (side === wanted && shown !== card) setShown(card)
  const isWaiting = side !== wanted
  const wasKnown = useRef(false)
  useLayoutEffect(() => {
    if (!isWaiting) return
    const show = () => {
      setSide(wanted)
    }
    if (!engine || !wasKnown.current) show()
    else if (isCardUp) engine.objects.desk.turnCard(show)
    else engine.objects.desk.whenDown(show)
  }, [engine, isWaiting, wanted, isCardUp])
  useLayoutEffect(() => {
    wasKnown.current = isKnown
  }, [isKnown])

  const isActive = isRoomOpen && isCardUp && !desk.isDrawerOpen && !isWaiting
  if (!isKnown || (!engine && !isCardUp)) return null
  return (
    <DeskPaper engine={engine} name="card" className="reader-card" size={DESK.card} unit={plan.unit} isInert={!isActive}>
      <div key={side} className="card-side">
        {shown.form ? (
          <Form card={shown} form={shown.form} model={model} isActive={isActive} announce={announce} />
        ) : (
          <Account card={shown} model={model} desk={desk} isActive={isActive} announce={announce} />
        )}
      </div>
    </DeskPaper>
  )
}

interface SideProps {
  card: ReaderCardView
  model: ReaderCardViewModel
  isActive: boolean
  announce: (text: string) => void
}

function Form({ card, form, model, isActive, announce }: SideProps & { form: ReaderFormView }) {
  const { kind, fields, isSending } = form
  const root = useRef<HTMLFormElement>(null)
  const noteId = useId()
  const wrong = fields.find((field) => field.problem)
  const note = form.problem?.text ?? wrong?.problem ?? card.problem?.text ?? null
  const isOwn = kind === 'DISPLAY_NAME' || kind === 'PASSWORD'

  // The pen goes to the first empty line. After a refusal, it goes to the line with the problem.
  const wrongField = wrong?.field
  const isRefused = note !== null
  useEffect(() => {
    if (!isActive || isSending) return
    const inputs = [...(root.current?.querySelectorAll('input') ?? [])]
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

  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    playSound('pen')
    model.submit()
  }
  const [name, ...lines] = fields
  const line = (field: FieldView) => (
    <Line key={field.field} field={field} isNew={kind === 'REGISTER'} isSending={isSending} noteId={noteId} model={model} />
  )
  return (
    <form ref={root} aria-label={TITLES[kind] ?? 'Reader’s card'} onSubmit={onSubmit} noValidate>
      <header>
        {kind === 'PASSWORD' ? <Written label="Reader" text={card.account?.displayName ?? ''} /> : name && line(name)}
        <Title text={TITLES[kind] ?? "Reader's card"} library={card.instance?.name ?? null} />
      </header>
      <div className="card-lines">{kind === 'PASSWORD' ? fields.map(line) : lines.map(line)}</div>
      <p id={noteId} className="card-note" data-problem={note !== null}>
        {note ?? hintOf(card, kind)}
      </p>
      <footer>
        {kind === 'SIGN_IN' && !card.registerRefusal && <Word isQuiet onClick={() => { model.openForm('REGISTER') }}>I am new here</Word>}
        {kind === 'SIGN_IN' && card.registerRefusal && <span className="card-small">No new readers here</span>}
        {kind === 'REGISTER' && card.phase !== 'FIRST_RUN' && <Word isQuiet onClick={() => { model.openForm('SIGN_IN') }}>I have a card</Word>}
        {isOwn && <Word isQuiet onClick={() => { model.closeForm() }}>{kind === 'PASSWORD' ? 'Keep the old one' : 'Keep the name'}</Word>}
        <button type="submit" className="paper-word" aria-disabled={isSending}>
          {isOwn ? 'Write it down' : 'Hand in the card'}
        </button>
      </footer>
    </form>
  )
}

/** The pencil line of the desk, while there is no problem. */
function hintOf(card: ReaderCardView, kind: string): string {
  if (card.phase === 'FIRST_RUN') return 'The first card of this library. Its reader keeps the keys.'
  if (card.isExpired && kind === 'SIGN_IN') return 'Your card has run out. Hand it in again.'
  if (isDemo && kind === 'SIGN_IN') return `To look around: ${getDemoUserName()}, ${getDemoPassword()}`
  if (kind === 'REGISTER') return 'The user name has small letters, without spaces.'
  return ''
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

function Account({ card, model, desk, isActive, announce }: SideProps & { desk: DeskControls }) {
  const { account, invite, canInvite, isBusy } = card
  const root = useRef<HTMLDivElement>(null)
  const note = card.problem?.text ?? card.note ?? null
  useEffect(() => {
    // The browser shows the focus only when the reader came with the keyboard.
    if (isActive) root.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [isActive])
  useEffect(() => {
    if (note && isActive) announce(note)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, isActive])
  const code = invite?.code
  useEffect(() => {
    if (code) announce(`The invite code is ${code}.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])
  return (
    <div ref={root} role="group" aria-label="Reader’s card">
      <header>
        <Written label="Reader" text={account?.displayName ?? ''} />
        <Title text="Reader's card" library={card.instance?.name ?? null} />
      </header>
      <div className="card-lines">
        <div className="card-line">
          <span>User name</span>
          <b dir="auto">{account?.userName ?? ''}</b>
          {account?.role === 'ADMINISTRATOR' && <i className="card-stamp">Keeps the keys</i>}
        </div>
        <div className="card-line card-words">
          <Word onClick={() => { model.openForm('DISPLAY_NAME') }}>Another name</Word>
          <Word onClick={() => { model.openForm('PASSWORD') }}>New password</Word>
          {canInvite && <Word onClick={() => { model.createInvite() }}>Invite a reader</Word>}
        </div>
        {invite && (
          <div className="card-line">
            <span>Invite</span>
            <b className="card-code">{invite.code}</b>
            <span>for one reader, until {new Date(invite.expiresAtMillis).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</span>
          </div>
        )}
      </div>
      <p className="card-note" data-problem={!!card.problem}>{note ?? ''}</p>
      <footer>
        <button type="button" className="visually-hidden" onClick={desk.leave}>
          Put the card back into the desk
        </button>
        <button type="button" className="paper-word" aria-disabled={isBusy} onClick={() => { model.signOut() }}>
          Take the card and leave
        </button>
      </footer>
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

function Word({ isQuiet = false, onClick, children }: { isQuiet?: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" className="paper-word" data-quiet={isQuiet} onClick={onClick}>
      {children}
    </button>
  )
}
