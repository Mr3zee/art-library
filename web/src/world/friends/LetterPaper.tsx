import type { LetterView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import { useLatest } from '../../useLatest.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { formOf, styleOf } from '../objects/envelopeForm.ts'
import { ENVELOPE } from '../objects/plans.ts'
import { cutOut, outlineOf, type Point } from '../papers/cutOut.ts'
import { PaperLayer } from '../papers/PaperLayer.tsx'
import type { Paper, ScreenPose } from '../papers/Papers.ts'
import type { Rect } from '../papers/rect.ts'
import { fromWall } from '../papers/route.ts'
import { homeOf } from './cardPlace.ts'
import { Envelope3D, heightFor, MARGIN } from './Envelope3D.ts'
import { FriendSide, LetterWords, type LetterAnswer, type LetterQuestion } from './LetterWords.tsx'
import { planBook } from './bookPlan.ts'
import { nameIn } from './friendTexts.ts'
import { useIsRubbing } from './inkRubber.ts'
import { RubberPaper } from './RubberPaper.tsx'
import type { AddressBookState } from './useAddressBook.ts'
import type { LettersState } from './useLetters.ts'

const UNIT = tokens['size.slip-grain']
/** In front of a leaf of the address book that turns. */
const Z = 790
const EDGE = 12
/** The narrowest sheet whose words fit in an envelope with the proportion of the ones in the rack, up to the last width. */
const WIDTHS = [460, 490, 520, 550, 580, 610, 640]
/** An envelope isn't flatter than the ones in the rack. */
const LEAST = ENVELOPE.height / ENVELOPE.width

export interface LetterHandle {
  /** Steps back from a question. @returns `false` when no question is open */
  dismiss: () => boolean
}

interface LetterPaperProps {
  ref?: Ref<LetterHandle>
  engine: Engine | null
  letters: LettersState
  book: AddressBookState
  screen: { width: number; height: number }
  /** The name of the reader, for the line of the signature. */
  signature: string
  announce: (text: string) => void
}

/** The letter in front of the reader. Its height comes from its words, so it is measured before it comes. */
export function LetterPaper(props: LetterPaperProps) {
  const { held, view } = props.letters
  const [last, setLast] = useState(held?.letter)
  const current = view.letters.find(({ id }) => id === held?.letter.id)
  // An answered letter isn't in the list any more, and its sheet keeps the words.
  if (current && current !== last) setLast(current)
  const letter = current ?? last
  const [height, setHeight] = useState<number | null>(null)
  const { screen } = props
  const widths = WIDTHS.map((each) => Math.min(each, screen.width - 2 * EDGE))
  const [usual = 0] = widths
  const [width, setWidth] = useState(usual)
  const [measured, setMeasured] = useState(screen)
  if (measured.width !== screen.width || measured.height !== screen.height) {
    setMeasured(screen)
    setWidth(usual)
    setHeight(null)
  }
  const measure = (words: HTMLDivElement | null) => {
    if (!words) return
    const needed = Math.ceil(words.getBoundingClientRect().height) + 2
    const wider = widths.find((each) => each > width)
    if (needed > heightFor(width / UNIT) * UNIT && wider !== undefined) setWidth(wider)
    else setHeight(needed)
  }
  if (!held || !letter) return null
  if (height === null) {
    return (
      <div className="letter-measure" aria-hidden inert style={{ width }} ref={measure}>
        <div className="letter-text">
          <LetterWords letter={letter} book={props.book} question={null} answer={null} isGone={false} problem={null} signature="" {...NOTHING} />
        </div>
      </div>
    )
  }
  const high = Math.min(screen.height - 2 * EDGE, Math.max(Math.round(heightFor(width / UNIT) * UNIT), height))
  const rect = { width, height: high, left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - high) / 2) }
  return <Sheet key={`${String(width)} ${String(high)}`} {...props} held={held} letter={letter} isListed={current !== undefined} rect={rect} />
}

const nothing = () => undefined
const NOTHING = { onAsk: nothing, onAnswer: nothing, onSharing: nothing, onPutBack: nothing, onSink: nothing, onDismiss: nothing, onWritten: nothing }

interface SheetProps extends LetterPaperProps {
  held: NonNullable<LettersState['held']>
  letter: LetterView
  /** The letter still waits for an answer. */
  isListed: boolean
  rect: Rect
}

function Sheet({ ref, engine, screen, letters, book, signature, announce, held, letter, isListed, rect }: SheetProps) {
  const { view, model } = letters
  const { phase, slot } = held
  const { width, height } = rect
  const isLeaving = phase === 'back' || phase === 'away'
  const [question, setQuestion] = useState<LetterQuestion | null>(null)
  const [answer, setAnswer] = useState<LetterAnswer | null>(null)
  const [isWritten, setIsWritten] = useState(false)
  const [isShut, setIsShut] = useState(false)
  const [isCard, setIsCard] = useState(false)
  const [isStill, setIsStill] = useState(false)
  const [isTearing, setIsTearing] = useState(false)
  const paper = useRef<Paper | null>(null)
  const text = useRef<HTMLDivElement>(null)
  const problem = say(view.problem?.message)
  // The server refused the answer, so the reader can give another one.
  if (answer !== null && isListed && !letter.isBusy && problem !== null) {
    setAnswer(null)
    setQuestion(null)
    setIsWritten(false)
  }
  const name = nameIn(letter)
  const friend = book.friends.cards.find(({ address, condition }) => address === letter.address && condition !== 'SENT')
  const isAnswered = answer !== null && !isListed && phase === 'open'
  // The list of the friends can come a moment after the list of the letters.
  const isGone = !isListed && phase === 'open' && (answer === null || (answer === 'accept' && isWritten && !friend))

  const latest = useLatest({
    onStill: (now: boolean) => {
      setIsStill(now)
      if (now && !isCard && !isLeaving) envelopeOf(paper.current)?.unfold()
    },
    onGone: () => {
      // The rack shows the letter from this frame on.
      envelopeOf(paper.current)?.hide()
      letters.onGone()
    },
    onWay: (value: number) => {
      engine?.objects.letters?.bringNear(value)
    },
    finish: () => {
      if (answer === 'accept') {
        announce(t('friends.letter.accepted.spoken', { name }))
        letters.becomeCard()
      } else if (answer === 'confirm') {
        announce(t('friends.letter.confirmed.spoken'))
        letters.sink()
      } else if (answer === 'put-away') letters.sink()
      else {
        announce(t('friends.letter.torn.spoken'))
        letters.tear()
      }
    },
    callBook: () => {
      if (friend) book.openForCard(friend.id)
      else letters.sink()
    },
  })
  // The pen or the pencil writes its last word before the sheet goes.
  const canFinish = isAnswered && isWritten && (answer !== 'accept' || friend !== undefined)
  useEffect(() => {
    if (canFinish) latest.finish()
  }, [canFinish, latest])
  useEffect(() => {
    if (problem !== null) announce(problem)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem])
  useEffect(() => {
    if (isGone) announce(t('friends.letter.gone'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGone])

  // The sheet goes into its envelope before the envelope moves or tears.
  // Before that, the rubber takes the last mark away.
  const isRubbing = useIsRubbing(engine)
  const isFolding = (isLeaving || phase === 'torn') && !isRubbing
  useEffect(() => {
    if (!isFolding) return
    const envelope = envelopeOf(paper.current)
    if (!envelope) {
      if (phase === 'torn') latest.onGone()
      return
    }
    playSound('paper')
    envelope.fold(phase === 'torn', () => {
      if (phase === 'torn') setIsTearing(true)
      else setIsShut(true)
    })
  }, [isFolding, phase, latest])
  useEffect(() => {
    const envelope = envelopeOf(paper.current)
    if (!isTearing || !envelope || !engine) return
    playSound('tear')
    const depth = depthOf(rect)
    envelope.tear((half) => {
      engine.objects.letters?.bringNear(Math.max(0, 1 - half.y / depth))
      engine.changeShadows()
    }, () => {
      latest.onGone()
    })
    // The size of a sheet never changes, see `LetterPaper`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTearing, engine, latest])

  // The other side of the sheet is the card of the friend. When it lies in front of the reader, the address book comes.
  const isFriend = phase === 'card'
  useEffect(() => {
    if (!isFriend) return
    playSound('paper')
    if (paper.current) paper.current.turnOver(() => { setIsCard(true) })
    else setIsCard(true)
  }, [isFriend])
  const canCallBook = isCard && isStill
  useEffect(() => {
    if (canCallBook) latest.callBook()
  }, [canCallBook, latest])

  // The sheet gets the focus and not its first word, so a key that repeats doesn't answer the letter.
  const focusKey = phase === 'open' ? `${question ?? ''} ${String(answer !== null)} ${String(isGone)}` : null
  useEffect(() => {
    if (focusKey !== null) text.current?.focus({ preventScroll: true })
  }, [focusKey])
  useImperativeHandle(ref, () => ({
    dismiss: () => {
      if (isGone) {
        letters.sink()
        return true
      }
      if (question === null) return false
      setQuestion(null)
      return true
    },
  }))

  const [flight] = useState(() => new Flight())
  const isAtRack = phase !== 'card' && phase !== 'away'
  useLayoutEffect(() => {
    flight.goTo(isAtRack)
  }, [flight, isAtRack])
  const [build] = useState(() => (materials: Materials) => {
    if (!engine) return { parts: [], dispose: () => undefined }
    const form = formOf(letter)
    const envelope = new Envelope3D({
      materials,
      motor: engine.motor,
      width: width / UNIT,
      height: height / UNIT,
      style: styleOf(form),
      seed: form.length + (form.codePointAt(form.length - 1) ?? 0),
      isSealed: engine.objects.letters?.isSealed(letter.id) ?? true,
      depth: () => depthOf(rect),
      onShow: (outline) => {
        const { current } = text
        if (current) current.style.clipPath = outline === null ? '' : outline.length === 0 ? 'inset(50%)' : `polygon(${outline.map(({ x, y }) => `${(x * UNIT).toFixed(1)}px ${(y * UNIT).toFixed(1)}px`).join(', ')})`
        engine.changeShadows()
      },
      onSheet: ({ x, y, z }) => {
        const place = engine.project(x, y, z)
        return { x: (place.x - rect.left) / UNIT, y: (place.y - rect.top) / UNIT }
      },
    })
    const own = () => engine.papers.all.find(({ group }) => group === envelope.parts[0]?.parent)
    return {
      parts: envelope.parts,
      dispose: () => {
        envelope.dispose()
        engine.objects.letters?.bringNear(0)
        engine.objects.addressBook.setCovered([])
      },
      onWay: (value: number) => {
        latest.onWay(value)
        // Only the rack is in the light of the room. The address book and the way down are near to the reader.
        envelope.comeNear(flight.isAtRack ? value : 1)
      },
      onPeek: (share: number) => { envelope.peek(share) },
      // The rack is behind the front edge of the bookcase, so the letter first comes straight to the reader.
      route: (value: number) => (flight.isAtRack ? fromWall(value) : { across: value, deep: value }),
      onPlace: () => {
        const sheet = own()
        const [now] = sheet?.covered ?? []
        if (!sheet || !now) return
        envelopes.set(sheet, envelope)
        // The words of the address book are over the whole 3D scene, so they have a hole behind the sheet.
        if (!engine.objects.addressBook.isHome) engine.objects.addressBook.setCovered([cornersOf(now)])
      },
    }
  })
  const poseOf = (scene: Engine): ScreenPose => {
    if (phase === 'card' && slot) return homeOf(slot, width, height)
    if (phase === 'away') return { x: rect.left + width / 2, y: window.innerHeight + height, scale: 1, angle: 0.12, z: Z }
    return rackPose(scene, letter.id, rect)
  }
  const cover = (outline: readonly Point[] | null) => {
    if (text.current) text.current.style.clipPath = cutOut(rect, { x: rect.left + width / 2, y: rect.top + height / 2, angle: 0, scaleX: 1, scaleY: 1 }, outline ? [outline] : [])
  }
  const words = { letter, book, question, answer, isGone, problem, signature }
  return (
    <PaperLayer engine={engine} className="friend-card letter" isOpen={!isShut && !(isLeaving && !engine) && !(phase === 'card' && slot !== null)} rect={rect} unit={UNIT} z={Z} home={poseOf} build={build} handleRef={paper} onStill={latest.onStill} onGone={latest.onGone}>
      <RubberPaper engine={engine} unit={planBook(screen.width, screen.height).unit} z={Z} waits={false} onPlace={cover}>
      <div ref={text} className="letter-text" role="group" tabIndex={-1} aria-label={letter.address === null ? t('friends.letter.plain.spoken') : t('friends.letter.spoken', { name })} aria-busy={answer !== null} inert={phase !== 'open'}>
        {isCard && friend ? (
          <FriendSide card={friend} />
        ) : (
          <LetterWords
            {...words}
            onAsk={setQuestion}
            onAnswer={(next) => {
              model.dismissProblem()
              setAnswer(next)
              if (next === 'accept') playSound('pen')
              send(next, letter, letters, book)
            }}
            onWritten={() => { setIsWritten(true) }}
            onSharing={letters.showSharing}
            onPutBack={letters.putBack}
            onSink={letters.sink}
            onDismiss={() => { model.dismissProblem() }}
          />
        )}
      </div>
      </RubberPaper>
    </PaperLayer>
  )
}

function send(answer: LetterAnswer, letter: LetterView, { model }: LettersState, { sharing, sharingModel }: AddressBookState) {
  const { id, newLock } = letter
  switch (answer) {
    case 'accept':
      // The boxes are on the sheet, so the reader saw them.
      if (sharing.mustReview) sharingModel.confirm()
      model.accept(id, newLock?.offeredKeyId)
      break
    case 'decline':
      model.decline(id)
      break
    case 'block':
    case 'block-domain':
      model.blockSender(id, answer === 'block-domain')
      break
    case 'remove':
      model.endContact(id)
      break
    case 'confirm':
      if (newLock) model.confirmLock(id, newLock.offeredKeyId)
      break
    case 'put-away':
      model.putAway(id)
  }
}

/** Where the way of the paper begins or ends. */
class Flight {
  isAtRack = true

  goTo(isAtRack: boolean) {
    this.isAtRack = isAtRack
  }
}

const envelopes = new WeakMap<Paper, Envelope3D>()
const envelopeOf = (paper: Paper | null) => (paper ? (envelopes.get(paper) ?? null) : null)

/** How far a part goes until it is below the window, with the open flap above the envelope. In units of the sheet. */
const depthOf = ({ top, height }: Rect) => (window.innerHeight - top + height * ENVELOPE.flap) / UNIT + 3 * MARGIN

const cornersOf = ({ left, top, width, height }: Rect) => outlineOf([{ x: left, y: top }, { x: left + width, y: top }, { x: left, y: top + height }, { x: left + width, y: top + height }])

/** The place of the envelope of the rack on the window. A high sheet lies back until it looks as high as this envelope. */
function rackPose(scene: Engine, id: string, { width, height }: Rect): ScreenPose {
  const place = scene.objects.letters?.placeOf(id)
  // `useLetters` opens no letter in a room without the rack.
  if (!place) throw new Error('This room has no rack with letters.')
  const left = scene.project(place.x - ENVELOPE.width / 2, place.y, place.z)
  const right = scene.project(place.x + ENVELOPE.width / 2, place.y, place.z)
  const edge = 2 * MARGIN * UNIT
  const scale = (right.x - left.x) / (width + edge)
  return { x: (left.x + right.x) / 2, y: left.y, scale, angle: 0, z: place.z, flat: Math.min(1, ((width + edge) * LEAST) / (height + edge)) }
}
