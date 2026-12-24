import type { AddressCardView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { outlineOf, type Point } from '../papers/cutOut.ts'
import { PaperLayer } from '../papers/PaperLayer.tsx'
import type { Paper, ScreenPose } from '../papers/Papers.ts'
import type { Rect } from '../papers/rect.ts'
import { canVisit, inGroups, nameOnCard, writtenState } from './friendTexts.ts'
import { halfOf, tearLine } from './tearLine.ts'
import { TornCard3D, type HalfPlace } from './TornCard3D.ts'

/** In front of the pages of the open book, and behind the slip. */
const CARD_Z = 330
const UNIT = tokens['size.slip-grain']
const MARGIN = 12
/** The first pull lifts the card. */
const LIFT = 14

export type Farewell = 'remove' | 'block'

interface FriendCardProps {
  engine: Engine | null
  card: AddressCardView
  /** The place of the card in its slits on the window. */
  slot: Rect
  isOpen: boolean
  asks: Farewell | null
  isTorn: boolean
  onAsk: (farewell: Farewell | null) => void
  onVisit: () => void
  onTear: () => void
  onConfirmLock: () => void
  onPutBack: () => void
  onGone: () => void
}

function placeCard(slot: Rect, card: AddressCardView): Rect {
  const { innerWidth, innerHeight } = window
  const width = Math.min(innerWidth - 2 * MARGIN, Math.max(300, slot.width))
  const lines = Math.ceil(card.address.length / (width / 9))
  const least = card.newLock ? 330 : card.condition === 'NOT_AVAILABLE' ? 268 : 218
  const height = Math.min(innerHeight - 2 * MARGIN, least + 17 * Math.max(0, lines - 1))
  const clamp = (value: number, most: number) => Math.round(Math.max(MARGIN, Math.min(most - MARGIN, value)))
  return { width, height, left: clamp(slot.left + (slot.width - width) / 2, innerWidth - width), top: clamp(slot.top + slot.height / 2 - height * 0.4, innerHeight - height) }
}

/** The card of a friend out of its slits. Two pulls end a friendship: the first one says what happens, and the second one tears the card (P-109). */
export function FriendCard({ engine, card, slot, isOpen, asks, isTorn, onAsk, onVisit, onTear, onConfirmLock, onPutBack, onGone }: FriendCardProps) {
  const rest = placeCard(slot, card)
  const rect = { ...rest, top: Math.max(4, rest.top - (asks ? LIFT : 0)) }
  const { width, height } = rest
  const [seed] = useState(() => card.id.length + (card.address.codePointAt(0) ?? 0))
  const paper = useRef<Paper | null>(null)
  const halves = useRef<Record<'left' | 'right', HTMLDivElement | null>>({ left: null, right: null })
  const [build, setBuild] = useState(() => builder(engine, width, height, seed))
  const [size, setSize] = useState({ width, height })
  if (size.width !== width || size.height !== height) {
    setSize({ width, height })
    setBuild(() => builder(engine, width, height, seed))
  }
  const text = useRef<HTMLDivElement>(null)
  useEffect(() => {
    playSound('lift')
  }, [])
  // The words of the first pull take the place of the ones before, and the focus stays on the card.
  useEffect(() => {
    if (isOpen && !isTorn) text.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [isOpen, asks, isTorn])
  const latestRect = useRef(rect)
  const latestGone = useRef(onGone)
  useLayoutEffect(() => {
    latestRect.current = rect
    latestGone.current = () => {
      engine?.objects.addressBook.setCovered([])
      onGone()
    }
  })
  useEffect(() => {
    if (!isTorn) return
    playSound('tear')
    const sheet = paper.current && sheets.get(paper.current.element)
    if (!engine || !sheet) {
      latestGone.current()
      return
    }
    sheet.depth = (window.innerHeight + height) / UNIT
    sheet.onHalves = (left, right) => {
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
      engine.objects.addressBook.setCovered([holeOf('left', left), holeOf('right', right)])
    }
    sheet.onMove = () => {
      engine.changeShadows()
    }
    sheet.tear(() => {
      latestGone.current()
    })
  }, [engine, isTorn, width, height, seed])
  const line = tearLine(seed)
  const words = <CardWords card={card} asks={asks} {...{ onAsk, onVisit, onTear, onConfirmLock, onPutBack }} />
  return (
    <PaperLayer
      engine={engine}
      className="friend-card"
      isOpen={isOpen}
      rect={rect}
      unit={UNIT}
      z={CARD_Z}
      home={() => homeOf(slot, width)}
      build={build}
      handleRef={paper}
      onGone={() => {
        engine?.objects.addressBook.setCovered([])
        onGone()
      }}
    >
      <div ref={text} className="friend-card-text" role="group" aria-label={t('friends.card.spoken', { name: nameOnCard(card) ?? card.address })} inert={isTorn}>
        {isTorn
          ? (['left', 'right'] as const).map((side) => (
              <div key={side} className="friend-card-half" aria-hidden ref={(half) => { halves.current[side] = half }} style={{ clipPath: toPolygon(halfOf(line, side)) }}>
                {words}
              </div>
            ))
          : words}
      </div>
    </PaperLayer>
  )
}

/** The 3D part of the card whose words are in an element. */
const sheets = new WeakMap<HTMLElement, TornCard3D>()

const toPolygon = (points: readonly Point[]) => `polygon(${points.map(({ x, y }) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(', ')})`

const homeOf = (slot: Rect, width: number): ScreenPose => ({ x: slot.left + slot.width / 2, y: slot.top + slot.height / 2, scale: slot.width / width, angle: 0, z: 262 })

/** The words of the pages have a hole where the card is, because all words are over the whole 3D scene. */
const builder = (engine: Engine | null, width: number, height: number, seed: number) => (materials: Materials) => {
  if (!engine) return { parts: [], dispose: () => undefined }
  const sheet = new TornCard3D(materials, engine.motor, width / UNIT, height / UNIT, seed)
  const own = () => engine.papers.all.find(({ group }) => group === sheet.parts[0]?.parent)
  return {
    parts: sheet.parts,
    dispose: () => {
      sheet.dispose()
    },
    onPlace: () => {
      const paper = own()
      const [now] = paper?.covered ?? []
      if (!paper || !now) return
      sheets.set(paper.element, sheet)
      const { left, top, width, height } = now
      engine.objects.addressBook.setCovered([outlineOf([{ x: left, y: top }, { x: left + width, y: top }, { x: left, y: top + height }, { x: left + width, y: top + height }])])
    },
  }
}

type WordsProps = Pick<FriendCardProps, 'card' | 'asks' | 'onAsk' | 'onVisit' | 'onTear' | 'onConfirmLock' | 'onPutBack'>

function CardWords({ card, asks, onAsk, onVisit, onTear, onConfirmLock, onPutBack }: WordsProps) {
  const name = nameOnCard(card)
  const { address, condition, newLock } = card
  const isPencil = condition === 'SENT'
  const shown = name ?? address
  const state = writtenState(card)
  return (
    <>
      {name !== null && <p className="friend-name" dir="auto">{name}</p>}
      <p className="friend-address" data-pencil={isPencil}>{address}</p>
      {asks ? (
        <p className="friend-says" role="alert">{t(asks === 'remove' ? 'friends.card.remove.text' : 'friends.card.block.text', { name: shown })}</p>
      ) : newLock ? (
        <div className="friend-says">
          <p>{t('friends.card.lock.text', { name: shown })}</p>
          <p className="friend-key"><small>{t('friends.card.lock.known')}</small>{inGroups(newLock.knownKeyId)}</p>
          <p className="friend-key"><small>{t('friends.card.lock.offered')}</small>{inGroups(newLock.offeredKeyId)}</p>
        </div>
      ) : (
        state !== null && <p className="friend-says" data-pencil={isPencil}>{condition === 'NOT_AVAILABLE' ? t('friends.state.not-available.text') : state}</p>
      )}
      <div className="friend-ways">
        {asks ? (
          <button type="button" className="paper-word" onClick={onTear}>{t('friends.card.tear')}</button>
        ) : (
          <>
            {newLock && <button type="button" className="paper-word" onClick={onConfirmLock}>{t('friends.card.lock.confirm')}</button>}
            {canVisit(card) && <button type="button" className="paper-word" onClick={onVisit}>{t('friends.card.visit')}</button>}
            {!isPencil && <button type="button" className="paper-word" onClick={() => { onAsk('remove') }}>{t('friends.card.remove')}</button>}
            {!isPencil && <button type="button" className="paper-word" onClick={() => { onAsk('block') }}>{t('friends.card.block')}</button>}
          </>
        )}
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </>
  )
}
