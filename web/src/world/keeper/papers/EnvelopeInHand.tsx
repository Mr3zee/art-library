import type { PasswordLinkView, PasswordLinkViewModel, ReaderStripView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { tokens } from '../../../design/design.ts'
import { playSound } from '../../../sound/player.ts'
import { useLatest } from '../../../useLatest.ts'
import { LEAST_TEXT_PX } from '../../deskPlan.ts'
import type { Engine } from '../../Engine.ts'
import { heightFor, MARGIN } from '../../friends/Envelope3D.ts'
import type { HalfPlace } from '../../friends/tornFall.ts'
import type { Materials } from '../../materials/materials.ts'
import { ENVELOPE } from '../../objects/plans.ts'
import { cutOut, type Point } from '../../papers/cutOut.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import type { Paper, ScreenPose } from '../../papers/Papers.ts'
import type { Rect } from '../../papers/rect.ts'
import { halfOf, polygonOf, seedOf, tearLine } from '../../papers/tearLine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import type { LedgerPlan } from '../ledgerPlan.ts'
import { envelopeSpoken, linkGoneSpoken, sealedSpoken, sealUntil } from '../words.ts'
import { after, follow, type EnvelopeFacts, type EnvelopeStage } from './envelopeStage.ts'
import { BlankWords, LinkWords, LongestWords } from './EnvelopeWords.tsx'
import { hiddenScale, placeSealed, placeSheet, wayBehind, widthOfSheet, type BehindStrip } from './envelopeWay.ts'
import { onlyOnce } from './onlyOnce.ts'
import type { Overlap } from './Overlap.ts'
import { SEAL_AT, SEAL_SHARE, SealedEnvelope } from './SealedEnvelope.ts'
import { sheetWordsOf, type SheetWords } from './sheetWords.ts'

const UNIT = tokens['size.slip-grain']
/** Without the 3D scene, and for the order of the papers: in front of the strip. The depth comes from the ledger. */
const Z = 1960
/** The depths before the pages of the ledger in millimeters. The strip in the hand lies between them. */
const BEFORE_PAGES = { behind: 14, front: 75 } as const
const EDGE = 12
/** The size of the letters in the ledger, as in `ledger.css`. */
const letterOf = (unit: number) => Math.max(LEAST_TEXT_PX * 1.08, unit * 5.6)

export type LinkAction = EnvelopeFacts['action']

export interface EnvelopeHandle {
  /** Goes one step back, or seals the envelope. A motion on its way goes to its end first. */
  dismiss: () => void
}

export interface EnvelopeInHandProps {
  ref: Ref<EnvelopeHandle>
  engine: Engine | null
  side: KeeperSide | null
  plan: LedgerPlan
  screen: { width: number; height: number }
  /** The strip of the reader on the window. */
  strip: Rect
  /** The opposite page, or `null` in a window with one page. */
  page: Rect | null
  /** The upper edge of the words at the foot of the pages. */
  foot: number
  toward: BehindStrip['toward']
  action: LinkAction
  /** What the server says now, or `null` when the account is gone. */
  reader: ReaderStripView | null
  userName: string
  link: PasswordLinkView
  model: PasswordLinkViewModel
  /** The strip stays out, too. */
  isWanted: boolean
  overlap: Overlap
  announce: (text: string) => void
  /** The envelope waits beside the strip for the second motion, or not any more. */
  onAsking: (isAsking: boolean) => void
  onGone: () => void
}

/** The words before the envelope opens. After that, the envelope sets how much of them is out, and React doesn't write this style again. */
const IN_ENVELOPE = { clipPath: 'inset(50%)' } as const

/**
 * The envelope with the link for a new password. A blank one comes from the rack and opens. The administrator writes the link, copies it, and seals the
 * envelope, and it goes behind the strip of its reader. An envelope with an open link comes out from there again, and it tears when its link ends.
 */
export function EnvelopeInHand(props: EnvelopeInHandProps) {
  const { plan, screen } = props
  const width = widthOfSheet(props, letterOf(plan.unit))
  const [height, setHeight] = useState<number | null>(null)
  const least = Math.round(heightFor(width / UNIT) * UNIT)
  const measure = (words: HTMLDivElement | null) => {
    if (words) setHeight(Math.min(screen.height - 2 * EDGE, Math.max(least, Math.ceil(words.getBoundingClientRect().height) + 2)))
  }
  if (height === null) return <div ref={measure} className="envelope-measure" aria-hidden inert style={{ width }}><LongestWords user={props.userName} /></div>
  return <Envelope {...props} size={{ width, height }} />
}

function Envelope({ ref, engine, side, plan, screen, strip, page, foot, toward, action, reader, userName, link, model, isWanted, overlap, announce, onAsking, onGone, size }: EnvelopeInHandProps & { size: { width: number; height: number } }) {
  const [rect] = useState(() => (action === 'WRITE' ? placeSheet({ strip, page, screen, foot }, letterOf(plan.unit), size.height) : placeSealed(size, { strip, page, screen, foot })))
  const { width, height } = rect
  const { step, sheet } = link
  /** The end of the link in this envelope. */
  const [until, setUntil] = useState<number | null>(action === 'CANCEL' ? (reader?.linkExpiresAtMillis ?? null) : null)
  if (sheet && until !== sheet.expiresAtMillis) setUntil(sheet.expiresAtMillis)
  const isWritten = action === 'WRITE' && until !== null
  const [written, setWritten] = useState<SheetWords | null>(null)
  const newWords = sheet ? sheetWordsOf(sheet, written) : written
  if (newWords !== written) setWritten(newWords)
  const facts: EnvelopeFacts = { action, isAsked: step.offered != null, isBusy: step.running != null, hasSheet: sheet != null, isWritten, hasLink: reader?.linkExpiresAtMillis != null }
  const [stage, setStage] = useState<EnvelopeStage>('coming')
  const next = follow(stage, facts)
  if (next !== stage) setStage(next)
  /** The seal has its face, and the hand writes the time below it. */
  const [hasSeal, setHasSeal] = useState(action === 'CANCEL')
  const isBusy = step.running != null

  const paper = useRef<Paper | null>(null)
  const envelope = useRef<SealedEnvelope | null>(null)
  const words = useRef<HTMLDivElement>(null)
  const front = useRef<HTMLDivElement>(null)
  const halves = useRef<Record<'left' | 'right', HTMLDivElement | null>>({ left: null, right: null })
  const torn = useRef<Record<'left' | 'right', HalfPlace> | null>(null)
  const seed = seedOf(`letter ${reader?.id ?? userName}`)
  const [line] = useState(() => tearLine(seed))
  const outer = { width: width + 2 * MARGIN * UNIT, height: height + 2 * MARGIN * UNIT }
  const pageDepth = () => side?.ledger.pageDepth ?? 0
  const behindPlan = (): BehindStrip => ({ strip, size: outer, toward, behind: pageDepth() + BEFORE_PAGES.behind, front: pageDepth() + BEFORE_PAGES.front })

  const latest = useLatest({
    end: () => {
      const following = after(stage, facts)
      if (following === null) onGone()
      else setStage(following)
    },
    /** Tells the words around the envelope where it is. */
    follow: () => {
      const { current: own } = paper
      const { current: made } = envelope
      if (!own || !made) return
      const [now = rect] = own.covered
      const scale = now.width / width
      const edge = MARGIN * UNIT * scale
      const { fallen } = made.envelope
      const around = (left: number, top: number, wide: number, high: number): Point[] => [{ x: left, y: top }, { x: left + wide, y: top }, { x: left + wide, y: top + high }, { x: left, y: top + high }]
      if (torn.current) {
        overlap.setEnvelope((['left', 'right'] as const).map((name) => {
          const { x, y, angle } = torn.current?.[name] ?? { x: 0, y: 0, angle: 0 }
          const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
          return halfOf(line, name).map((point) => {
            const [dx, dy] = [(point.x - 0.5) * outer.width, (point.y - 0.5) * outer.height]
            return { x: rect.left + width / 2 + x * UNIT + dx * cos - dy * sin, y: rect.top + height / 2 + y * UNIT + dx * sin + dy * cos }
          })
        }), false)
        return
      }
      const outlines = [around(now.left, now.top, now.width, now.height)]
      if (fallen !== null) {
        const top = now.top - edge + fallen * UNIT * scale
        const [wide, high] = [now.width + 2 * edge, now.height + 2 * edge]
        outlines.push(around(now.left - edge, top, wide, high))
        // The open flap stands above the envelope.
        const flap = made.envelope.raisedFlap
        if (flap.length > 0) outlines.push(flap.map(({ x, y }) => ({ x: rect.left + x * UNIT, y: rect.top + y * UNIT })))
      }
      overlap.setEnvelope(outlines, own.depth < pageDepth() + (BEFORE_PAGES.behind + BEFORE_PAGES.front) / 2 && own.covered.length > 0 && hasSeal)
    },
    cut: (holes: readonly (readonly Point[])[]) => {
      const [now = rect] = paper.current?.covered ?? []
      const scale = now.width / width
      if (front.current) front.current.style.clipPath = cutOut(outer, { x: now.left + now.width / 2, y: now.top + now.height / 2, angle: 0, scaleX: scale, scaleY: scale }, holes)
    },
    onAsking,
  })
  useLayoutEffect(() => {
    const leave = overlap.listen('envelope', (holes) => { latest.cut(holes) })
    return () => {
      leave()
      overlap.setEnvelope([], false)
    }
  }, [overlap, latest])

  useEffect(() => {
    const { current: made } = envelope
    const end = () => { latest.end() }
    switch (stage) {
      case 'opening':
        playSound('paper')
        if (made) made.envelope.unfold(end)
        else end()
        break
      case 'folding':
        playSound('paper')
        if (made) made.envelope.fold(true, end)
        else end()
        break
      case 'sealing':
        if (made) made.close(() => { setHasSeal(true) })
        else setHasSeal(true)
        break
      case 'tearing':
        announce(linkGoneSpoken())
        if (made) {
          made.tear((left, right) => {
            for (const [name, { x, y, angle }] of [['left', left], ['right', right]] as const) {
              const half = halves.current[name]
              if (half) half.style.transform = `translate(${(x * UNIT).toFixed(2)}px, ${(y * UNIT).toFixed(2)}px) rotate(${angle.toFixed(4)}rad)`
            }
            torn.current = { left, right }
            latest.follow()
            engine?.changeShadows()
          }, end)
        } else end()
        break
      case 'leaving':
        if (isWritten) announce(sealedSpoken())
        break
    }
    // One motion for each stage. The other values belong to its start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage])
  const isAsking = stage === 'asking'
  useEffect(() => {
    latest.onAsking(isAsking)
  }, [isAsking, latest])
  // The ledger closes. The envelope goes first, and its link is forgotten.
  const hasSheet = sheet != null
  useEffect(() => {
    if (isWanted) return
    model.goBack()
    // Without a copy, the first call only asks.
    model.closeSheet()
    model.closeSheet()
  }, [isWanted, hasSheet, model])
  const canPress = stage === 'open' && !isBusy
  const mustCopy = sheet?.isCloseRefused === true
  useEffect(() => {
    if (canPress) words.current?.querySelector<HTMLElement>('.envelope-ways button')?.focus({ preventScroll: true })
  }, [canPress, hasSheet, mustCopy])
  const dismiss = () => {
    if (isBusy) return
    if (sheet) model.closeSheet()
    else model.goBack()
  }
  useImperativeHandle(ref, () => ({ dismiss }))

  const [build] = useState(() => (materials: Materials) => {
    if (!engine || !side) return { parts: [], dispose: () => undefined }
    const made = new SealedEnvelope({
      materials,
      paper: side.ledger.envelopePaper,
      wax: side.ledger.waxInHand,
      motor: engine.motor,
      width: width / UNIT,
      height: height / UNIT,
      seed,
      isSealed: action === 'CANCEL',
      depth: () => (window.innerHeight - rect.top + height * ENVELOPE.flap) / UNIT + 3 * MARGIN,
      away: () => ({ x: (window.innerWidth - rect.left - width / 2) / UNIT, y: -(window.innerHeight - rect.top) / UNIT }),
      onShow: (outline) => {
        const { current } = words
        if (current) current.style.clipPath = outline === null ? '' : outline.length === 0 ? 'inset(50%)' : `polygon(${outline.map(({ x, y }) => `${(x * UNIT).toFixed(1)}px ${(y * UNIT).toFixed(1)}px`).join(', ')})`
        latest.follow()
        engine.changeShadows()
      },
      onSheet: ({ x, y, z }) => {
        const place = engine.project(x, y, z)
        return { x: (place.x - rect.left) / UNIT, y: (place.y - rect.top) / UNIT }
      },
    })
    envelope.current = made
    return {
      parts: made.parts,
      onPlace: () => { latest.follow() },
      dispose: () => {
        made.dispose()
        envelope.current = null
      },
    }
  })
  const home = (): ScreenPose => {
    if (action === 'WRITE' && !isWritten) {
      // The open ledger is in front of the rack, so the hand brings the envelope from below the window, at the side of the rack.
      return { x: screen.width * 0.2, y: screen.height + height, scale: 1, angle: -0.14, z: pageDepth() + BEFORE_PAGES.front }
    }
    const plan = behindPlan()
    return {
      x: strip.left + strip.width / 2, y: strip.top + strip.height / 2, scale: hiddenScale(strip, outer), angle: 0, z: plan.behind,
      behind: { way: (value, to) => ({ ...wayBehind(value, to, plan), tilt: 0 }), end: Infinity },
    }
  }
  const time = until !== null && hasSeal ? sealUntil(until) : null
  const timeStyle = { top: `${((SEAL_AT + (SEAL_SHARE * outer.width) / outer.height) * 100).toFixed(1)}%` }
  return (
    <PaperLayer
      engine={engine}
      className="ledger-envelope"
      isOpen={stage !== 'leaving'}
      rect={rect}
      unit={UNIT}
      z={Z}
      depth={() => pageDepth() + BEFORE_PAGES.front}
      home={home}
      build={build}
      handleRef={paper}
      onStill={(isStill) => { if (isStill && stage === 'coming') latest.end() }}
      onGone={latest.end}
    >
      {(stage === 'opening' || stage === 'open' || stage === 'folding' || !hasSeal) && (
        <div ref={words} className="envelope-sheet" role="group" aria-label={envelopeSpoken(userName)} aria-busy={isBusy} inert={stage !== 'open'} style={engine ? IN_ENVELOPE : undefined} onKeyDown={onlyOnce}>
          {written
            ? <LinkWords link={sheet?.link ?? null} words={written} announce={announce} onCopied={() => { model.markCopied() }} onSeal={dismiss} />
            : <BlankWords user={userName} replacesLink={link.replacesLink} isBusy={isBusy} onWrite={() => { playSound('pen'); model.confirm() }} onPutBack={dismiss} />}
        </div>
      )}
      {time !== null && stage !== 'tearing' && (
        <div ref={front} className="envelope-front" style={{ inset: -MARGIN * UNIT }}>
          <p style={timeStyle} data-new={stage === 'sealing'} onAnimationEnd={() => { if (stage === 'sealing') latest.end() }}>{time}</p>
        </div>
      )}
      {time !== null && stage === 'tearing' && (['left', 'right'] as const).map((name) => (
        <div key={name} ref={(half) => { halves.current[name] = half }} className="envelope-front" aria-hidden style={{ inset: -MARGIN * UNIT, clipPath: polygonOf(halfOf(line, name)) }}><p style={timeStyle}>{time}</p></div>
      ))}
    </PaperLayer>
  )
}
