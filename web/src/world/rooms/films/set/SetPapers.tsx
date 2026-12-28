import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { tokens } from '../../../../design/design.ts'
import { formats, t } from '../../../../texts/texts.ts'
import { useLatest } from '../../../../useLatest.ts'
import { LENS } from '../../../CameraRig.ts'
import type { Rect } from '../../../papers/rect.ts'
import { useNight } from '../../../useNight.ts'
import { CARTRIDGE, FRONT_Z, placeX, planSetView, viewOn, VISIT_X } from '../friendsSetPlan.ts'
import { SIDE } from '../friendsSetForms.ts'
import { planHand } from '../handWay.ts'
import { NEW, rowIdOf, YOU } from '../rowLooks.ts'
import { findByLetter, LINE } from '../../../friends/addressPages.ts'
import { CallingCard } from '../../../friends/CallingCard.tsx'
import { CardInHand } from '../../../friends/CardInHand.tsx'
import { placeCard } from '../../../friends/cardPlace.ts'
import { EmptyCard } from '../../../friends/EmptyCard.tsx'
import { FriendCard } from '../../../friends/FriendCard.tsx'
import type { FriendsPapersProps } from '../../../friends/FriendsDescription.ts'
import { nameOnCard, sortNameOf, speakCard } from '../../../friends/friendTexts.ts'
import { HolderContext, sayFor, type Holder } from '../../../friends/holder.ts'
import { titleOf } from '../../../friends/letterTitle.ts'
import { useFriendsHand } from '../../../friends/useFriendsHand.ts'
import { CartridgeInHand } from './CartridgeInHand.tsx'
import { Leaflet } from './Leaflet.tsx'
import { LetterCartridge } from './LetterCartridge.tsx'
import { hasSheet, takeLetter, type LetterInHand } from './letterInHand.ts'
import { planLeaflet, type LeafletPage } from './leafletPlan.ts'
import { SetSlip } from './SetSlip.tsx'
import { TakenContext, type TakenCartridge } from './taken.ts'
import { SharingNote } from './SharingNote.tsx'
import { OwnCartridge } from './OwnCartridge.tsx'
import { CARTRIDGE_WORDS, speakInvite } from './setTexts.ts'
import '../../../friends/friends.css'
import './set.css'

/** CSS pixels for one millimeter of the rubber, about as at the address book. */
const RUBBER_UNIT = 4
/** A finger that moves less than this presses a cartridge. */
const DRAG_PX = 8
/** The letters on the label have this part of its height, and in a small window, they stay as large as `least` pixels. */
const LETTERS = { share: 1 / 23.5, least: 13 }

interface RowItem {
  id: string
  label: string
  take: () => void
}

/** The near view of the television set: a button on each cartridge of its row, the words on the one in the hand, and the wait of a visit. */
export function SetPapers({ ref, engine, book, letters, signature, screen, announce }: FriendsPapersProps) {
  const set = engine?.objects.friendsSet
  if (!engine || !set) throw new Error('The near view needs the set.')
  const { friends, friendsModel, invites, invitesModel, isOpen, visit } = book
  const holding = useFriendsHand(book)
  const isNight = useNight(engine)
  const { hand } = holding
  /** The cartridge "You" and its leaflet. They have no request, so the hand of the friends doesn't know them. */
  const [own, setOwn] = useState<{ isOpen: boolean; page: LeafletPage | null; isPageOpen: boolean; isPageOut?: boolean } | null>(() => (book.isAtSharing || book.sharing.mustReview && friends.cards.length > 0 ? { isOpen: true, page: 'sharing', isPageOpen: true } : null))
  /** The letter in the hand. */
  const [held, setHeld] = useState<LetterInHand | null>(null)
  /** The leaflet "What friends see" comes when the letter is at its place. */
  const wantsSharing = useRef(false)
  if (!isOpen && held?.isOpen && held.answer === null) setHeld({ ...held, isOpen: false, question: null })
  /** The friend of the visit. The cartridge is in the slot, or on its way there or back. */
  const [visited, setVisited] = useState<string | null>(null)
  const [isIn, setIsIn] = useState(false)
  const [current, setCurrent] = useState<string>(() => {
    const [first] = letters.waiting
    return first?.isNew ? rowIdOf(first.id) : (friends.cards[0]?.id ?? NEW)
  })
  const isHandFree = hand === null && own === null && held === null
  /** The place of the last cartridge that had the focus. */
  const place = useRef(0)

  const cards = useMemo(() => new Map(friends.cards.map((card) => [card.id, card])), [friends.cards])
  const links = useMemo(() => new Map(invites.links.map((invite) => [invite.id, invite])), [invites.links])
  const mail = useMemo(() => new Map(letters.view.letters.map((letter) => [rowIdOf(letter.id), letter])), [letters.view.letters])
  // The row changes by itself, after the list of the friends.
  const order = useSyncExternalStore(useCallback((onChange: () => void) => set.watch(onChange), [set]), () => set.order)
  const ids = [YOU, ...order, NEW]
  const take = (id: string) => {
    if (!isHandFree || !isOpen || visited !== null) return
    setCurrent(id)
    place.current = ids.indexOf(id)
    set.bring(id)
    const [card, invite, letter] = [cards.get(id), links.get(id), mail.get(id)]
    if (letter) {
      letters.openOne(letter.id)
      setHeld(takeLetter(letter))
    } else if (id === YOU) setOwn({ isOpen: true, page: null, isPageOpen: false })
    else if (id === NEW) holding.takeEmpty()
    else if (card) holding.takeFriend(card)
    else if (invite) holding.takeInvite(invite)
  }
  const row: RowItem[] = ids.flatMap((id) => {
    const [card, invite, letter] = [cards.get(id), links.get(id), mail.get(id)]
    const label = letter ? t('friends.set.letter.spoken', { title: titleOf(letter) }) : id === YOU ? t('friends.set.you.spoken') : id === NEW ? t('friends.set.new.spoken') : card ? speakCard(card) : invite && speakInvite(invite)
    return label === undefined ? [] : [{ id, label, take: () => { take(id) } }]
  })

  /** The reader knows that the friends can be out of date. */
  const [isOldKnown, setIsOldKnown] = useState(false)
  /** A new cartridge is on its way into the row, and then the row shows it. */
  const [arriving, setArriving] = useState<string | null>(null)

  // The camera.
  const margin = tokens['size.near-margin']
  const view = useMemo(() => planSetView(screen, margin), [screen, margin])
  const [seen, setSeen] = useState(() => placeX(set.placeOf(current) ?? 1))
  /** The hand stays at its place while the view goes to the glass for a visit. */
  const [handX, setHandX] = useState(seen)
  const middle = useMemo(() => ({ x: viewOn(view, seen), y: view.y }), [view, seen])
  const inHand = useMemo(() => planHand(screen, { margin, lens: LENS }, view, { x: viewOn(view, handX), y: view.y }), [screen, margin, view, handX])
  const lookAt = (x: number) => {
    setSeen(x)
    setHandX(x)
  }
  const isNear = isOpen || !isHandFree
  useLayoutEffect(() => {
    const below = view.y - screen.height / 2 / view.scale - CARTRIDGE.height - 8
    set.setHand(inHand.point, { below, space: screen.width / 2 / inHand.scale - CARTRIDGE.depth / 2 })
  }, [set, inHand, view, screen])
  useLayoutEffect(() => {
    engine.lookAtFriends(isNear ? { ...middle, z: FRONT_Z, scale: view.scale } : null)
  }, [engine, isNear, middle, view])
  useLayoutEffect(() => () => {
    engine.lookAtFriends(null)
  }, [engine])

  const rect = useMemo<Rect>(() => {
    const [width, height] = [SIDE.width * inHand.scale, SIDE.height * inHand.scale]
    return { left: (screen.width - width) / 2, top: (screen.height - height) / 2 + inHand.scale, width, height }
  }, [screen, inHand])
  /** The case around the label. */
  const whole = useMemo<Rect>(() => {
    const [width, height] = [CARTRIDGE.depth * inHand.scale, CARTRIDGE.height * inHand.scale]
    return { left: (screen.width - width) / 2, top: (screen.height - height) / 2, width, height }
  }, [screen, inHand])
  const places = useMemo(() => planLeaflet(screen, whole), [screen, whole])
  const isLong = held !== null && hasSheet(held.letter)
  const hasPage = (own !== null && own.page !== null) || (isLong && (held.isSheetOut || (held.isOpen && held.end === null)))
  useLayoutEffect(() => {
    const { cartridge } = places
    set.setAside(hasPage ? { x: (cartridge.left - whole.left) / inHand.scale, y: (whole.top - cartridge.top) / inHand.scale } : { x: 0, y: 0 })
  }, [set, hasPage, places, whole, inHand])

  // The buttons lie on the cartridges.
  const buttons = useRef(new Map<string, HTMLElement>())
  const slot = useRef<HTMLButtonElement>(null)
  const wheel = useRef<HTMLDivElement>(null)
  const { placeAll, onBack } = useLatest({
    placeAll: () => {
      const lay = (element: HTMLElement | null | undefined, box: ReturnType<typeof set.boxOf> | null) => {
        if (!element) return
        element.dataset['away'] = String(box === null)
        if (!box) {
          element.removeAttribute('style')
          return
        }
        const [low, high] = [engine.project(box.min.x, box.min.y, box.max.z), engine.project(box.max.x, box.max.y, box.max.z)]
        Object.assign(element.style, { left: `${low.x.toFixed(1)}px`, top: `${high.y.toFixed(1)}px`, width: `${(high.x - low.x).toFixed(1)}px`, height: `${(low.y - high.y).toFixed(1)}px` })
      }
      for (const [id, element] of buttons.current) {
        const at = set.placeOf(id)
        lay(element, at === null ? null : set.boxOf(at))
      }
      lay(slot.current, set.slotBox)
      lay(wheel.current, set.wheelBox)
      if (arriving !== null && set.order.includes(arriving) && !set.isChanging) {
        goTo(arriving)
      }
      // The leaflet waits until its cartridge is beside its place.
      if (own?.page && own.isPageOpen && !own.isPageOut && set.isAtHand) setOwn({ ...own, isPageOut: true })
      if (isLong && held.isOpen && held.end === null && !held.isSheetOut && set.isAtHand) setHeld({ ...held, isSheetOut: true })
    },
    onBack: () => {
      if (!isNear && !engine.rig.isNear) book.onHome()
    },
  })
  useLayoutEffect(() => {
    placeAll()
  })
  useLayoutEffect(() => {
    const look = () => {
      placeAll()
      queueMicrotask(onBack)
    }
    const stopWatch = set.watch(look)
    look()
    return stopWatch
  }, [set, placeAll, onBack, isNear])

  // The focus is on the row, and the row brings its cartridge to the open places.
  /** The ID of the one cartridge that gets the focus, or `true` for the current one. */
  const wantsFocus = useRef<string | boolean>(true)
  const isRowActive = isOpen && isHandFree && visited === null
  const { focusRow } = useLatest({
    focusRow: () => {
      if (wantsFocus.current === false || !isRowActive) return
      // This render is older than the wish.
      if (wantsFocus.current !== true && wantsFocus.current !== current) return
      const at = ids.indexOf(current)
      if (at === -1) {
        // Its friend is gone, so the focus goes to the one that takes its place.
        wantsFocus.current = true
        setCurrent(ids[Math.min(place.current, ids.length - 1)] ?? NEW)
        return
      }
      place.current = at
      wantsFocus.current = false
      buttons.current.get(current)?.focus({ preventScroll: true })
    },
  })
  useEffect(() => {
    focusRow()
  })
  const goTo = (id: string) => {
    setArriving(null)
    setCurrent(id)
    set.bring(id)
    const at = set.placeOf(id)
    if (at !== null) lookAt(placeX(at))
    // The button of a new cartridge comes with the next render, and a row that isn't active takes no focus.
    const button = isRowActive ? buttons.current.get(id) : undefined
    wantsFocus.current = button ? false : id
    button?.focus({ preventScroll: true })
  }

  // A visit: the cartridge goes in, and the set shows what the library of the friend answers.
  const { sign } = visit
  const { onSign, onIn, onOut } = useLatest({
    onSign: () => {
      if (visited === null) return
      if (sign === null) {
        // The reader doesn't wait any more.
        if (isOpen) set.endVisit()
        // On its way back, the set gives the visit to the door.
      } else if (!isIn || !isOpen) return
      else if (sign.kind === 'answers') set.showOnTube('room', nameOf(visited), visit.goOn)
      else if (sign.kind === 'refuses') {
        set.showOnTube('snow', sign.reason)
        set.pushHalfOut()
        announce(sign.reason)
      } else set.showOnTube('line')
    },
    // The slot has the cartridge now, so the hand is free.
    onIn: () => {
      holding.letGo()
      setIsIn(true)
    },
    onOut: () => {
      holding.letGo()
      wantsFocus.current = true
      const at = visited === null ? null : set.placeOf(visited)
      if (at !== null) lookAt(placeX(at))
      setVisited(null)
      setIsIn(false)
    },
  })
  const nameOf = (id: string) => {
    const card = cards.get(id)
    return card ? (nameOnCard(card) ?? card.address) : ''
  }
  const said = sign && (sign.kind === 'refuses' ? sign.reason : sign.kind)
  useEffect(() => {
    onSign()
  }, [onSign, said, isIn])
  useEffect(() => set.follow({ onIn, onOut }), [set, onIn, onOut])
  const startVisit = (id: string) => {
    setVisited(id)
    setSeen(VISIT_X)
    holding.layDown()
    visit.start(id)
  }
  const knock = () => {
    if (visited === null || sign?.kind !== 'refuses' || !sign.canTryAgain) return
    setIsIn(false)
    set.insert(visited)
    // The old reason goes with the press.
    set.showOnTube('line')
    visit.tryAgain()
  }

  const endIt = () => {
    wantsFocus.current = true
    holding.end()
  }
  const putBack = () => {
    wantsFocus.current = true
    // The row shows a new invite after its blank is away.
    if (hand?.kind === 'invite' && invites.newLinkId != null) setArriving(invites.newLinkId)
    if (held) {
      if (held.answer === null) setHeld({ ...held, isOpen: false, question: null })
    } else if (own) {
      // The set can take it out by itself, so the row doesn't know it yet.
      setCurrent(YOU)
      setOwn({ ...own, isOpen: false, isPageOpen: false, ...(!own.isPageOut && { page: null }) })
    } else holding.putBack()
  }
  // A leaflet that didn't come out yet has no way back.
  const putPageBack = () => { setOwn(own && { ...own, isPageOpen: false, ...(!own.isPageOut && { page: null }) }) }
  /** Without space for the whole set, a finger draws the view along it. */
  const canDraw = view.left < view.right
  const drawn = useRef(false)
  const startDraw = ({ clientX, pointerId }: { clientX: number; pointerId: number }) => {
    drawn.current = false
    if (!canDraw || !isRowActive) return
    const from = middle.x
    const ends = new AbortController()
    const { signal } = ends
    addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointerId || (!drawn.current && Math.abs(event.clientX - clientX) < DRAG_PX)) return
      drawn.current = true
      lookAt(viewOn(view, from - (event.clientX - clientX) / view.scale))
    }, { signal })
    for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (event) => { if (event.pointerId === pointerId) ends.abort() }, { signal })
  }
  // The own server answered. A sent request comes into the row, and after a refusal, the blank is in the hand again.
  const isAnswered = holding.isSending && isOpen && isHandFree && set.isHome && friends.draft.phase !== 'SENDING'
  const { onAnswer } = useLatest({
    onAnswer: () => {
      const address = holding.takeAnswer()
      if (address === null) return
      const sent = friends.cards.find((card) => card.address === address)
      if (sent) setArriving(sent.id)
      announce(t('friends.set.new.sent.spoken', { address }))
    },
  })
  useEffect(() => {
    if (isAnswered) onAnswer()
  }, [isAnswered, onAnswer])
  const dismiss = (): boolean => {
    if (held) {
      // An answer on its way has no way back.
      if (held.question !== null && held.answer === null) setHeld({ ...held, question: null })
      else putBack()
    } else if (own?.isPageOpen) putPageBack()
    else if (own?.isOpen || hand?.isOpen) putBack()
    else return false
    return true
  }
  useImperativeHandle(ref, () => ({
    dismiss,
    press: (key) => {
      if (!isRowActive) return false
      const at = row.findIndex(({ id }) => id === current)
      const steps: Record<string, number> = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: row.length - 1 }
      const step = steps[key]
      if (step !== undefined) {
        const next = row[Math.max(0, Math.min(row.length - 1, step))]
        if (next) goTo(next.id)
        return true
      }
      if (!/^[\p{L}\p{N}]$/u.test(key)) return false
      const found = findByLetter(friends.cards.map((card) => ({ id: card.id, sortName: sortNameOf(card) })), /\p{L}/u.test(key) ? key : '#', current, formats().compare)
      if (found === null) return false
      goTo(found)
      return true
    },
  }))

  // The leaflet is a sheet of paper as a card. It comes out of the middle of its cartridge.
  const leafletHolder = useMemo<Holder>(() => ({ Thing: CardInHand, place: placeCard, z: inHand.point.z, words: CARTRIDGE_WORDS }), [inHand])
  const holder = useMemo<Holder>(() => ({ Thing: CartridgeInHand, place: () => rect, z: inHand.point.z + CARTRIDGE.width / 2, words: CARTRIDGE_WORDS }), [rect, inHand])
  const outId = held ? rowIdOf(held.letter.id) : own ? YOU : hand?.kind === 'friend' ? hand.id : hand?.kind === 'invite' ? (hand.invite?.id ?? NEW) : hand ? NEW : null
  const isBlank = hand?.kind === 'friend' && hand.isRubbed
  const { sharing, sharingModel } = book
  const end = held && !held.isSheetOut ? held.end : null
  // The leaflet has its own note.
  const hasNote = sharing.problem !== null && !own?.isPageOpen
  const note = useMemo(() => hasNote && <SharingNote sharing={sharing} sharingModel={sharingModel} />, [hasNote, sharing, sharingModel])
  const taken = useMemo<TakenCartridge | null>(() => (outId === null ? null : { set, id: outId, rect, isForSlot: visited === outId, isBlank, note, end }), [set, outId, rect, visited, isBlank, note, end])
  const problem = friends.problem ?? invites.problem ?? sharing.problem
  // With a cartridge in the hand, its label has the problem.
  const slip = !isOpen || !isHandFree || holding.isSending ? null : (sayFor(CARTRIDGE_WORDS, problem?.message) ?? (friends.failure !== null && !isOldKnown ? t('friends.set.old') : null))
  const leaveSlip = () => {
    if (!problem) setIsOldKnown(true)
    friendsModel.dismissProblem()
    invitesModel.dismissProblem()
    sharingModel.dismissProblem()
  }
  useEffect(() => {
    if (problem) set.bringBack()
  }, [set, problem])
  const isRefused = sign?.kind === 'refuses'
  return (
    <div className="friends-set" data-open={isOpen} data-wide={!canDraw} onPointerDown={startDraw} onClickCapture={(event) => { if (drawn.current && event.detail > 0) event.stopPropagation() }} data-night={isNight} style={{ '--letters': `${Math.max(LETTERS.least, rect.height * LETTERS.share).toFixed(2)}px`, '--line': `${String(LINE.hidden - 2)}px`, '--room-line': `${String(LINE.room)}px`, '--note-line': `${String(LINE.note)}px` } as CSSProperties}>
      {/* A press beside the set and its things is a step back. The keyboard has Escape for it. */}
      <div className="friends-set-around" data-layer aria-hidden onClick={() => { if (visit.sign) visit.cancel(); else if (!dismiss()) book.close() }} />
      <div role="group" aria-label={t('friends.set.open.spoken')} inert={!isRowActive}>
        {row.map(({ id, label, take }) => (
          <button
            key={id}
            ref={(element) => {
              if (element) buttons.current.set(id, element)
              else buttons.current.delete(id)
            }}
            type="button"
            className="cartridge-button"
            data-layer
            data-card={id}
            aria-label={label}
            tabIndex={id === current ? 0 : -1}
            onPointerEnter={() => { set.peek(id) }}
            onPointerLeave={() => { set.peek(null) }}
            onFocus={() => { set.peek(id) }}
            onBlur={() => { set.peek(null) }}
            onClick={take}
          />
        ))}
        <div ref={wheel} className="cartridge-button" data-layer aria-hidden onWheel={({ deltaX, deltaY }) => { set.goTo(set.start + Math.sign(deltaX || deltaY)) }} onClick={({ clientX, currentTarget }) => {
          const { left, width } = currentTarget.getBoundingClientRect()
          set.goTo(set.start + (clientX > left + width / 2 ? 1 : -1))
        }} />
      </div>
      {isRefused && (
        <button ref={slot} type="button" className="cartridge-button" data-layer autoFocus aria-disabled={!sign.canTryAgain} aria-label={t('friends.set.knock.spoken', { name: nameOf(visited ?? '') })} onClick={knock} />
      )}
      <SetSlip engine={engine} screen={screen} text={slip} onAgain={!problem ? () => { friendsModel.refresh() } : problem === sharing.problem && sharing.canTryAgain ? () => { sharingModel.tryAgain() } : null} onLeave={leaveSlip} />
      <HolderContext value={holder}>
        <TakenContext value={taken}>
          {own && <OwnCartridge engine={engine} friends={friends} slot={rect} isOpen={own.page !== null || (own.isOpen && isOpen)} page={own.isPageOpen ? own.page : null} onLeaflet={(page) => { setOwn({ ...own, page, isPageOpen: true }) }} onPutBack={putBack} onGone={() => { setOwn(null) }} announce={announce} />}
          {held && (
            <LetterCartridge
              key={held.letter.id}
              {...{ engine, held, letters, book, places, signature, announce }}
              slot={rect}
              sheetHolder={leafletHolder}
              onChange={(change) => { setHeld((now) => now && { ...now, ...change }) }}
              onPutBack={putBack}
              onSharing={() => {
                wantsSharing.current = true
                putBack()
              }}
              onGone={() => {
                wantsFocus.current = true
                if (held.end?.kind === 'friend') setCurrent(held.end.friendId)
                setHeld(null)
                if (wantsSharing.current && isOpen) setOwn({ isOpen: true, page: 'sharing', isPageOpen: true })
                wantsSharing.current = false
              }}
            />
          )}
          {hand?.kind === 'friend' && (
            <FriendCard
              key={hand.id}
              engine={engine}
              card={hand.isTorn ? hand.card : (cards.get(hand.id) ?? hand.card)}
              slot={rect}
              unit={Math.min(RUBBER_UNIT, inHand.scale)}
              isRubbed={hand.isRubbed}
              isOpen={hand.isOpen}
              asks={hand.asks}
              isTorn={hand.isTorn}
              onAsk={holding.askFriend}
              onVisit={() => { startVisit(hand.id) }}
              onEnd={endIt}
              onConfirmLock={() => {
                const { newLock } = cards.get(hand.id) ?? {}
                if (newLock) friendsModel.confirmNewLock(hand.id, newLock.offeredKeyId)
                putBack()
              }}
              onPutBack={putBack}
              onBlank={holding.layDown}
              onGone={holding.letGo}
            />
          )}
          {hand?.kind === 'empty' && <EmptyCard engine={engine} book={book} slot={rect} isOpen={hand.isOpen} onSend={() => { wantsFocus.current = true; holding.send() }} onInvite={invites.limitReason === null ? () => { set.turnOver(holding.inviteInstead) } : null} onPutBack={putBack} onGone={holding.letGo} announce={announce} />}
          {hand?.kind === 'invite' && (
            <CallingCard engine={engine} book={book} invite={hand.invite} slot={rect} isOpen={hand.isOpen} asks={hand.asks} isTorn={hand.isTorn} onAsk={holding.askInvite} onTear={endIt} onPutBack={putBack} onGone={holding.letGo} announce={announce} />
          )}
        </TakenContext>
      </HolderContext>
      {own?.page && own.isPageOut && <HolderContext value={leafletHolder}><Leaflet engine={engine} book={book} cartridge={places.cartridge} place={places.leaflet} page={own.page} isOpen={own.isPageOpen && isOpen} onPage={(page) => { setOwn({ ...own, page }) }} onPutBack={putPageBack} onGone={() => { setOwn((now) => now && { ...now, page: null, isPageOut: false }) }} announce={announce} /></HolderContext>}
    </div>
  )
}
