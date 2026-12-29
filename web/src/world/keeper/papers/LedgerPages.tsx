import type { InviteSlipView, ReaderStripView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { formats } from '../../../texts/texts.ts'
import { useLatest } from '../../../useLatest.ts'
import { findByLetter, lastSpread, pagesOfSpread, spreadOfPage } from '../../friends/addressPages.ts'
import { LEAST_TEXT_PX } from '../../deskPlan.ts'
import { SIDES, type Side } from '../../friends/bookPlan.ts'
import { pointOn, transformTo } from '../../friends/quad.ts'
import { STRIPS } from '../../friends/TurningLeaf.ts'
import { WordStrips } from '../../friends/wordStrips.ts'
import { cutOut } from '../../papers/cutOut.ts'
import { PenStrokes } from '../../papers/PenStrokes.tsx'
import { hideBelowRubber } from '../../papers/rubberMask.ts'
import { useNight } from '../../useNight.ts'
import type { Engine } from '../../Engine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { INVITES, tabSides, tabsOf } from '../ledgerTabs.ts'
import { countPages, LEDGER, listOf, PAGE, placeStrip, planLedger, STRIP, stripsOn, TAB } from '../ledgerPlan.ts'
import type { LedgerState } from '../useLedger.ts'
import { closeWord, dayOf, invitesFailed, inviteMaker, inviteUntil, inviteWord, invitesTab, ledgerTitle, newReaders, speakTab, nextWord, oldLinkText, onlyReader, pageNumber, previousWord, speakInvite, speakInvites, speakReaders, speakStrip, stateWord, unfinishedText } from '../words.ts'
import { facesOfLedger, leavingStrip, ledgerSides, moveOf, widthOf, type Rise, type StripLook } from './ledgerFaces.ts'
import { InviteInHand } from './InviteInHand.tsx'
import type { EnvelopeHandle } from './EnvelopeInHand.tsx'
import { Overlap } from './Overlap.ts'
import { StripInHand } from './StripInHand.tsx'
import { useOldLinks } from './useOldLinks.ts'
import '../../papers/papers.css'
import '../../friends/friends.css'
import './ledger.css'

const LEAF_SIDES = ['front', 'back'] as const

export interface LedgerHandle {
  /** @returns `true` when the key did something */
  press: (key: string) => boolean
  /** Puts the strip in the hand back into its slits. @returns `false` when no strip is out */
  putBack: () => boolean
}

export interface LedgerPagesProps {
  ref: Ref<LedgerHandle>
  engine: Engine | null
  side: KeeperSide | null
  ledger: LedgerState
  screen: { width: number; height: number }
  announce: (text: string) => void
}

/** One paper in the ledger: the strip of a reader, or the slip of an open invite. */
type Entry = { id: string; reader: ReaderStripView; slip?: never } | { id: string; slip: InviteSlipView; reader?: never }

/** The strip that isn't in its slits. */
interface Taken {
  entry: Entry
  /** Its place in the list. */
  index: number
  isWanted: boolean
}

const lookOf = ({ reader }: Entry): StripLook => (!reader ? 'SLIP' : reader.isOwn ? 'GLUED' : reader.state === 'OFF' ? 'GRAY' : 'WHITE')

/** The words on the pages of the ledger. The paper is in `Ledger.ts`. Without the 3D scene, the pages are plain sheets. */
export function LedgerPages({ ref, engine, side, ledger, screen, announce }: LedgerPagesProps) {
  const { readers, model, invites, invitesModel, link, linkModel, isOpen, close, onHome } = ledger
  const [taken, setTaken] = useState<Taken | null>(null)
  const [rise, setRise] = useState<Rise | null>(null)
  /** The place of a strip that the hand takes next. Its envelope goes behind it first. */
  const [next, setNext] = useState<number | null>(null)
  const isListThere = readers.strips.length > 0
  const known: readonly Entry[] = [...readers.strips.map((reader) => ({ id: reader.id, reader })), ...(invites.slips ?? []).map((slip) => ({ id: slip.id, slip }))]
  const isStillThere = taken !== null && known.some(({ id }) => id === taken.entry.id)
  // A deleted account keeps its place in the list until its strip is torn, so nothing moves before that. A canceled invite does too.
  const strips = taken && isListThere && !isStillThere ? known.toSpliced(taken.index, 0, taken.entry) : known
  const out = taken ? strips.findIndex(({ id }) => id === taken.entry.id) : -1
  /** The line about the slips stands where the first one would be. */
  const hasNoSlips = invites.slips == null && invites.problem != null
  const plan = useMemo(() => planLedger(screen.width, screen.height), [screen.width, screen.height])
  const { unit, hasTwoPages } = plan
  const [width, height] = [LEDGER.width * unit, LEDGER.height * unit]
  // An open book keeps its pages, also when the last strip of a page is gone.
  const slips = strips.filter(({ slip }) => slip).length
  const [slipPage, setSlipPage] = useState(0)
  const list = useMemo(() => listOf(strips.length - slips, slips, slipPage), [strips.length, slips, slipPage])
  if (list.slipPage > slipPage) setSlipPage(list.slipPage)
  const [pages, setPages] = useState(2)
  if (countPages(list, hasNoSlips) > pages) setPages(countPages(list, hasNoSlips))
  const last = lastSpread(pages, hasTwoPages)
  const [page, setPage] = useState(0)
  const spread = Math.min(last, spreadOfPage(page, hasTwoPages))
  /** The leaf that turns now. A press during its turn waits until it lies. */
  const [turn, setTurn] = useState<{ from: number; to: number } | null>(null)
  const { from, to } = turn ?? { from: spread, to: spread }
  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  const [hasOpened, setHasOpened] = useState(!engine)
  const [lastFound, setLastFound] = useState<string | null>(null)
  /** The new reader whom the words "3 new" showed last. */
  const [lastNew, setLastNew] = useState<string | null>(null)
  const isNight = useNight(engine)
  const book = side?.ledger ?? null
  const overlap = useMemo(() => new Overlap(side), [side])
  const envelope = useRef<EnvelopeHandle>(null)
  const root = useRef<HTMLDivElement>(null)
  const elements = useRef<Partial<Record<Side, HTMLDivElement | null>>>({})
  const bent = useRef<Record<'front' | 'back', WordStrips | null>>({ front: null, back: null })
  const wantsFocus = useRef<string | null>('')

  const looks = strips.map(lookOf).join(' ')
  const names = strips.flatMap(({ reader }) => reader?.userName ?? []).join(' ')
  const tabs = useMemo(() => tabsOf(names === '' ? [] : names.split(' '), list, unit), [names, list, unit])
  const fresh = strips.flatMap(({ reader }, index) => (reader?.isNew ? [index] : []))
  const hidden = next ?? (out < 0 ? null : out)
  /** The readers whose envelopes are out of the slits. */
  const senders = strips.flatMap(({ id, reader }, index) => (reader?.linkExpiresAtMillis != null && index !== hidden ? [id] : [])).join(' ')
  const old = useOldLinks(readers.strips, hasOpened && isOpen, () => { model.refresh() })
  const told = useRef<ReadonlySet<string>>(new Set())
  /** The ends that the pen struck through. The line waits until the broken envelope is gone. */
  const [struck, setStruck] = useState<ReadonlyMap<string, number>>(old)
  /** The lines that the pen finished. A page that comes back shows them without the pen. */
  const [dry, setDry] = useState<ReadonlyMap<string, number>>(old)
  useEffect(() => {
    const news = readers.strips.filter(({ id }) => old.has(id) && !told.current.has(id))
    told.current = new Set(old.keys())
    if (news.length > 0) announce(news.map(({ userName }) => oldLinkText(userName)).join(' '))
  })
  const shownIds = SIDES.flatMap((each) => {
    const index = ledgerSides(low, high, hasTwoPages)[each]
    if (index === null || !hasOpened) return []
    const { start, end } = stripsOn(index, list)
    return strips.slice(start, end).map(({ id }) => id)
  }).join(' ')
  const { strike } = useLatest({
    strike: (id: string) => {
      const end = old.get(id)
      if (end === undefined || struck.get(id) === end) return
      setStruck((before) => new Map([...before, [id, end]]))
    },
  })
  const { takeNext } = useLatest({
    takeNext: () => {
      const entry = next === null ? undefined : strips[next]
      setNext(null)
      // The administrator closed the ledger, or the account is gone.
      if (entry && next !== null && isOpen) setTaken({ entry, index: next, isWanted: true })
    },
  })
  useLayoutEffect(() => {
    const onStill = next === null ? null : () => { flushSync(takeNext) }
    if (book) book.letters.aim({ readers: new Set(senders.split(' ')), old: new Set(old.keys()), shown: new Set(shownIds.split(' ')), onStill, onGone: strike })
    else for (const id of old.keys()) strike(id)
    side?.ledgerChanged()
  }, [book, side, senders, old, shownIds, next, takeNext, strike])
  const ids = strips.map(({ id }) => id).join(' ')
  useLayoutEffect(() => {
    book?.setPages(facesOfLedger(looks.split(' ') as StripLook[], low, high, hasTwoPages, { out: out < 0 ? null : out, rise, letters: ids.split(' ').map((id) => book.letters.of(id)), slipPage, tabs }), to / Math.max(1, last))
    side?.ledgerChanged()
  }, [book, side, looks, ids, senders, low, high, to, last, hasTwoPages, out, rise, slipPage, tabs])
  useLayoutEffect(() => {
    if (!book || !rise) return
    book.rise(rise, (value) => { root.current?.style.setProperty('--rise', value.toFixed(4)) }, () => {
      // The strips are at their places, and their words lose the way in the same picture.
      flushSync(() => { setRise(null) })
    })
    side?.ledgerChanged()
  }, [book, side, rise])
  const { spreadNow } = useLatest({ spreadNow: () => spread })
  useLayoutEffect(() => {
    if (!book || !turn) return
    book.turnLeaf(turn.to > turn.from, turn.to / Math.max(1, last), () => {
      // The page below the leaf gets its words in the same picture.
      flushSync(() => { setTurn(spreadNow() === turn.to ? null : { from: turn.to, to: spreadNow() }) })
    })
    side?.ledgerChanged()
    // The number of the pages can change during a turn. The leaf goes on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, side, turn])
  useEffect(() => {
    book?.hurry(turn !== null && turn.to !== spread)
  }, [book, turn, spread])
  // The strips of the leaf show what its page shows now.
  useLayoutEffect(() => {
    for (const each of LEAF_SIDES) bent.current[each]?.fill(turn && book ? (elements.current[each] ?? null) : null, STRIPS)
  })
  useLayoutEffect(() => {
    if (!book) return
    return book.listen({
      onPlace: (places, isStill) => {
        for (const each of SIDES) {
          const element = elements.current[each]
          if (!element) continue
          const { quad, strips: flat, isVisible, holes, rubber } = places[each]
          if (flat && (each === 'front' || each === 'back')) bent.current[each]?.place(isVisible ? flat : [], width, height, holes)
          const isFlat = isVisible && !flat
          element.style.visibility = isFlat ? 'visible' : 'hidden'
          if (!isFlat) continue
          element.style.transform = isStill ? `translate(${String(Math.round(quad[0].x))}px, ${String(Math.round(quad[0].y))}px)` : transformTo(width, height, quad)
          const onPage = pointOn(width, height, quad)
          element.style.clipPath = cutOut({ width, height }, { x: width / 2, y: height / 2, angle: 0, scaleX: 1, scaleY: 1 }, holes.map((hole) => hole.map(onPage)))
          hideBelowRubber(element, { x: 0, y: 0 }, rubber?.map(onPage) ?? null)
        }
      },
      onOpen: () => { setHasOpened(true) },
      onHome,
    })
  })
  useEffect(() => {
    // The book waits for its strip.
    side?.setLedgerInHand(isOpen || taken !== null)
  }, [side, isOpen, taken])

  useEffect(() => {
    const { current } = wantsFocus
    if (current === null || !hasOpened || turn || taken || rise || !isOpen) return
    wantsFocus.current = null
    const chosen = current === '' ? null : root.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(current)}"]`)
    ;(chosen ?? root.current?.querySelector<HTMLElement>('.ledger-side:not([inert]) [data-entry]'))?.focus({ preventScroll: true })
  })

  /** @param focus the reader or the invite whose strip gets the focus, or `''` for the first one of the pages */
  const goTo = (next: number, focus = '') => {
    const target = Math.max(0, Math.min(last, next))
    wantsFocus.current = focus
    setPage(pagesOfSpread(target, hasTwoPages).left ?? target)
    if (target !== spread && engine && turn === null) setTurn({ from: spread, to: target })
  }
  const showStrip = (index: number) => {
    const entry = strips[index]
    if (!entry) return
    setLastFound(entry.id)
    goTo(spreadOfPage(placeStrip(index, list).page, hasTwoPages), entry.id)
    if (spreadOfPage(placeStrip(index, list).page, hasTwoPages) === spread) root.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry.id)}"]`)?.focus({ preventScroll: true })
  }
  /** Each press goes to the next new reader, and after the last one to the first one again. */
  const showNew = () => {
    const before = strips.findIndex(({ id }) => id === lastNew)
    const index = fresh.find((at) => at > before) ?? fresh[0]
    if (index === undefined) return
    setLastNew(strips[index]?.id ?? null)
    showStrip(index)
  }
  /** One strip is in the hand at a time. The strip of the administrator is glued. */
  const take = (index: number) => {
    const entry = strips[index]
    if (!entry || taken || turn || rise || next !== null) return
    // The pull of a slip is the first of the two motions that cancel its invite.
    if (entry.slip) invitesModel.offerCancel(entry.id)
    else model.goBack()
    if (book && entry.reader?.linkExpiresAtMillis != null) setNext(index)
    else setTaken({ entry, index, isWanted: true })
  }
  const putBack = () => {
    if (!taken) return false
    if (envelope.current) {
      envelope.current.dismiss()
      return true
    }
    // The answer of the server comes first.
    if (!readers.step.running && !invites.step.running) setTaken({ ...taken, isWanted: false })
    return true
  }
  useImperativeHandle(ref, () => ({
    putBack,
    press: (key) => {
      if (!isOpen || taken || next !== null || rise) return false
      const focused = strips.findIndex(({ id }) => id === (document.activeElement as HTMLElement | null)?.dataset['entry'])
      const turns: Record<string, () => void> = {
        ArrowDown: () => { showStrip(Math.min(strips.length - 1, focused + 1)) },
        ArrowUp: () => { showStrip(Math.max(0, focused - 1)) },
        ArrowRight: () => { goTo(spread + 1) },
        PageDown: () => { goTo(spread + 1) },
        ArrowLeft: () => { goTo(spread - 1) },
        PageUp: () => { goTo(spread - 1) },
        Home: () => { showStrip(0) },
        End: () => { showStrip(strips.length - 1) },
      }
      if (turns[key]) {
        turns[key]()
        return true
      }
      if (!/^[\p{L}\p{N}]$/u.test(key)) return false
      const found = findByLetter(readers.strips.map(({ id, userName }) => ({ id, sortName: userName })), /\p{L}/u.test(key) ? key : '#', lastFound, formats().compare)
      if (found === null) return false
      showStrip(strips.findIndex(({ id }) => id === found))
      return true
    },
  }))

  const rectOf = (index: number, isLeftHand: boolean) => ({ left: (isLeftHand ? LEDGER.width - STRIP.x - STRIP.width : STRIP.x) * unit, top: placeStrip(index, list).top * unit, width: (strips[index] ? widthOf(lookOf(strips[index])) : STRIP.width) * unit, height: STRIP.height * unit })
  /** The end of a link that is too old. The pen struck it through after its envelope was gone. */
  const oldLinkOf = (id: string): OldLink | null => {
    const until = old.get(id)
    if (until === undefined) return null
    const isStruck = struck.get(id) === until
    return { until, isStruck, isDry: dry.get(id) === until, onDry: () => { setDry((before) => new Map([...before, [id, until]])) } }
  }
  const sides = ledgerSides(low, high, hasTwoPages)
  const hasTab = tabSides(low, high, hasTwoPages)
  const sideOf = (each: Side) => {
    const index = sides[each]
    if (index === null) return null
    const isLeftHand = each === 'left' || each === 'back'
    const { start, end } = stripsOn(index, list)
    const left = leavingStrip(index, list, rise)
    const leaving = left === null ? undefined : strips[left]
    const shown = strips.slice(start, end).map((entry, row) => ({ entry, at: start + row }))
    const free = placeStrip(list.readers, list)
    const [hasBack, hasNext] = [(isLeftHand || !hasTwoPages) && index > 0, (!isLeftHand || !hasTwoPages) && index < pages - 1]
    return (
      <div
        key={each}
        ref={(element) => { elements.current[each] = element }}
        className="paper ledger-side"
        data-layer
        data-plain={!engine}
        data-night={isNight}
        inert={turn !== null || taken !== null || next !== null || rise !== null || !isOpen || each === 'front' || each === 'back'}
        // Without the 3D scene, the page stands where the open book would be. The papers in the hand have their places from the same plan.
        style={{ width, height, ...(!engine && { left: isLeftHand ? plan.fold - width : plan.fold, top: plan.top }) }}
      >
        {index === 0 && <h2>{ledgerTitle()}</h2>}
        {index === 0 && fresh.length > 0 && (
          <button type="button" className="paper-word ledger-new" data-quiet onClick={showNew}>
            {newReaders(fresh.length)}
          </button>
        )}
        {([['reader', speakReaders(readers.strips.length)], ['slip', speakInvites(invites.slips?.length ?? 0)]] as const).map(([kind, name]) => {
          const own = shown.filter(({ entry }) => entry[kind])
          return own.length > 0 && (
            <ul key={kind} aria-label={name}>
              {own.map(({ entry, at }) => <Strip key={entry.id} entry={entry} move={moveOf(at, list, rise)} isBelow={rise !== null && at > rise.from && at < rise.end} isOut={at === out} oldLink={oldLinkOf(entry.id)} outer={isLeftHand ? 'left' : 'right'} style={rectOf(at, isLeftHand)} onTake={() => { take(at) }} />)}
            </ul>
          )
        })}
        {leaving && left !== null && <ul aria-hidden><Strip entry={leaving} move="OUT" isBelow={end > start} isOut={false} oldLink={oldLinkOf(leaving.id)} outer={isLeftHand ? 'left' : 'right'} style={{ ...rectOf(left, isLeftHand), top: PAGE.head * unit }} onTake={() => undefined} /></ul>}
        {index === 0 && strips.length === 1 && !hasNoSlips && <p className="ledger-pencil" style={{ top: placeStrip(1, listOf(2)).top * unit }}>{onlyReader()}</p>}
        {hasNoSlips && index === free.page && <p className="ledger-pencil" style={{ top: free.top * unit }}>{invitesFailed()}</p>}
        {index === pages - 1 && readers.unfinishedDeletions > 0 && <p className="ledger-pencil" data-low>{unfinishedText(readers.unfinishedDeletions)}</p>}
        {tabs.map(({ name, index: first, page: at, top, height: high }) => hasTab(each, at) && (
          <button
            key={name}
            type="button"
            className="book-tab ledger-tab"
            data-invites={name === INVITES}
            aria-label={name === INVITES ? undefined : speakTab(name)}
            style={{ top: top * unit, height: high * unit, width: TAB.out * unit, [isLeftHand ? 'right' : 'left']: width }}
            onClick={() => { showStrip(first) }}
          >
            {name === INVITES ? invitesTab() : name}
          </button>
        ))}
        <div className="ledger-foot" data-hand={isLeftHand ? 'left' : 'right'}>
          <span>{hasBack && <button type="button" className="paper-word" data-quiet onClick={() => { goTo(spread - 1) }}>{previousWord()}</button>}</span>
          <span>{pageNumber(index + 1)}</span>
          <span>
            {!isLeftHand && <button type="button" className="paper-word" data-quiet onClick={() => { close() }}>{closeWord()}</button>}
            {hasNext && <button type="button" className="paper-word" data-quiet onClick={() => { goTo(spread + 1) }}>{nextWord()}</button>}
          </span>
        </div>
      </div>
    )
  }
  const inHand = {
    engine, side, plan, screen, announce, isListThere, overlap,
    page: placeStrip(Math.max(0, out), list).page,
    slot: rectOf(Math.max(0, out), hasTwoPages && placeStrip(Math.max(0, out), list).page % 2 === 0),
    isWanted: taken?.isWanted === true && isOpen,
    onPutBack: putBack,
    onGone: (isTorn: boolean) => {
      model.goBack()
      invitesModel.goBack()
      linkModel.goBack()
      const after = isTorn ? (strips[out + 1] ?? strips[out - 1]) : strips[out]
      wantsFocus.current = after?.id ?? ''
      root.current?.style.setProperty('--rise', '0')
      setTaken(null)
      if (isTorn && engine) setRise({ from: out, end: (taken?.entry.slip ? strips.length : list.readers) - 1, value: 0 })
    },
  }
  return (
    <div ref={root} className="ledger" role="group" aria-label={ledgerTitle()} data-plain={!engine} data-open={hasOpened && isOpen} style={{ '--mm': `${String(unit)}px`, '--least': `${String(LEAST_TEXT_PX)}px` } as CSSProperties}>
      {SIDES.map(sideOf)}
      {taken?.entry.reader && out >= 0 && <StripInHand key={taken.entry.id} {...inHand} {...{ link, linkModel }} oldLink={old.get(taken.entry.id) ?? null} envelopeRef={envelope} model={model} step={readers.step} reader={taken.entry.reader} now={readers.strips.find(({ id }) => id === taken.entry.id) ?? null} />}
      {taken?.entry.slip && out >= 0 && <InviteInHand key={taken.entry.id} {...inHand} model={invitesModel} step={invites.step} slip={taken.entry.slip} isThere={isStillThere} />}
      {engine && LEAF_SIDES.map((each) => <div key={`bent ${each}`} aria-hidden ref={(host) => { bent.current[each] = host && new WordStrips(host) }} />)}
    </div>
  )
}

interface OldLink {
  until: number
  isStruck: boolean
  isDry: boolean
  onDry: () => void
}

interface StripProps {
  entry: Entry
  oldLink: OldLink | null
  move: 'UP' | 'IN' | 'OUT' | null
  /** Its neighbor moves up over it, so it hides a part of the words. */
  isBelow: boolean
  isOut: boolean
  /** The end at the outer edge of the page. The envelope with the link of the reader sticks out there. */
  outer: 'left' | 'right'
  style: CSSProperties
  onTake: () => void
}

/** The words of a strip in its slits. A strip with something to do comes out with a press. */
function Strip({ entry, oldLink, move, isBelow, isOut, outer, style, onTake }: StripProps) {
  const { reader, slip } = entry
  const word = reader ? stateWord(reader, oldLink?.until) : null
  const [first, day, second] = reader ? [reader.userName, dayOf(reader.createdAtMillis), reader.displayName] : [inviteWord(), inviteUntil(slip), inviteMaker(slip)]
  const words = (
    <>
      <span className="ledger-user">{first}</span>
      <span className="ledger-since">{day}</span>
      {second !== null && <span className="ledger-name" dir="auto">{second}</span>}
      {word !== null && (
        <span className="ledger-state" data-struck={oldLink?.isStruck ? (oldLink.isDry ? 'dry' : 'wet') : undefined} onAnimationEnd={oldLink?.onDry}>
          {word}
          {oldLink?.isStruck && <PenStrokes />}
        </span>
      )}
    </>
  )
  const own = { className: 'ledger-strip', 'data-entry': entry.id, 'data-state': reader?.state, 'data-out': isOut, 'data-letter': reader?.linkExpiresAtMillis == null ? undefined : outer, 'aria-label': reader ? speakStrip(reader, oldLink !== null) : speakInvite(slip) }
  const hasActions = !reader || reader.actions.length > 0
  return (
    <li className="ledger-slot" data-move={move ?? undefined} data-below={isBelow} style={style}>
      {hasActions ? <button type="button" {...own} onClick={onTake}>{words}</button> : <div {...own} role="group" tabIndex={0}>{words}</div>}
    </li>
  )
}
