import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { useLatest } from '../../../useLatest.ts'
import { LENS } from '../../CameraRig.ts'
import type { Engine } from '../../Engine.ts'
import { RubberPaper } from '../../friends/RubberPaper.tsx'
import type { Materials } from '../../materials/materials.ts'
import { cutOut, type Point } from '../../papers/cutOut.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import type { Paper } from '../../papers/Papers.ts'
import type { Rect } from '../../papers/rect.ts'
import { hideBelowRubber } from '../../papers/rubberMask.ts'
import { seedOf } from '../../papers/tearLine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { LEDGER, type LedgerPlan } from '../ledgerPlan.ts'
import { FoldedStrip, type PaperSides } from './FoldedStrip.ts'
import type { SheetSize } from './stripForm.ts'
import { outlineOfQuad, placeHalf, quadsOf, StripWords } from './stripWords.ts'
import { onlyOnce } from './onlyOnce.ts'
import type { Overlap } from './Overlap.ts'
import { placeInHand } from './stripPlace.ts'
import type { StripStages } from './useStripStage.ts'

/** Without the 3D scene, and for the order of the papers. The depth comes from the ledger. */
const Z = 1900
/** The strip lies so far in front of the pages that a panel can fold behind it, in millimeters. */
const BEFORE_PAGES = 30
/** The front of the folded strip is so far before the page at the start of its way. It has five layers, 1 mm in all, and the strips beside it are 0.3 mm high. */
const ON_PAGE = 1.6
/** The first tear pulls the strip so far to the edge of the page, in millimeters. */
const PULL = 9

/** A falling half turns a little, so its corner is so far above its upper edge, in millimeters. */
const TURNED = 24

/** What each strip in the hand gets from the pages of the ledger. */
export interface InHandProps {
  engine: Engine | null
  side: KeeperSide | null
  plan: LedgerPlan
  screen: { width: number; height: number }
  page: number
  /** The slits of the strip on its page. */
  slot: Rect
  isWanted: boolean
  /** Without the role, the app has no list any more. Then nobody took the strip away. */
  isListThere: boolean
  overlap: Overlap
  announce: (text: string) => void
  onPutBack: () => void
  /** @param isTorn the strip doesn't go back */
  onGone: (isTorn: boolean) => void
}

interface StripSheetProps extends Pick<InHandProps, 'engine' | 'side' | 'plan' | 'screen' | 'page' | 'slot' | 'overlap' | 'onGone'> {
  id: string
  stages: StripStages
  size: SheetSize
  sides: PaperSides
  /** The gray side is in front. */
  isGray: boolean
  /** The corner that shows the other side, and the first tear. */
  mark: { isLifted: boolean; isNotched: boolean }
  /** The reader can press the words now. */
  isUsable: boolean
  /** The words have other ways after this changed, so the first one gets the focus. */
  ways: string | null
  label: string
  /** The strip shows its other side now. @returns the gray side is in front */
  onTurned?: () => boolean
  /** A press on a button with `data-second` counts only when the paper is still: the second motion begins after the first one ended. */
  children: ReactNode
}

/** The paper of a strip out of its slits: its way to the opposite page and back, its folds, its other side, and its tear. Its words are the children. */
export function StripSheet({ engine, side, plan, screen, page, slot, overlap, id, stages, size, sides, isGray, mark: { isLifted, isNotched }, isUsable, ways, label, onTurned, onGone, children }: StripSheetProps) {
  const { stage, setStage, isTurned } = stages
  const isLeftHand = plan.hasTwoPages && page % 2 === 0
  const place = placeInHand(plan, size, slot, isLeftHand, screen)
  const rect = { ...place, left: place.left + (isNotched ? (isLeftHand ? 1 : -1) * PULL * plan.unit : 0) }
  const home = { left: plan.fold + (isLeftHand ? -LEDGER.width * plan.unit : 0) + slot.left, top: plan.top + slot.top, width: slot.width, height: slot.height }

  const paper = useRef<Paper | null>(null)
  const sheet = useRef<FoldedStrip | null>(null)
  const source = useRef<HTMLDivElement>(null)
  const copies = useRef<HTMLDivElement>(null)
  const words = useRef<StripWords | null>(null)
  const latest = useLatest({
    /** Brings the words to their paper, and tells the pages of the ledger what is in front of them. */
    follow: () => {
      const { current: strip } = sheet
      const { current: copied } = words
      if (!strip || !copied || !paper.current) return
      const { pose, panels } = strip
      const [first = rect] = paper.current.covered
      const isFlat = pose.open === 1 && pose.fall === null
      if (pose.fall) copied.tear(strip.seed, pose.fall, rect.width / size.width)
      else if (isFlat) copied.rest()
      else copied.fold(quadsOf(panels, rect, size.width, screen, LENS), panels, rect)
      const outlines = pose.fall
        ? (['left', 'right'] as const).map((half) => placeHalf(strip.seed, half, pose.fall?.[half] ?? { x: 0, y: 0, angle: 0 }, first, size))
        : pose.open === 0 ? [outlineOfQuad([{ x: first.left, y: first.top }, { x: first.left + first.width, y: first.top }, { x: first.left, y: first.top + first.height }, { x: first.left + first.width, y: first.top + first.height }])]
          : quadsOf(panels, first, size.width, screen, LENS).map(outlineOfQuad)
      overlap.setStrip(outlines)
    },
    /** The rubber lies on the strip, and an end of it can be over the pages. */
    coverWithRubber: (outline: readonly Point[] | null) => {
      if (source.current) hideBelowRubber(source.current, { x: rect.left, y: rect.top }, outline)
      overlap.setRubber(outline)
    },
    /** The envelope lies on the strip. */
    cut: (holes: readonly (readonly Point[])[]) => {
      const [first = rect] = paper.current?.covered ?? []
      const box = { width: rect.width, height: rect.height * size.panels }
      const [scaleX, scaleY] = [first.width / rect.width, first.height / rect.height]
      if (source.current) source.current.style.clipPath = cutOut(box, { x: first.left + first.width / 2, y: first.top + (box.height * scaleY) / 2, angle: 0, scaleX, scaleY }, holes)
    },
    turned: () => {
      const isGrayNow = onTurned?.()
      if (isGrayNow !== undefined) sheet.current?.setGray(isGrayNow)
    },
    onGone,
  })
  const [build] = useState(() => (materials: Materials) => {
    if (!engine || !side) return { parts: [], dispose: () => undefined }
    const made = new FoldedStrip(materials, side.ledger.leafPaper, engine.motor, { size, sides, seed: seedOf(id), isGray })
    sheet.current = made
    made.onForm = () => { latest.follow() }
    return {
      parts: made.parts,
      onPlace: () => { latest.follow() },
      dispose: () => {
        made.dispose()
        sheet.current = null
        overlap.setStrip([])
        overlap.setRubber(null)
      },
    }
  })
  useLayoutEffect(() => {
    if (copies.current && source.current) words.current = new StripWords(copies.current, source.current, size)
  }, [size])
  useLayoutEffect(() => {
    return overlap.listen('strip', (holes) => { latest.cut(holes) })
  }, [overlap, latest])
  // The copies show what the words show now.
  useLayoutEffect(() => {
    if (!engine) return
    words.current?.copy(stage === 'tearing' ? 2 : undefined)
    latest.follow()
  }, [engine, latest, isGray, stage])

  useEffect(() => {
    const { current: strip } = sheet
    const next = (stage: StripStages['stage']) => () => { setStage(stage) }
    switch (stage) {
      case 'unfolding':
        if (strip) strip.setOpen(true, next('open'))
        else next('open')()
        break
      case 'folding': {
        const end = next(isTurned ? 'turning' : 'leaving')
        if (strip) strip.setOpen(false, end)
        else end()
        break
      }
      case 'turning':
        if (paper.current && strip) paper.current.turnOver(latest.turned, next('leaving'))
        else {
          latest.turned()
          next('leaving')()
        }
        break
      case 'tearing':
        if (strip) strip.tear(((screen.height - rect.top) * size.width) / rect.width + TURNED, () => { latest.onGone(true) })
        else latest.onGone(true)
        break
    }
    // One motion for each stage. The other values belong to its start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage])
  useEffect(() => {
    if (stage === 'open') sheet.current?.setMark(isLifted, isNotched)
  }, [stage, isLifted, isNotched])
  useEffect(() => {
    if (stage === 'open' && isUsable) source.current?.querySelector<HTMLElement>('.ledger-card-ways button')?.focus({ preventScroll: true })
  }, [stage, isUsable, ways])

  /** The second click of a double click isn't a motion of its own. */
  const guardSecond = (event: MouseEvent) => {
    const isStill = event.detail <= 1 && sheet.current?.isMoving !== true && (!engine || paper.current?.element.dataset['still'] === 'true')
    if (!isStill && event.target instanceof Element && event.target.closest('[data-second]')) event.stopPropagation()
  }
  return (
    <PaperLayer
      engine={engine}
      className="ledger-card"
      isOpen={stage !== 'leaving'}
      rect={rect}
      unit={rect.width / size.width}
      z={Z}
      home={() => ({ x: home.left + home.width / 2, y: home.top + home.height / 2, scale: home.width / rect.width, angle: 0, z: (side?.ledger.pageDepth ?? Z) + ON_PAGE })}
      depth={() => (side?.ledger.pageDepth ?? Z) + BEFORE_PAGES}
      build={build}
      handleRef={paper}
      onStill={(isStill) => { if (isStill) setStage((stage) => (stage === 'coming' ? 'unfolding' : stage)) }}
      onGone={() => { latest.onGone(false) }}
      style={{ '--panel': `${String(rect.height)}px`, '--panels': size.panels, '--mm': `${String(plan.unit)}px` } as CSSProperties}
    >
      <RubberPaper engine={engine} unit={plan.unit} z={Z} waits={stage !== 'open'} onPlace={latest.coverWithRubber}>
        <div ref={source} className="ledger-card-words" role="group" aria-label={label} data-gray={isGray} inert={!isUsable} onKeyDown={onlyOnce} onClickCapture={guardSecond}>
          {children}
        </div>
        <div ref={copies} className="ledger-card-copies" aria-hidden />
      </RubberPaper>
    </PaperLayer>
  )
}
