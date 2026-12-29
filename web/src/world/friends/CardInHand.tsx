import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { outlineOf, type Point } from '../papers/cutOut.ts'
import { PaperLayer, type PaperParts } from '../papers/PaperLayer.tsx'
import type { Paper, ScreenPose } from '../papers/Papers.ts'
import type { Rect } from '../papers/rect.ts'
import { hideBelowRubber } from '../papers/rubberMask.ts'
import { homeOf } from './cardPlace.ts'
import { HolderContext } from './holder.ts'
import { RubberPaperContext, useIsRubbing } from './inkRubber.ts'
import { RubberPaper } from './RubberPaper.tsx'
import { halfOf, tearLine } from '../papers/tearLine.ts'
import { TornCard3D } from './TornCard3D.ts'
import type { HalfPlace } from './tornFall.ts'

const UNIT = tokens['size.slip-grain']
/** The first pull lifts the card. */
const LIFT = 14

/** The thing that lies on the card, on the window. */
interface Tool {
  outline: readonly Point[] | null
}

const lay = (tool: Tool, outline: Tool['outline']) => {
  tool.outline = outline
}

export interface CardHandle {
  /** The words have a hole where a tool is on the card. */
  cover: (tool: readonly Point[] | null) => void
  /** Turns the card over. @param onSide the reader sees only its edge now, so the words can change */
  turnOver: (onSide: () => void) => void
}

/** A sheet with a form and a home of its own. */
export interface FoldedCard {
  build: (materials: Materials) => PaperParts
  home: (z: number) => ScreenPose
}

export interface CardInHandProps {
  ref?: Ref<CardHandle>
  engine: Engine | null
  /** What a screen reader says for the card. */
  label: string
  /** The place of the card on the window, see `placeCard`. */
  place: Rect
  /** The place of the card in its slits on the window. */
  slot: Rect
  isOpen: boolean
  /** The first pull: the card is a little higher. */
  isLifted?: boolean
  isTorn?: boolean
  /** A torn card has the same edge for the same number. */
  seed?: number
  /** The card is a folded sheet that comes out of a case and not out of slits. */
  folded?: FoldedCard
  /** The folded sheet has to fold again before it can go. */
  isUnfolded?: boolean
  /** The pen, or the first word, gets the focus each time that this changes. */
  focusKey: string
  onGone: () => void
  children: ReactNode
}

/** A card that the reader took out of the address book. It can go back into its slits, or tear into two halves. */
export function CardInHand({ ref, engine, label, place, slot, isOpen, isLifted = false, isTorn = false, seed = 7, folded, isUnfolded = false, focusKey, onGone, children }: CardInHandProps) {
  const rect = { ...place, top: Math.max(4, place.top - (isLifted ? LIFT : 0)) }
  const { width, height } = place
  const { z } = useContext(HolderContext)
  const paper = useRef<Paper | null>(null)
  const halves = useRef<Record<'left' | 'right', HTMLDivElement | null>>({ left: null, right: null })
  const [tool] = useState<Tool>(() => ({ outline: null }))
  const [build, setBuild] = useState(() => builder(engine, width, height, seed, tool))
  const [size, setSize] = useState({ width, height })
  if (size.width !== width || size.height !== height) {
    setSize({ width, height })
    setBuild(() => builder(engine, width, height, seed, tool))
  }
  const text = useRef<HTMLDivElement>(null)
  useEffect(() => {
    playSound('lift')
  }, [])
  // The words of the first pull take the place of the ones before, and the focus stays on the card.
  useEffect(() => {
    if (isOpen && !isTorn) text.current?.querySelector<HTMLElement>('input, textarea, button:not([role="switch"])')?.focus({ preventScroll: true })
  }, [isOpen, focusKey, isTorn])
  const latestRect = useRef(rect)
  const latestGone = useRef(onGone)
  useLayoutEffect(() => {
    latestRect.current = rect
    latestGone.current = onGone
  })
  const cover = (outline: readonly Point[] | null) => {
    lay(tool, outline)
    const { current } = text
    if (current) hideBelowRubber(current, { x: latestRect.current.left, y: latestRect.current.top }, outline)
    const [now] = paper.current?.covered ?? []
    engine?.friends.coverWithRubber(now ? outline : null)
  }
  // The card stays in the hand until the rubber took its last mark away.
  const isHeld = useIsRubbing(engine)
  const bookUnit = useContext(RubberPaperContext)?.unit ?? UNIT
  useImperativeHandle(ref, () => ({
    turnOver: (onSide) => {
      if (paper.current) paper.current.turnOver(onSide)
      else onSide()
    },
    cover,
  }))
  useEffect(() => {
    if (!isTorn) return
    playSound('tear')
    const sheet = paper.current && sheets.get(paper.current.element)
    if (!engine || !sheet) {
      latestGone.current()
      return
    }
    sheet.tear((window.innerHeight + height) / UNIT, (left, right) => {
      for (const [half, { x, y, angle }] of [[halves.current.left, left], [halves.current.right, right]] as const) {
        if (half) half.style.transform = `translate(${(x * UNIT).toFixed(2)}px, ${(y * UNIT).toFixed(2)}px) rotate(${angle.toFixed(4)}rad)`
      }
      const { left: x0, top: y0 } = latestRect.current
      // The words of the pages have a hole for each half, and the hole moves with it.
      const holeOf = (side: 'left' | 'right', { x, y, angle }: HalfPlace) =>
        halfOf(tearLine(seed), side).map((point) => {
          const [dx, dy] = [(point.x - 0.5) * width, (point.y - 0.5) * height]
          const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
          return { x: x0 + width / 2 + x * UNIT + dx * cos - dy * sin, y: y0 + height / 2 + y * UNIT + dx * sin + dy * cos }
        })
      engine.friends.cover([holeOf('left', left), holeOf('right', right)])
      engine.changeShadows()
    }, () => {
      latestGone.current()
    })
  }, [engine, isTorn, width, height, seed])
  const line = tearLine(seed)
  const words = (
    <div ref={text} className="friend-card-text" role="group" aria-label={label} inert={isTorn || (isUnfolded && !isOpen)}>
      {isTorn
        ? (['left', 'right'] as const).map((side) => (
            <div key={side} className="friend-card-half" aria-hidden ref={(half) => { halves.current[side] = half }} style={{ clipPath: toPolygon(halfOf(line, side)) }}>
              {children}
            </div>
          ))
        : children}
    </div>
  )
  return (
    <PaperLayer engine={engine} className="friend-card" isOpen={isOpen || isHeld || isUnfolded} rect={rect} unit={UNIT} z={z} home={() => folded?.home(z) ?? homeOf(slot, width, height, z)} build={folded?.build ?? build} handleRef={paper} onGone={() => { latestGone.current() }}>
      <RubberPaper engine={engine} unit={bookUnit} z={z} waits={false} onPlace={cover}>
        {folded ? <div className="folded-words">{words}</div> : words}
      </RubberPaper>
    </PaperLayer>
  )
}

/** The 3D part of the card whose words are in an element. */
const sheets = new WeakMap<HTMLElement, TornCard3D>()

const toPolygon = (points: readonly Point[]) => `polygon(${points.map(({ x, y }) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(', ')})`

const cornersOf = ({ left, top, width, height }: Rect) => outlineOf([{ x: left, y: top }, { x: left + width, y: top }, { x: left, y: top + height }, { x: left + width, y: top + height }])

/** The words of the pages have a hole where the card is, because all words are over the whole 3D scene. */
const builder = (engine: Engine | null, width: number, height: number, seed: number, tool: Tool) => (materials: Materials) => {
  if (!engine) return { parts: [], dispose: () => undefined }
  const sheet = new TornCard3D(materials, engine.motor, width / UNIT, height / UNIT, seed)
  const own = () => engine.papers.all.find(({ group }) => group === sheet.parts[0]?.parent)
  return {
    parts: sheet.parts,
    onPeek: (share: number) => { sheet.peek(share) },
    dispose: () => {
      sheet.dispose()
      // Only here: until the card is gone, the rubber can still move and make a new hole.
      engine.friends.cover([])
    },
    onPlace: () => {
      const paper = own()
      const [now] = paper?.covered ?? []
      if (!paper || !now) return
      sheets.set(paper.element, sheet)
      engine.friends.cover([cornersOf(now), ...(tool.outline ? [tool.outline] : [])])
    },
  }
}
