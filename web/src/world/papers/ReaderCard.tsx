import { getDemoPassword, getDemoUserName, type ReaderCardView, type ReaderCardViewModel, type ReaderFieldView, type ReaderFormView } from 'art-library-client'
import { useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type PointerEvent, type ReactNode, type SyntheticEvent } from 'react'
import { isDemo } from '../../gateway.ts'
import { playSound } from '../../sound/player.ts'
import { say, t, writeDay } from '../../texts/texts.ts'
import { DESK, type DeskPlan } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { DeskControls } from '../useDesk.ts'
import { localDay } from '../dates.ts'
import { hintOf, LABELS, PRINTED } from './cardTexts.ts'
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

/** The lines of the card, and what a password manager needs to know. */
const FIELDS: Record<keyof typeof LABELS, Input> = {
  USER_NAME: { type: 'text', autoComplete: 'username', autoCapitalize: 'none' },
  PASSWORD: { type: 'password', autoComplete: 'current-password' },
  DISPLAY_NAME: { type: 'text', autoComplete: 'name' },
  INVITE_CODE: { type: 'text', autoComplete: 'off', autoCapitalize: 'none' },
  CURRENT_PASSWORD: { type: 'password', autoComplete: 'current-password' },
  NEW_PASSWORD: { type: 'password', autoComplete: 'new-password' },
}

const isField = (name: string): name is keyof typeof LABELS => name in LABELS
const isKind = (name: string): name is keyof typeof PRINTED => name in PRINTED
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
  /** The card that goes behind the other one. It keeps its words until the other card covers them. */
  const [leaving, setLeaving] = useState<ReaderCardView | null>(null)
  if (isSame && shown !== card) {
    if (engine && shown.form && card.form && isNewCard(shown) !== isNewCard(card)) setLeaving(shown)
    setShown(card)
  }
  useLayoutEffect(() => {
    if (!leaving) return
    engine?.objects.desk.whenTurned(() => {
      setLeaving(null)
    })
  }, [engine, leaving])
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
    <DeskPaper engine={engine} name={name} className="reader-card card-behind" size={DESK.card} unit={plan.unit} isInert={!isActive || !cards.hasOther || leaving !== null}>
      <Rules />
      {leaving?.form && isNewCard(leaving) === (name === 'new') ? (
        <Form key={leaving.form.kind} card={leaving} form={leaving.form} model={null} isActive={false} isPrinted desk={desk} announce={announce} />
      ) : (
        <Blank title={title} library={library} lines={lines} userName={userName} />
      )}
      <button type="button" className="card-tab" onClick={() => { model.openForm(name === 'new' ? 'REGISTER' : 'SIGN_IN') }}>
        {t(name === 'new' ? 'desk.card.behind.new.spoken' : 'desk.card.behind.reader.spoken')}
      </button>
    </DeskPaper>
  )
  const side = { card: shown, model, isActive, announce }
  const form = shown.form
  const isShownOut = shown.account === null
  const hasOther = shown.phase === 'SIGNED_OUT' && !shown.registerRefusal
  const newLines = [t('desk.card.field.display-name'), t('desk.card.field.password'), ...(shown.needsInvite ? [t('desk.card.field.invite')] : [])]
  const own = form ? <Form key={form.kind} {...side} form={form} isPrinted={leaving !== null} desk={desk} /> : <Account {...side} desk={desk} />
  return (
    <>
      {isShownOut && (isNewFront && form ? front('new', own) : hasOther && behind('new', t('desk.card.title.new'), newLines))}
      {isShownOut && isNewFront ? hasOther && behind('reader', t('desk.card.title'), [t('desk.card.field.password')]) : front('reader', own)}
    </>
  )
}

const isNewCard = ({ form }: ReaderCardView) => form?.kind === 'REGISTER'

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
      const isDone = up.type !== 'pointercancel'
      const distance = distanceOf(up)
      const isPushed = isDone && distance < -PUSH_MM
      desk.dropCard(isPushed)
      const isStill = Math.hypot(up.clientX - startX, up.clientY - startY) < STILL_PX
      if (isPushed || (isDone && isStill && isEdge)) push()
      else if (isDone && distance > PULL_MM) pull?.()
    }
    paper.addEventListener('pointermove', onMove)
    paper.addEventListener('pointerup', end)
    paper.addEventListener('pointercancel', end)
  }
}

/** The things of the desk that send the card down. When the reader comes back, they have the focus again, so the card doesn't take it. */
const CARD_WAITS_FOR = ['desk-drawer', 'keeper-key']
const isAtOtherThing = () => CARD_WAITS_FOR.includes(document.activeElement?.getAttribute('data-object') ?? '')

interface SideProps {
  card: ReaderCardView
  model: ReaderCardViewModel
  desk: DeskControls
  isActive: boolean
  announce: (text: string) => void
}

interface FormProps extends Omit<SideProps, 'model'> {
  form: ReaderFormView
  /** `null`: the card goes behind the other one, and nobody writes on it. */
  model: ReaderCardViewModel | null
  /** The words were on the card before, so they don't come as new ink. */
  isPrinted: boolean
}

function Form({ card, form, model, desk, isActive, isPrinted, announce }: FormProps) {
  const [ink] = useState(isPrinted ? 'printed' : 'new')
  const { kind, fields, isSending } = form
  const root = useRef<HTMLFormElement>(null)
  const noteId = useId()
  const wrong = fields.find((field) => field.problem)
  const note = say(form.problem?.message ?? wrong?.problem ?? card.problem?.message)
  const hint = hintOf({ kind, isFirstRun: card.phase === 'FIRST_RUN', isExpired: card.isExpired, hasLostName: desk.hasLostName, demo: DEMO })

  // The pen goes to the first empty line. After a refusal, it goes to the line with the problem.
  const wrongField = wrong?.field
  const isRefused = note !== null
  useEffect(() => {
    if (!isActive || isSending || isAtOtherThing()) return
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
    if (isSending) announce(t('desk.card.reading.spoken'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSending])

  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    playSound('pen')
    desk.handIn()
  }
  const [name, ...lines] = fields
  const line = (field: ReaderFieldView) => (
    <Line key={field.field} field={field} isNew={kind === 'REGISTER'} isSending={isSending} noteId={noteId} model={model} />
  )
  const { account } = card
  const title = t(kind === 'REGISTER' ? 'desk.card.title.new' : 'desk.card.title')
  return (
    <form ref={root} data-ink={ink} aria-label={title} aria-busy={isSending} onSubmit={onSubmit} noValidate>
      <header>
        {kind === 'PASSWORD' ? <Written label={t('desk.card.field.reader')} text={account?.displayName ?? ''} /> : name && line(name)}
        <Title text={title} library={card.instance?.name ?? null} />
      </header>
      <div className="card-lines">
        {kind === 'DISPLAY_NAME' && <Written label={t('desk.card.field.user-name')} text={account?.userName ?? ''} />}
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
        {card.registerRefusal && kind === 'SIGN_IN' && <p>{t('desk.card.no-new-readers')}</p>}
        <p>{isKind(kind) && t(PRINTED[kind])}</p>
      </footer>
      <button type="submit" className="visually-hidden" aria-disabled={isSending}>
        {t('desk.card.hand-in.spoken')}
      </button>
    </form>
  )
}

interface LineProps {
  field: ReaderFieldView
  /** A password manager offers a new password. */
  isNew: boolean
  isSending: boolean
  noteId: string
  model: ReaderCardViewModel | null
}

function Line({ field, isNew, isSending, noteId, model }: LineProps) {
  const name = isField(field.field) ? field.field : null
  const input = name ? FIELDS[name] : {}
  const isSecret = input.type === 'password'
  const element = useRef<HTMLInputElement>(null)
  // React copies a `value` into the markup of the page. A password must be only in its field.
  useLayoutEffect(() => {
    if (isSecret && element.current && element.current.value !== field.text) element.current.value = field.text
  }, [isSecret, field.text])
  return (
    <label className="card-line" data-problem={!!field.problem}>
      <span>{name && t(LABELS[name])}</span>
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
          model?.type(field.field, event.target.value)
        }}
        onBlur={() => {
          model?.finishField(field.field)
        }}
      />
    </label>
  )
}

/** The printed lines: a red one below the head of the card, and four blue ones. The red one ends before the round edge of the card. */
function Rules() {
  const { width, height } = DESK.card
  return (
    <svg className="card-rules" viewBox={`0 0 ${String(width)} ${String(height)}`} preserveAspectRatio="none" aria-hidden>
      {[22.6, 38.8, 54.8, 70.8, 86.8].map((y) => (
        <line key={y} x1={y < 30 ? 1.2 : 7} x2={width - (y < 30 ? 1.2 : 7)} y1={y} y2={y} />
      ))}
    </svg>
  )
}

/** A card behind the front one. The words are only ink, and its title pulls it forward. */
function Blank({ title, library, lines, userName }: { title: string; library: string | null; lines: readonly string[]; userName: string }) {
  return (
    <div className="card-side" aria-hidden>
      <header>
        <Written label={t('desk.card.field.user-name')} text={userName} />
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
  const note = say(card.problem?.message ?? card.note)
  useEffect(() => {
    // The browser shows the focus only when the reader came with the keyboard.
    if (isActive && !isAtOtherThing()) root.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [isActive])
  useEffect(() => {
    if (note && isActive) announce(note)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, isActive])
  const code = invite?.code
  useEffect(() => {
    if (!code) return
    announce(t('desk.card.invite.code.spoken', { code }))
    // The code doesn't stay on the page after the card is back in the desk.
    return () => {
      announce('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])
  const displayName = account?.displayName ?? ''
  return (
    <div ref={root} className="card-side" data-ink="new" role="group" aria-label={t('desk.card.title')}>
      <header>
        <div className="card-line">
          <span>{t('desk.card.field.display-name')}</span>
          <button type="button" className="card-ink" dir="auto" aria-label={t('desk.card.name.spoken', { name: displayName })} onClick={() => { model.openForm('DISPLAY_NAME') }}>
            {displayName}
          </button>
        </div>
        <Title text={t('desk.card.title')} library={card.instance?.name ?? null} />
      </header>
      <div className="card-lines">
        <div className="card-line">
          <span>{t('desk.card.field.user-name')}</span>
          <b dir="auto">{account?.userName ?? ''}</b>
          {account?.role === 'ADMINISTRATOR' && <i className="card-stamp">{t('desk.card.stamp.keeper')}</i>}
        </div>
        <div className="card-line">
          <span>{t('desk.card.field.password')}</span>
          <button type="button" className="card-ink" aria-label={t('desk.card.password.spoken')} onClick={() => { model.openForm('PASSWORD') }}>
            ••••••••
          </button>
        </div>
        {canInvite && (
          <div className="card-line">
            <span>{t('desk.card.field.invite')}</span>
            {invite ? (
              <>
                <b className="card-code">{invite.code}</b>
                <span>{t('desk.card.invite.until', { day: writeDay(localDay(new Date(invite.expiresAtMillis))) })}</span>
              </>
            ) : (
              <button type="button" className="card-ink card-pencil" aria-label={t('desk.card.invite.write.spoken')} onClick={() => { model.createInvite() }}>
                {t('desk.card.invite.write')}
              </button>
            )}
          </div>
        )}
      </div>
      <p className="card-note" data-problem={!!card.problem}>{note ?? ''}</p>
      <footer>
        <p>{t('desk.card.print.account')}</p>
        <button type="button" className="card-print" aria-disabled={isBusy} onClick={desk.takeCard}>
          {t('desk.card.print.leave')}
        </button>
      </footer>
      <button type="button" className="visually-hidden" onClick={desk.leave}>
        {t('desk.card.put-back.spoken')}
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
