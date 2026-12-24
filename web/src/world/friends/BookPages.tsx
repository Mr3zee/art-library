import type { AddressCardView, HiddenBookView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { tokens } from '../../design/design.ts'
import { formats, t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { cutOut } from '../papers/cutOut.ts'
import type { Rect } from '../papers/rect.ts'
import { useNight } from '../useNight.ts'
import { countLines, findByLetter, isAtRight, lastSpread, layOutPages, LINE, pagesOfSpread, placeTab, spreadOfPage, type AddressPages, type Leaf, type PlacedCard } from './addressPages.ts'
import { CARD_WIDTH, CARD_X, facesOf, POCKET, SIDES, sidesOf, type Side } from './bookFaces.ts'
import { BOOK, planBook, TAB, type BookPlan } from './bookPlan.ts'
import { FriendCard, type Farewell } from './FriendCard.tsx'
import { nameOnCard, sortNameOf, speakCard, stateOf, writtenState } from './friendTexts.ts'
import { transformTo } from './quad.ts'
import { SharingCard } from './SharingCard.tsx'
import type { AddressBookState } from './useAddressBook.ts'
import '../papers/papers.css'
import './friends.css'

export interface BookHandle {
  /** Puts the card back that is out of its slits. @returns `false` when no card is out */
  dismiss: () => boolean
  /** @returns `true` when the key did something */
  press: (key: string) => boolean
}

interface BookPagesProps {
  ref: Ref<BookHandle>
  engine: Engine | null
  book: AddressBookState
  screen: { width: number; height: number }
}

/** The sizes of the words on a card in its slits, in CSS pixels. `friends.css` gets them from here, and the layout counts with them. */
const TEXT = tokens['size.address-text']
const WORDS = { pad: 6, side: 8, name: TEXT * 1.14, nameRow: Math.round(TEXT * 1.36), line: Math.round(TEXT * 1.07), address: TEXT * 0.93, state: TEXT * 0.89 }

interface Taken {
  id: string
  /** The card as it was. A removed friend isn't in the list any more, and the torn card still has the words. */
  card: AddressCardView
  asks: Farewell | null
  isTorn: boolean
  isOpen: boolean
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

function layOut(cards: readonly AddressCardView[], hidden: readonly HiddenBookView[], blocks: AddressBookState['friends']['blocks'], plan: BookPlan): AddressPages {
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
  return layOutPages({ cards: texts, hidden, blocks }, plan.height, formats().compare)
}

/** The open address book: the words on its pages, and the card that the reader took out. The paper is in `objects/AddressBook.ts`. */
export function BookPages({ ref, engine, book, screen }: BookPagesProps) {
  const { friends, friendsModel, sharing, sharingModel, isOpen } = book
  const plan = useMemo(() => planBook(screen.width, screen.height), [screen.width, screen.height])
  const { hasTwoPages } = plan
  // The places on the pages stay while the book is open: a torn card leaves its slits empty, and a new card comes with the next opening.
  const [start] = useState(() => ({ cards: friends.cards, hidden: sharing.hiddenBooks }))
  const isEmpty = start.cards.length === 0
  const laid = useMemo(() => layOut(start.cards, start.hidden, friends.blocks, plan), [start, friends.blocks, plan])
  const { pages, tabs } = laid
  const [page, setPage] = useState(() => {
    const first = pages.findIndex(({ kind }) => kind === 'cards')
    return isEmpty || sharing.mustReview || first < 0 ? 1 : first
  })
  const last = lastSpread(pages.length, hasTwoPages)
  const spread = Math.min(last, spreadOfPage(page, hasTwoPages))
  /** The leaf that turns now comes from this pair of pages. */
  const [turn, setTurn] = useState<{ from: number; to: number } | null>(null)
  const { from, to } = turn ?? { from: spread, to: spread }
  const [taken, setTaken] = useState<Taken | null>(null)
  const [hasOpened, setHasOpened] = useState(!engine)
  const [lastFound, setLastFound] = useState<string | null>(null)
  const isNight = useNight(engine)

  const cardOf = (id: string) => friends.cards.find((card) => card.id === id)
  const gone = start.cards.filter(({ id }) => !cardOf(id)).map(({ id }) => id).join('\n')
  const takenId = taken?.id
  const isTaken = taken !== null
  const missing = useMemo(() => new Set([...gone.split('\n'), ...(takenId === undefined ? [] : [takenId])]), [gone, takenId])
  const { left: leftPage } = pagesOfSpread(spread, hasTwoPages)
  const shownPages = [leftPage, pagesOfSpread(spread, hasTwoPages).right]

  // The next turn begins when the leaf lies.
  if (turn === null && spread !== (engine ? to : spread)) setTurn({ from: to, to: spread })
  const settled = useRef(spread)
  const body = engine?.objects.addressBook
  useLayoutEffect(() => {
    body?.setPlan(plan)
  }, [body, plan])
  useLayoutEffect(() => {
    body?.setPages(facesOf(laid, from, to, plan, missing), to / Math.max(1, last))
  }, [body, laid, from, to, plan, missing, last])
  useLayoutEffect(() => {
    if (!body || !turn) return
    body.turnLeaf(turn.to > turn.from, turn.to / Math.max(1, last), () => {
      settled.current = turn.to
      setTurn(null)
    })
    // The number of the pages can change during a turn. The leaf goes on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, turn])
  useEffect(() => {
    body?.hurry(turn !== null && turn.to !== spread)
  }, [body, turn, spread])
  const goTo = (next: number) => {
    const target = Math.max(0, Math.min(last, next))
    if (target === spread) return
    setPage(hasTwoPages ? 2 * target : target)
    if (engine && turn === null) setTurn({ from: spread, to: target })
  }

  const elements = useRef<Partial<Record<Side, HTMLDivElement | null>>>({})
  const { width, height } = plan
  useLayoutEffect(() => {
    if (!body) return
    return body.listen({
      onPlace: (places, isStill) => {
        for (const side of SIDES) {
          const element = elements.current[side]
          if (!element) continue
          const { quad, isVisible, holes } = places[side]
          const visibility = isVisible ? 'visible' : 'hidden'
          if (element.style.visibility !== visibility) element.style.visibility = visibility
          if (!isVisible) continue
          const [corner] = quad
          element.style.transform = isStill ? `translate(${String(Math.round(corner.x))}px, ${String(Math.round(corner.y))}px)` : transformTo(width, height, quad)
          const clip = cutOut({ width, height }, { x: corner.x + width / 2, y: corner.y + height / 2, angle: 0, scaleX: 1, scaleY: 1 }, holes)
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
    else if (!isTaken) body?.close()
  }, [body, isOpen, isTaken])

  // The first card, or the first box, gets the focus when the book is open.
  const root = useRef<HTMLDivElement>(null)
  const wantsFocus = useRef<string | null>('')
  useEffect(() => {
    const { current } = wantsFocus
    // The pages take the focus again when the card is on its way into its slits.
    if (current === null || !hasOpened || turn || !isOpen || taken?.isOpen) return
    wantsFocus.current = null
    const chosen = current === '' ? null : root.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(current)}"]`)
    const first = root.current?.querySelector<HTMLElement>('[data-card], [role="switch"], .book-foot button')
    ;(chosen ?? first)?.focus({ preventScroll: true })
  })

  const putBack = () => {
    if (!taken || taken.isTorn) return
    wantsFocus.current = taken.id
    setTaken({ ...taken, isOpen: false, asks: null })
  }
  const take = (card: AddressCardView) => {
    if (!taken) setTaken({ id: card.id, card, asks: null, isTorn: false, isOpen: true })
  }
  if (!isOpen && taken?.isOpen && !taken.isTorn) setTaken({ ...taken, isOpen: false, asks: null })
  const jump = (letter: string): boolean => {
    const found = findByLetter(start.cards.filter(({ id }) => cardOf(id)).map((card) => ({ id: card.id, sortName: sortNameOf(card) })), letter, lastFound, formats().compare)
    if (found === null) return false
    const at = pages.findIndex((leaf) => leaf.kind === 'cards' && leaf.cards.some(({ id }) => id === found))
    setLastFound(found)
    wantsFocus.current = found
    goTo(spreadOfPage(at, hasTwoPages))
    return true
  }
  useImperativeHandle(ref, () => ({
    dismiss: () => {
      if (!taken) return false
      putBack()
      return true
    },
    press: (key) => {
      if (taken || !isOpen) return false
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

  const tear = () => {
    if (!taken?.asks || taken.isTorn) return
    if (taken.asks === 'block') friendsModel.blockAddress(taken.card.address)
    else friendsModel.removeFriend(taken.id)
    wantsFocus.current = ''
    setTaken({ ...taken, isTorn: true })
  }

  const cardButton = ({ id, top, height }: PlacedCard) => {
    const card = cardOf(id)
    if (!card) return null
    const [name, state] = [nameOnCard(card), writtenState(card)]
    return (
      <button
        key={id}
        type="button"
        className="book-card"
        data-card={id}
        data-pencil={name === null}
        data-away={id === takenId}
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

  const contentOf = (leaf: Leaf | undefined): ReactNode => {
    switch (leaf?.kind) {
      case undefined:
        return null
      case 'cover':
        return (
          <div className="book-cover">
            <p><small>{t('friends.book.own-address')}</small></p>
            <p className="book-address">{friends.ownAddress}</p>
            {!friends.otherInstancesAllowed && <p className="book-pencil">{t('friends.book.alone')}</p>}
          </div>
        )
      case 'sharing':
        return (
          <>
            {isEmpty && (
              <div className="book-nobody">
                <h2>{t('friends.book.nobody')}</h2>
                <p>{t('friends.book.nobody.text')}</p>
              </div>
            )}
            {/* One page in a narrow window doesn't show the cover. */}
            {!hasTwoPages && !friends.otherInstancesAllowed && <p className="book-pencil">{t('friends.book.alone')}</p>}
            {friends.failure && <p className="book-pencil">{t('friends.book.old')}</p>}
            <SharingCard sharing={sharing} model={sharingModel} />
          </>
        )
      case 'hidden':
        return (
          <div className="book-list">
            <h2>{t('friends.hidden.title')}</h2>
            <p>{t('friends.hidden.text')}</p>
            <ul>
              {leaf.books.map(({ itemId, title, authors }) => {
                const isHidden = sharing.hiddenBooks.some((book) => book.itemId === itemId)
                const shown = title ?? t('friends.hidden.unknown')
                return (
                  <li key={itemId} data-struck={!isHidden}>
                    <span dir="auto"><b>{shown}</b>{authors.length > 0 && <i>{authors.join(', ')}</i>}</span>
                    <button
                      type="button"
                      className="paper-word"
                      aria-label={t(isHidden ? 'friends.hidden.show.spoken' : 'friends.hidden.hide.spoken', { title: shown })}
                      onClick={() => {
                        sharingModel.setHidden(itemId, !isHidden)
                      }}
                    >
                      {t(isHidden ? 'friends.hidden.show' : 'friends.hidden.hide')}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      case 'cards':
        return leaf.cards.map(cardButton)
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

  const { page: pageOf, hasTab } = sidesOf(from, to, hasTwoPages)
  const tabMm = TAB.out / BOOK.width
  const sideOf = (side: Side) => {
    const index = pageOf[side]
    const isLeftHand = side === 'left' || side === 'back'
    // Only the pages that lie take a press.
    const isActive = !turn && isOpen && !taken?.isOpen && (side === 'left' || side === 'right')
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
          {index !== null && contentOf(pages[index])}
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
          if (!hasTab(side, tab.page)) return null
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
                goTo(spreadOfPage(tab.page, hasTwoPages))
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
  const { problem } = friends
  const style = {
    '--mm': `${String(plan.unit)}px`,
    '--card-left': String(CARD_X.fold),
    '--card-edge': String(CARD_X.edge),
    '--pocket': String(POCKET.height + POCKET.bottom),
    '--name': `${String(WORDS.name)}px`,
    '--name-row': `${String(WORDS.nameRow)}px`,
    '--line': `${String(LINE.hidden - 2)}px`,
    '--address': `${String(WORDS.address)}px`,
    '--state': `${String(WORDS.state)}px`,
    '--row': `${String(WORDS.line)}px`,
    '--pad': `${String(WORDS.pad)}px ${String(WORDS.side)}px`,
  } as CSSProperties
  return (
    <div ref={root} className="address-book" role="group" aria-label={t('friends.book.open.spoken')} data-plain={!engine} data-open={hasOpened && isOpen} style={style}>
      {SIDES.map(sideOf)}
      {isOpen && elsewhere.length > 0 && (
        <ul className="visually-hidden" aria-label={t('friends.book.list.spoken')}>
          {elsewhere.map((card) => <li key={card.id}>{`${nameOnCard(card) ?? card.address}, ${card.address}. ${stateOf(card)}`}</li>)}
        </ul>
      )}
      {problem && isOpen && (
        <p className="book-problem paper" data-layer data-plain role="alert" style={{ left: plan.hasTwoPages ? plan.fold - width : plan.fold, width, top: plan.top + height - 62 }}>
          {problem.text} <button type="button" className="paper-word" onClick={() => { friendsModel.dismissProblem() }}>{t('friends.note.leave')}</button>
        </p>
      )}
      {taken && (
        <FriendCard
          key={taken.id}
          engine={engine}
          card={taken.isTorn ? taken.card : (cardOf(taken.id) ?? taken.card)}
          slot={slotOf(taken.id)}
          isOpen={taken.isOpen}
          asks={taken.asks}
          isTorn={taken.isTorn}
          onAsk={(asks) => { setTaken({ ...taken, asks }) }}
          onVisit={() => { book.closeAndVisit(taken.id) }}
          onTear={tear}
          onConfirmLock={() => {
            const { newLock } = cardOf(taken.id) ?? {}
            if (newLock) friendsModel.confirmNewLock(taken.id, newLock.offeredKeyId)
            putBack()
          }}
          onPutBack={putBack}
          onGone={() => { setTaken(null) }}
        />
      )}
    </div>
  )
}
