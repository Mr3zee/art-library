import type { AddressCardView, InviteLinkView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { tokens } from '../../design/design.ts'
import { formats, say, t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { PAGE_Z } from '../papers/StampTool.ts'
import { cutOut } from '../papers/cutOut.ts'
import type { Rect } from '../papers/rect.ts'
import { useLatest } from '../../useLatest.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'
import { useNight } from '../useNight.ts'
import { arrivedRooms, countLines, EMPTY_CARD, fillRooms, findByLetter, followCards, followPage, isAtRight, lastSpread, layOutPages, LINE, listRooms, pagesOfSpread, spreadOfPage, type AddressPages, type HiddenPart, type Leaf, type PlacedCard, type Tab } from './addressPages.ts'
import { BLANK, buildFace, CALLING_CARD, CARD_WIDTH, CARD_X, facesOf, pagesOn, POCKET, sidesOf } from './bookFaces.ts'
import { BOOK, placeTab, planBook, SIDES, TAB, type BookPlan, type Side } from './bookPlan.ts'
import { CallingCard } from './CallingCard.tsx'
import { EmptyCard } from './EmptyCard.tsx'
import { FriendCard, type Farewell } from './FriendCard.tsx'
import { focusOfInvite, nameOnCard, sortNameOf, speakCard, stateOf, writtenState } from './friendTexts.ts'
import { HiddenPage } from './HiddenPage.tsx'
import { useIsRubbing } from './inkRubber.ts'
import { PocketPage } from './PocketPage.tsx'
import { pointOn, transformTo } from './quad.ts'
import { RubberPaper } from './RubberPaper.tsx'
import { SharingCard, type SharingPart } from './SharingCard.tsx'
import { STRIPS, TurningLeaf } from './TurningLeaf.ts'
import type { AddressBookState } from './useAddressBook.ts'
import { WordStrips } from './wordStrips.ts'
import '../papers/papers.css'
import './friends.css'

// The letters have the script of the address book: an accepted letter always needs its pages.
export { LetterPaper } from './LetterPaper.tsx'

export interface BookHandle {
  /** Puts the card back that is out of its slits. @returns `false` when no card is out */
  dismiss: () => boolean
  /** @returns `true` when the key did something */
  press: (key: string) => boolean
}

export interface BookPagesProps {
  ref: Ref<BookHandle>
  engine: Engine | null
  book: AddressBookState
  screen: { width: number; height: number }
  announce: (text: string) => void
  /** The place on the window for the card of `book.arriving`, when its page is open. */
  onSlot?: (slot: Rect) => void
}

/** The sizes of the words on a card in its slits, in CSS pixels. `friends.css` gets them from here, and the layout counts with them. */
const TEXT = tokens['size.address-text']
const WORDS = { pad: 6, side: 8, name: TEXT * 1.14, nameRow: Math.round(TEXT * 1.36), line: Math.round(TEXT * 1.07), address: TEXT * 0.93, state: TEXT * 0.89 }

const LEAF_SIDES = ['front', 'back'] as const
type LeafSide = (typeof LEAF_SIDES)[number]

interface Taken {
  id: string
  /** The card as it was. A removed friend isn't in the list any more, and the torn card still has the words. */
  card: AddressCardView
  asks: Farewell | null
  isTorn: boolean
  /** The rubber took the request away. The card is blank, and it stays in its slits until the next opening. */
  isRubbed: boolean
  isOpen: boolean
}

/** A card without a friend: an empty one, or a calling card. */
type Loose =
  | { kind: 'empty'; isOpen: boolean }
  /** @property invite a card of the list, or `null` for a blank one */
  | { kind: 'calling'; invite: InviteLinkView | null; asks: boolean; isTorn: boolean; isOpen: boolean }

/** The cards of the open book in their places. */
interface Contents {
  cards: readonly AddressCardView[]
  hidden: readonly HiddenPart[]
  /** The tabs from the opening of the book, after a card or a list came into it. */
  tabs?: readonly Tab[]
}

/** The pages before a new card or a new list came. They are visible until the leaf covers them. */
interface OldPages {
  laid: AddressPages
  /** The address on the first empty card. */
  written: string | null
}


let context: CanvasRenderingContext2D | null = null

/** The width of a text without kerning, so the count of the lines is never too small. */
const measureWith = (font: string) => {
  context ??= document.createElement('canvas').getContext('2d')
  const widths = new Map<string, number>()
  return (letter: string) => {
    let width = widths.get(letter)
    if (width === undefined) {
      if (context) context.font = font
      width = context?.measureText(letter).width ?? 8
      widths.set(letter, width)
    }
    return width
  }
}

function layOut({ cards, hidden, tabs }: Contents, blocks: AddressBookState['friends']['blocks'], plan: BookPlan, isSplit: boolean): AddressPages {
  const inner = CARD_WIDTH * plan.unit - 2 * WORDS.side - 1
  const [name, address, state] = [
    measureWith(`${String(WORDS.name)}px "${tokens['font.typewriter']}"`),
    measureWith(`${String(WORDS.address)}px "${tokens['font.print']}"`),
    measureWith(`${String(WORDS.state)}px "${tokens['font.print']}"`),
  ]
  const texts = cards.map((card) => {
    const [shownName, words] = [nameOnCard(card), writtenState(card)]
    const lines = countLines(card.address, inner, address) + (words === null ? 0 : countLines(words, inner * 0.8, state))
    return { id: card.id, sortName: sortNameOf(card), height: 2 * WORDS.pad + (shownName === null ? 0 : WORDS.nameRow * countLines(shownName, inner * 0.8, name)) + WORDS.line * lines }
  })
  const empty = 2 * WORDS.pad + 2 * WORDS.nameRow
  const laid = layOutPages({ cards: texts, hidden, blocks, empty, isSplit }, plan.height, formats().compare)
  return tabs ? { ...laid, tabs: followCards(tabs, laid.letters, formats().compare) } : laid
}

/** The sizes that the styles of the pages count with. */
const stylesOf = (plan: BookPlan) => ({
  '--mm': `${String(plan.unit)}px`,
  '--card-left': String(CARD_X.fold),
  '--card-edge': String(CARD_X.edge),
  '--pocket': String(POCKET.height),
  '--pocket-foot': String(POCKET.bottom),
  '--name': `${String(WORDS.name)}px`,
  '--name-row': `${String(WORDS.nameRow)}px`,
  '--line': `${String(LINE.hidden - 2)}px`,
  '--room-line': `${String(LINE.room)}px`,
  '--note-line': `${String(LINE.note)}px`,
  '--address': `${String(WORDS.address)}px`,
  '--state': `${String(WORDS.state)}px`,
  '--row': `${String(WORDS.line)}px`,
  '--pad': `${String(WORDS.pad)}px ${String(WORDS.side)}px`,
}) as CSSProperties

type SharingPageProps = Pick<BookPagesProps, 'book' | 'announce'> & { plan: BookPlan; part: SharingPart }

/** The page with the card "What friends see", or with a part of it. */
function SharingPage({ book: { friends, sharing, sharingModel }, plan, part, announce }: SharingPageProps) {
  return (
    <>
      {/* One page in a narrow window doesn't show the cover. */}
      {part !== 'rooms' && !plan.hasTwoPages && !friends.otherInstancesAllowed && <p className="book-pencil">{t('friends.book.alone')}</p>}
      {part !== 'rooms' && friends.failure && <p className="book-pencil">{t('friends.book.old')}</p>}
      <SharingCard sharing={sharing} model={sharingModel} part={part} hasFriends={friends.cards.some(({ condition }) => condition !== 'SENT')} announce={announce} />
    </>
  )
}

/** The open address book. The card "What friends see" is measured first: on a small page, it needs two leaves. Its parts keep their pages while the book is open. */
export function BookPages(props: BookPagesProps) {
  const { book, screen, announce } = props
  const { isLoaded } = book.sharing
  const plan = useMemo(() => planBook(screen.width, screen.height), [screen.width, screen.height])
  const [known, setKnown] = useState<{ plan: BookPlan; isLoaded: boolean; isSplit: boolean } | null>(null)
  const { width, height } = plan
  const measure = (page: HTMLDivElement | null) => {
    if (page) setKnown({ plan, isLoaded, isSplit: page.scrollHeight > page.clientHeight })
  }
  return (
    <>
      {(known?.plan !== plan || known.isLoaded !== isLoaded) && (
        <div className="address-book book-measure" aria-hidden inert style={stylesOf(plan)}>
          <div className="book-side" style={{ position: 'absolute', width, height }}>
            <div ref={measure} className="book-page" data-kind="sharing">
              <SharingPage book={book} plan={plan} part="all" announce={announce} />
            </div>
          </div>
        </div>
      )}
      {known && <Pages {...props} plan={plan} isSplit={known.isSplit} />}
    </>
  )
}

/** The words on the pages, and the card that the reader took out. The paper is in `objects/AddressBook.ts`. */
function Pages({ ref, engine, book, plan, isSplit, announce, onSlot }: BookPagesProps & { plan: BookPlan; isSplit: boolean }) {
  const { friends, friendsModel, invites, invitesModel, sharing, sharingModel, isOpen, arriving } = book
  const { hasTwoPages } = plan
  // The places on the pages stay while the book is open: a torn card leaves its slits empty. Only a card that the reader sent and a room that
  // came late give new places, and a leaf turns to them.
  const [start, setStart] = useState<Contents>(() => ({ cards: friends.cards.filter(({ id }) => id !== arriving), hidden: listRooms(sharing.hidden) }))
  const isEmpty = start.cards.length === 0
  const arrivedFonts = useArrivedFonts()
  // The lines of the cards have other lengths with other letters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const laid = useMemo(() => layOut(start, friends.blocks, plan, isSplit), [start, friends.blocks, plan, isSplit, arrivedFonts])
  const { pages } = laid
  const [page, setPage] = useState(() => {
    const first = pages.findIndex(({ kind }) => kind === 'cards')
    return book.isAtSharing ? pages.findIndex(({ kind }) => kind === 'sharing') : sharing.mustReview && !isEmpty && arriving === null ? 1 : first
  })
  if (page >= pages.length) setPage(pages.length - 1)
  const sharingPage = pages.findIndex(({ kind }) => kind === 'sharing')
  // Another window has another number of pages, and the reader stays at the same one.
  const [wasSplit, setWasSplit] = useState(isSplit)
  if (wasSplit !== isSplit) {
    setWasSplit(isSplit)
    if (page > sharingPage) setPage(page + (isSplit ? 1 : -1))
  }
  const last = lastSpread(pages.length, hasTwoPages)
  const spread = Math.min(last, spreadOfPage(page, hasTwoPages))
  /** The leaf that turns now comes from this pair of pages. */
  const [turn, setTurn] = useState<{ from: number; to: number; old: OldPages | null; isForward: boolean } | null>(null)
  const { from, to, isForward } = turn ?? { from: spread, to: spread, isForward: true }
  const [low, high] = isForward ? [from, to] : [to, from]
  const old = turn?.old ?? null
  /** The reader turns leaf after leaf, faster than a leaf lies down. Each press turns a leaf of its own. */
  const [isLeafByLeaf, setIsLeafByLeaf] = useState(false)
  const [taken, setTaken] = useState<Taken | null>(null)
  const [loose, setLoose] = useState<Loose | null>(null)
  const isCardOut = taken?.isOpen === true || loose?.isOpen === true || arriving !== null
  /** The card is on its way to the friend, or the book must tell why it wasn't sent, also after the reader closed the book. */
  const [isSending, setIsSending] = useState(() => friends.draft.phase === 'SENDING' || (friends.draft.phase === 'CHECKING' && friends.problem !== null))
  const [rubbed, setRubbed] = useState<ReadonlySet<string>>(new Set())
  const [hasOpened, setHasOpened] = useState(!engine)
  const [lastFound, setLastFound] = useState<string | null>(null)
  const isNight = useNight(engine)
  /** The rubber works on a page. The leaf, the book, and the cards wait until the ink is gone. */
  const isRubbing = useIsRubbing(engine)
  const waitingStep = useRef<(() => void) | null>(null)
  /** @returns `true` when the step waits for the rubber */
  const mustWait = (step: () => void) => {
    if (isRubbing) waitingStep.current = step
    return isRubbing
  }
  useEffect(() => {
    if (isRubbing) return
    const { current: step } = waitingStep
    waitingStep.current = null
    step?.()
  }, [isRubbing])

  const cardOf = (id: string) => friends.cards.find((card) => card.id === id)
  /** The request is gone, or the answer of the server isn't there yet. When the other person was faster, the card is a friend now. */
  const isBlank = (id: string) => rubbed.has(id) && (cardOf(id)?.condition ?? 'SENT') === 'SENT' && !friends.problem
  const gone = start.cards.filter(({ id }) => !cardOf(id) && !rubbed.has(id)).map(({ id }) => id).join('\n')
  const takenId = taken?.id
  const isTaken = taken !== null || loose !== null
  const hasNoBlank = invites.limitReason !== null || (loose?.kind === 'calling' && loose.invite === null)
  const missing = useMemo(() => new Set([...gone.split('\n'), ...(takenId === undefined ? [] : [takenId]), ...(arriving === null ? [] : [arriving]), ...(hasNoBlank ? [CALLING_CARD] : [])]), [gone, takenId, arriving, hasNoBlank])
  const { left: leftPage } = pagesOfSpread(spread, hasTwoPages)
  const shownPages = [leftPage, pagesOfSpread(spread, hasTwoPages).right]

  /** What the reader wants now. A leaf reads it when it lies, because a press during its turn waits until then. */
  const wish = useRef({ spread, isLeafByLeaf })
  useLayoutEffect(() => {
    wish.current = { spread, isLeafByLeaf }
  })
  const body = engine?.objects.addressBook
  useLayoutEffect(() => {
    body?.setPlan(plan)
  }, [body, plan])
  const turned = useMemo(() => ({ low: old && isForward ? old.laid : laid, high: old && !isForward ? old.laid : laid }), [old, laid, isForward])
  const elements = useRef<Partial<Record<Side, HTMLDivElement | null>>>({})
  const strips = useRef<Record<LeafSide, WordStrips | null>>({ front: null, back: null })
  // The strips show what the page of the leaf shows now, so each new picture of the page makes them again.
  useLayoutEffect(() => {
    for (const side of LEAF_SIDES) strips.current[side]?.fill(turn && body ? (elements.current[side] ?? null) : null, STRIPS)
  })
  useLayoutEffect(() => {
    if (!engine || !body) return
    const faces = facesOf(turned, low, high, plan, missing)
    const isTurning = faces.front !== null || faces.back !== null
    body.setPages({ left: buildFace(faces.left, true), right: buildFace(faces.right, false) }, isTurning ? new TurningLeaf(faces, engine.materials.bookPaper) : null, to / Math.max(1, last))
  }, [engine, body, turned, low, high, to, plan, missing, last])
  useLayoutEffect(() => {
    if (!body || !turn) return
    body.turnLeaf(turn.isForward, turn.to / Math.max(1, last), () => {
      const { to: lying } = turn
      const { spread: wanted, isLeafByLeaf: isOneByOne } = wish.current
      // The next leaf begins at once, from the pages that lie open now. The page below the leaf gets its new words in the same picture.
      flushSync(() => {
        setTurn(wanted === lying ? null : { from: lying, to: isOneByOne ? lying + Math.sign(wanted - lying) : wanted, old: null, isForward: wanted > lying })
      })
    })
    // The number of the pages can change during a turn. The leaf goes on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, turn])
  useEffect(() => {
    body?.hurry(turn !== null && turn.to !== spread)
  }, [body, turn, spread])
  /** The rooms that came after the book opened. Their lists come onto the pages behind a leaf that turns, so no word and no card jumps. */
  const arrived = arrivedRooms(start.hidden, sharing.hidden)
  const waiting = shownPages.find((index) => {
    const leaf = index === null ? undefined : pages[index]
    return leaf?.kind === 'hidden' && leaf.parts.some(({ wing, items }) => items === null && arrived.includes(wing))
  }) ?? null
  /** @param aim the page to turn to, in the pages of now */
  const turnToRooms = (aim: number, isForward: boolean) => {
    const next: Contents = { ...start, hidden: fillRooms(start.hidden, sharing.hidden, new Set(waiting === null ? [] : arrived)), tabs: laid.tabs }
    const at = followPage(aim, pages, layOut(next, friends.blocks, plan, isSplit).pages)
    setStart(next)
    setPage(at)
    if (engine) setTurn({ from: spread, to: spreadOfPage(at, hasTwoPages), old: { laid, written: null }, isForward })
  }
  /** @param aim the page that the reader wants. Without it, it is the next page in the direction of the turn. */
  const goTo = (next: number, aim?: number) => {
    if (mustWait(() => { steps.goTo(next, aim) })) return
    const target = Math.max(0, Math.min(last, next))
    setIsLeafByLeaf(Math.abs(target - spread) === 1 && (turn === null || isLeafByLeaf || turn.to === spread))
    if (target === spread) return
    const isForward = target > spread
    if (arrived.length > 0 && turn === null) {
      const { left, right } = pagesOfSpread(target, hasTwoPages)
      turnToRooms(aim ?? (isForward ? (left ?? right) : Math.min(right, pages.length - 1)), isForward)
      return
    }
    setPage(hasTwoPages ? 2 * target : target)
    if (engine && turn === null) setTurn({ from: spread, to: target, old: null, isForward })
  }

  const { width, height } = plan
  useLayoutEffect(() => {
    if (!body) return
    return body.listen({
      onPlace: (places, isStill) => {
        for (const side of SIDES) {
          const element = elements.current[side]
          if (!element) continue
          const { quad, strips: flat, isVisible: isShown, holes } = places[side]
          if (flat && (side === 'front' || side === 'back')) strips.current[side]?.place(isShown ? flat : [], width, height, holes)
          const isVisible = isShown && !flat
          const visibility = isVisible ? 'visible' : 'hidden'
          if (element.style.visibility !== visibility) element.style.visibility = visibility
          if (!isVisible) continue
          const [corner] = quad
          element.style.transform = isStill ? `translate(${String(Math.round(corner.x))}px, ${String(Math.round(corner.y))}px)` : transformTo(width, height, quad)
          // The page turns and comes nearer, so the holes have to be on the page and not on the window.
          const onPage = pointOn(width, height, quad)
          const clip = cutOut({ width, height }, { x: width / 2, y: height / 2, angle: 0, scaleX: 1, scaleY: 1 }, holes.map((hole) => hole.map(onPage)))
          if (element.style.clipPath !== clip) element.style.clipPath = clip
        }
      },
      onOpen: () => {
        setHasOpened(true)
      },
      onHome: book.onHome,
    })
  })
  useEffect(() => {
    if (isOpen) body?.open()
    // The card that is out goes into its slits first.
    else if (!isTaken && !isRubbing) body?.close()
  }, [body, isOpen, isTaken, isRubbing])

  // The first card, or the first box, gets the focus when the book is open.
  const root = useRef<HTMLDivElement>(null)
  const wantsFocus = useRef<string | null>(isEmpty ? EMPTY_CARD : '')
  useEffect(() => {
    const { current } = wantsFocus
    // The pages take the focus again when the card is on its way into its slits.
    if (current === null || !hasOpened || turn || !isOpen || isCardOut) return
    wantsFocus.current = null
    const chosen = current === '' ? null : root.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(current)}"]`)
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(`.book-side:not([inert]) ${selector}`)
    ;(chosen ?? find(`[data-card]:not([data-card="${EMPTY_CARD}"])`) ?? find(':is([data-card], [role="switch"], .book-foot button)'))?.focus({ preventScroll: true })
  })

  const putBack = () => {
    if (!taken || taken.isTorn || taken.isRubbed) return
    wantsFocus.current = taken.id
    setTaken({ ...taken, isOpen: false, asks: null })
  }
  const take = (card: AddressCardView) => {
    if (mustWait(() => { steps.take(card) })) return
    if (!isTaken) setTaken({ id: card.id, card, asks: null, isTorn: false, isRubbed: false, isOpen: true })
  }
  if (!isOpen && taken?.isOpen && !taken.isTorn && !taken.isRubbed) setTaken({ ...taken, isOpen: false, asks: null })
  const takeEmpty = () => {
    if (mustWait(() => { steps.takeEmpty() })) return
    if (isTaken || isSending) return
    friendsModel.clearDraft()
    setLoose({ kind: 'empty', isOpen: true })
  }
  const takeCalling = (invite: InviteLinkView | null) => {
    if (mustWait(() => { steps.takeCalling(invite) })) return
    if (isTaken) return
    invitesModel.dismissProblem()
    setLoose({ kind: 'calling', invite, asks: false, isTorn: false, isOpen: true })
  }
  /** The steps as they are when the rubber is done. */
  const steps = useLatest({ goTo, take, takeEmpty, takeCalling })
  const putLooseBack = () => {
    if (!loose || (loose.kind === 'calling' && loose.isTorn)) return
    wantsFocus.current = loose.kind === 'empty' ? EMPTY_CARD : loose.invite ? focusOfInvite(loose.invite.id) : CALLING_CARD
    setLoose(loose.kind === 'empty' ? { ...loose, isOpen: false } : { ...loose, isOpen: false, asks: false })
  }
  if (!isOpen && loose?.isOpen && !(loose.kind === 'calling' && loose.isTorn)) setLoose({ ...loose, isOpen: false })
  // The answer came after its card was back in the pocket. Nobody can read the link then.
  const isLinkLeft = invites.newLink != null && loose?.kind !== 'calling'
  useEffect(() => {
    if (isLinkLeft) invitesModel.putAwayNewLink()
  }, [isLinkLeft, invitesModel])

  /** The card goes into its slits at once. Its way is the same for each answer (P-046). */
  const send = () => {
    if (sharing.mustReview) sharingModel.confirm()
    setIsSending(true)
    friendsModel.sendRequest()
    putLooseBack()
  }
  /** A leaf turns to the page of the new card, also when it is the same pair of pages. So no card jumps to its new place. */
  const showSent = (address: string) => {
    setIsSending(false)
    friendsModel.clearDraft()
    const sent = friends.cards.find((card) => card.address === address)
    if (!sent) return
    const next: Contents = { cards: friends.cards, hidden: start.hidden, tabs: laid.tabs }
    const at = layOut(next, friends.blocks, plan, isSplit).pages.findIndex((leaf) => leaf.kind === 'cards' && leaf.cards.some(({ id }) => id === sent.id))
    setStart(next)
    setPage(at)
    setRubbed(new Set())
    wantsFocus.current = sent.id
    if (engine) setTurn({ from: spread, to: spreadOfPage(at, hasTwoPages), old: { laid, written: address }, isForward: spreadOfPage(at, hasTwoPages) >= spread })
    announce(t('friends.new.sent.spoken', { address }))
  }
  /** The card of a new friend comes from a letter. The leaf turns to its page first, as for a sent card. */
  const [hasPlace, setHasPlace] = useState(false)
  const needsPlace = arriving !== null && !hasPlace && hasOpened && isOpen && turn === null
  const makePlace = () => {
    const next: Contents = { cards: friends.cards, hidden: start.hidden, tabs: laid.tabs }
    const at = layOut(next, friends.blocks, plan, isSplit).pages.findIndex((leaf) => leaf.kind === 'cards' && leaf.cards.some(({ id }) => id === arriving))
    setHasPlace(true)
    if (at < 0) return
    setStart(next)
    setPage(at)
    wantsFocus.current = arriving
    if (engine) setTurn({ from: spread, to: spreadOfPage(at, hasTwoPages), old: { laid, written: null }, isForward: spreadOfPage(at, hasTwoPages) >= spread })
  }
  const isPlaceOpen = arriving !== null && hasPlace && turn === null
  const isAnswered = isSending && hasOpened && isOpen && !isTaken && !isRubbing && turn === null && friends.draft.phase !== 'SENDING'
  /** The reader looks at the place of a room that is there now. */
  const isListReady = waiting !== null && hasOpened && isOpen && !isTaken && !isCardOut && !isRubbing && !isSending && turn === null
  const latest = useLatest({
    makePlace,
    showList: () => {
      if (waiting === null) return
      wantsFocus.current = ''
      turnToRooms(waiting, true)
    },
    tellPlace: () => {
      if (arriving !== null) onSlot?.(slotOf(arriving))
    },
    onAnswer: () => {
      const { phase, recipient } = friends.draft
      if (phase === 'SENT') {
        showSent(recipient ?? '')
        return
      }
      // The own library refused it. The card comes back with the reason.
      setIsSending(false)
      setLoose({ kind: 'empty', isOpen: true })
    },
  })
  useEffect(() => {
    if (isAnswered) latest.onAnswer()
  }, [isAnswered, latest])
  useEffect(() => {
    if (isListReady) latest.showList()
  }, [isListReady, latest])
  useEffect(() => {
    if (needsPlace) latest.makePlace()
  }, [needsPlace, latest])
  useEffect(() => {
    if (isPlaceOpen) latest.tellPlace()
  }, [isPlaceOpen, latest])
  const jump = (letter: string): boolean => {
    const found = findByLetter(start.cards.filter(({ id }) => cardOf(id)).map((card) => ({ id: card.id, sortName: sortNameOf(card) })), letter, lastFound, formats().compare)
    if (found === null) return false
    const at = pages.findIndex((leaf) => leaf.kind === 'cards' && leaf.cards.some(({ id }) => id === found))
    setLastFound(found)
    wantsFocus.current = found
    goTo(spreadOfPage(at, hasTwoPages), at)
    return true
  }
  useImperativeHandle(ref, () => ({
    dismiss: () => {
      if (!isTaken) return false
      putBack()
      putLooseBack()
      return true
    },
    press: (key) => {
      if (isTaken || !isOpen) return false
      const turns: Record<string, number> = { ArrowRight: spread + 1, PageDown: spread + 1, ArrowLeft: spread - 1, PageUp: spread - 1, Home: 0, End: last }
      const next = turns[key]
      if (next !== undefined) {
        wantsFocus.current = ''
        goTo(next)
        return true
      }
      return /^[\p{L}\p{N}]$/u.test(key) && jump(/\p{L}/u.test(key) ? key : '#')
    },
  }))

  /** The second press. */
  const end = () => {
    if (!taken?.asks || taken.isTorn || taken.isRubbed) return
    if (taken.asks === 'rub') {
      friendsModel.cancelRequest(taken.id)
      setRubbed(new Set([...rubbed, taken.id]))
      setTaken({ ...taken, isRubbed: true })
      return
    }
    if (taken.asks === 'block') friendsModel.blockAddress(taken.card.address)
    else friendsModel.removeFriend(taken.id)
    wantsFocus.current = ''
    setTaken({ ...taken, isTorn: true })
  }

  const cardButton = ({ id, top, height }: PlacedCard) => {
    const card = cardOf(id)
    if (!card || isBlank(id)) return null
    const [name, state] = [nameOnCard(card), writtenState(card)]
    return (
      <button
        key={id}
        type="button"
        className="book-card"
        data-card={id}
        data-pencil={name === null}
        data-away={id === takenId || id === arriving}
        aria-label={speakCard(card)}
        style={{ top, height }}
        onClick={() => {
          take(card)
        }}
      >
        {name !== null && <span className="book-name" dir="auto">{name}</span>}
        <span className="book-address">{card.address}</span>
        {state !== null && <span className="book-state">{state}</span>}
      </button>
    )
  }

  /** The first card of the pile. It has the address of a request on its way. */
  const emptyButton = ({ top, height }: PlacedCard, written: string | null) => {
    const isAlone = !friends.otherInstancesAllowed
    return (
      <button key={EMPTY_CARD} type="button" className="book-card" data-card={EMPTY_CARD} data-empty data-pencil aria-disabled={written !== null} style={{ top, height }} onClick={takeEmpty}>
        {written === null ? (
          <>
            <span className="book-line" aria-hidden />
            <span className="book-state">{t(isAlone ? 'friends.new.take.alone' : 'friends.new.take')}</span>
          </>
        ) : (
          <>
            <span className="book-address">{written}</span>
            <span className="book-state">{t('friends.new.on-its-way')}</span>
          </>
        )}
      </button>
    )
  }

  const contentOf = (leaf: Leaf | undefined, isOld: boolean): ReactNode => {
    switch (leaf?.kind) {
      case undefined:
        return null
      case 'cover':
        return (
          <PocketPage
            friends={friends}
            invites={invites}
            outId={loose?.kind === 'calling' ? (loose.invite?.id ?? null) : null}
            onTake={takeCalling}
          />
        )
      case 'sharing':
        return <SharingPage book={book} plan={plan} part={isSplit ? 'facts' : 'all'} announce={announce} />
      case 'rooms':
        return <SharingPage book={book} plan={plan} part="rooms" announce={announce} />
      case 'hidden':
        return <HiddenPage parts={leaf.parts} sharing={sharing} model={sharingModel} />
      case 'cards':
        return (
          <>
            {leaf.isNobody && (
              <div className="book-nobody">
                <h2>{t('friends.book.nobody')}</h2>
                <p>{t('friends.book.nobody.text')}</p>
              </div>
            )}
            {leaf.cards.map((card) => (card.id === EMPTY_CARD ? emptyButton(card, isOld ? (old?.written ?? null) : isSending ? friends.draft.recipient ?? null : null) : cardButton(card)))}
          </>
        )
      case 'blocked':
        return (
          <div className="book-list">
            {leaf.isFirst && <h2>{t('friends.blocked.title')}</h2>}
            {leaf.blocks.length === 0 && <p>{t('friends.blocked.nobody')}</p>}
            <ul>
              {leaf.blocks.map(({ id, address, domain }) => {
                const shown = address ?? t('friends.blocked.domain', { domain: domain ?? '' })
                return (
                  <li key={id}>
                    <span className="book-address">{shown}</span>
                    <button type="button" className="paper-word" aria-label={t('friends.blocked.strike.spoken', { address: shown })} onClick={() => { friendsModel.unblock(id) }}>
                      {t('friends.blocked.strike')}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
    }
  }

  const { page: pageOf, hasTab } = sidesOf(low, high, hasTwoPages, old !== null)
  const tabMm = TAB.out / BOOK.width
  const sideOf = (side: Side) => {
    const index = pageOf[side]
    const isLeftHand = side === 'left' || side === 'back'
    const { pages, tabs } = pagesOn(side, turned)
    // Only the pages that lie take a press.
    const isActive = !turn && isOpen && !isCardOut && (side === 'left' || side === 'right')
    if (index === null && !(isLeftHand && tabs.length > 0 && (side === 'left' || turn))) return null
    return (
      <div
        key={side}
        ref={(element) => { elements.current[side] = element }}
        className="paper book-side"
        data-layer
        data-side={side}
        data-plain={!engine}
        data-night={isNight}
        inert={!isActive}
        style={{ width, height }}
      >
        <div className="book-page" data-hand={isLeftHand ? 'left' : 'right'} data-kind={index === null ? undefined : pages[index]?.kind}>
          {index !== null && contentOf(pages[index], old !== null && pages === old.laid.pages)}
        </div>
        {index !== null && (
          <div className="book-foot">
            {(isLeftHand || !hasTwoPages) && index > 0 && <button type="button" className="paper-word" data-quiet onClick={() => { goTo(spread - 1) }}>{t('friends.book.previous')}</button>}
            {!hasTwoPages && spread > 1 && <button type="button" className="paper-word" data-quiet onClick={() => { goTo(0) }}>{t('friends.book.first')}</button>}
            {/* One narrow page has no space for a fourth word. A press beside the book puts it away too. */}
            {!isLeftHand && (hasTwoPages || spread <= 1) && <button type="button" className="paper-word" data-quiet onClick={book.close}>{t('friends.book.close')}</button>}
            {!isLeftHand && index < pages.length - 1 && <button type="button" className="paper-word" data-quiet onClick={() => { goTo(spread + 1) }}>{t('friends.book.next')}</button>}
          </div>
        )}
        {tabs.map((tab, at) => {
          if (!hasTab(side, turned.low.tabs[at]?.page ?? tab.page, turned.high.tabs[at]?.page)) return null
          const place = placeTab(at, tabs.length, BOOK.height)
          return (
            <button
              key={tab.letter}
              type="button"
              className="book-tab"
              aria-label={t('friends.book.tab.spoken', { letter: tab.letter })}
              style={{ top: place.top * height, height: place.height * height, width: tabMm * width, [isLeftHand ? 'right' : 'left']: width }}
              onClick={() => {
                wantsFocus.current = ''
                goTo(spreadOfPage(tab.page, hasTwoPages), tab.page)
              }}
            >
              {tab.letter}
            </button>
          )
        })}
      </div>
    )
  }

  const slotOf = (id: string): Rect => {
    if (id === CALLING_CARD) {
      const x = isAtRight(0, spread, hasTwoPages) ? CARD_X.fold : CARD_X.edge - BOOK.width
      const height = BLANK.height + 24
      return { left: plan.fold + (x + BLANK.aside) * plan.unit, top: plan.top + (BOOK.height - POCKET.bottom - POCKET.height - BLANK.height) * plan.unit, width: (CARD_WIDTH - 2 * BLANK.aside) * plan.unit, height: height * plan.unit }
    }
    for (const [index, leaf] of pages.entries()) {
      const placed = leaf.kind === 'cards' ? leaf.cards.find((card) => card.id === id) : undefined
      if (!placed) continue
      const isRight = isAtRight(index, spread, hasTwoPages)
      const x = isRight ? CARD_X.fold : CARD_X.edge - BOOK.width
      return { left: plan.fold + x * plan.unit, top: plan.top + placed.top, width: CARD_WIDTH * plan.unit, height: placed.height }
    }
    return { left: plan.fold, top: plan.top, width: CARD_WIDTH * plan.unit, height: 60 }
  }
  const elsewhere = start.cards.filter(({ id }) => cardOf(id) && !shownPages.some((index) => {
    const leaf = index === null ? undefined : pages[index]
    return leaf?.kind === 'cards' && leaf.cards.some((card) => card.id === id)
  }))
  const problem = friends.problem ?? invites.problem
  const paper = { engine, unit: plan.unit, z: PAGE_Z, waits: isTaken || isCardOut || turn !== null || !hasOpened }
  return (
    <RubberPaper {...paper} onPlace={(outline) => { body?.setCovered(outline ? [outline] : []) }}>
    <div ref={root} className="address-book" role="group" aria-label={t('friends.book.open.spoken')} data-plain={!engine} data-open={hasOpened && isOpen} style={stylesOf(plan)}>
      {SIDES.map(sideOf)}
      {engine && LEAF_SIDES.map((side) => <div key={`strips ${side}`} aria-hidden ref={(host) => { strips.current[side] = host && new WordStrips(host) }} />)}
      {isOpen && elsewhere.length > 0 && (
        <ul className="visually-hidden" aria-label={t('friends.book.list.spoken')}>
          {elsewhere.map((card) => <li key={card.id}>{`${nameOnCard(card) ?? card.address}, ${card.address}. ${stateOf(card)}`}</li>)}
        </ul>
      )}
      {problem && isOpen && loose === null && !isSending && (
        <p className="book-problem paper" data-layer data-plain role="alert" style={{ left: plan.hasTwoPages ? plan.fold - width : plan.fold, width, top: plan.top + height - 62 }}>
          {say(problem.message)} <button type="button" className="paper-word" onClick={() => { friendsModel.dismissProblem(); invitesModel.dismissProblem() }}>{t('friends.note.leave')}</button>
        </p>
      )}
      {taken && (
        <FriendCard
          key={taken.id}
          engine={engine}
          card={taken.isTorn ? taken.card : (cardOf(taken.id) ?? taken.card)}
          slot={slotOf(taken.id)}
          unit={plan.unit}
          isRubbed={taken.isRubbed}
          isOpen={taken.isOpen}
          asks={taken.asks}
          isTorn={taken.isTorn}
          onAsk={(asks) => { setTaken({ ...taken, asks }) }}
          onVisit={() => { book.closeAndVisit(taken.id) }}
          onEnd={end}
          onConfirmLock={() => {
            const { newLock } = cardOf(taken.id) ?? {}
            if (newLock) friendsModel.confirmNewLock(taken.id, newLock.offeredKeyId)
            putBack()
          }}
          onPutBack={putBack}
          onBlank={() => {
            wantsFocus.current = EMPTY_CARD
            setTaken({ ...taken, isOpen: false })
          }}
          onGone={() => { setTaken(null) }}
        />
      )}
      {loose?.kind === 'empty' && (
        <EmptyCard
          engine={engine}
          book={book}
          slot={slotOf(EMPTY_CARD)}
          isOpen={loose.isOpen}
          onSend={send}
          onPutBack={putLooseBack}
          onGone={() => {
            setLoose(null)
            if (!isSending) friendsModel.clearDraft()
          }}
          announce={announce}
        />
      )}
      {loose?.kind === 'calling' && (
        <CallingCard
          engine={engine}
          book={book}
          invite={loose.invite}
          slot={slotOf(CALLING_CARD)}
          isOpen={loose.isOpen}
          asks={loose.asks}
          isTorn={loose.isTorn}
          onAsk={() => { setLoose({ ...loose, asks: true }) }}
          onTear={() => {
            if (loose.isTorn || !loose.invite) return
            invitesModel.revoke(loose.invite.id)
            wantsFocus.current = CALLING_CARD
            setLoose({ ...loose, isTorn: true })
          }}
          onPutBack={putLooseBack}
          onGone={() => { setLoose(null) }}
          announce={announce}
        />
      )}
    </div>
    </RubberPaper>
  )
}
