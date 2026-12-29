import type { LibraryCardView } from 'art-library-client'
import { useMemo, useRef, useState } from 'react'
import { useLatest } from '../../../useLatest.ts'
import { playSound } from '../../../sound/player.ts'
import { VERSION } from '../../../version.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { smooth } from '../../books/pose.ts'
import { PAPER_MM } from '../../objects/paperSheet.ts'
import { cutOut } from '../../papers/cutOut.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { SLIP_Z } from '../../papers/slipRect.ts'
import type { Paper, ScreenPose } from '../../papers/Papers.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { sizeOf } from '../LibraryCard.ts'
import { cardAtHome, cardOnWay, LIBRARY_CARD } from '../libraryCardForm.ts'
import { linesOf, type CardLine } from '../libraryCardText.ts'
import type { LibraryCardState } from '../useLibraryCard.ts'
import { cardCopied, cardSelect, librarySpoken } from '../words.ts'
import { placeLibraryCard } from './libraryCardPlace.ts'
import { onlyOnce } from './onlyOnce.ts'

interface LibraryCardProps {
  engine: Engine | null
  side: KeeperSide | null
  state: LibraryCardState
  card: LibraryCardView
  screen: { width: number; height: number }
  announce: (text: string) => void
}

/** The card of the library in the hand. It has its real size and comes near to the reader. */
export function LibraryCardInHand({ engine, side, state, card, screen, announce }: LibraryCardProps) {
  const { rect, unit } = placeLibraryCard(screen)
  const words = useRef<HTMLDivElement>(null)
  const address = useRef<HTMLElement>(null)
  const paper = useRef<Paper | null>(null)
  const [isCopied, setIsCopied] = useState(false)
  const lines = useMemo(() => linesOf(card, VERSION), [card])
  const depth = () => side?.depthForSize(unit) ?? SLIP_Z
  const latest = useLatest({
    /** The things in front of the card hide its words too. */
    follow: () => {
      const [now] = paper.current?.covered ?? []
      if (!now || !words.current || !side) return
      const at = { x: now.left + now.width / 2, y: now.top + now.height / 2, angle: 0, scaleX: now.width / rect.width, scaleY: now.height / rect.height }
      const path = cutOut(rect, at, side.outlinesBefore(paper.current?.depth ?? 0))
      if (words.current.style.clipPath !== path) words.current.style.clipPath = path
    },
    leave: () => { side?.setCardInHand(false) },
  })
  const [build] = useState(() => (materials: Materials) => {
    const sheet = createPaperSheet(materials, LIBRARY_CARD.width, LIBRARY_CARD.height, side?.card.inHand ?? materials.slip, PAPER_MM.card)
    side?.setCardInHand(true)
    return {
      parts: sheet.parts,
      onPlace: () => { latest.follow() },
      onWay: (value: number) => { side?.card.setLight(smooth(0.3, 0.9, value)) },
      dispose: () => {
        sheet.dispose()
        latest.leave()
      },
    }
  })
  const home = (scene: Engine): ScreenPose => {
    if (!side) return { x: rect.left + rect.width / 2, y: screen.height + rect.height, scale: 1, angle: 0, z: depth() }
    const start = side.onWindow(cardAtHome())
    const near = depth()
    return {
      x: start.x, y: start.y, scale: start.scale / unit, angle: 0, z: start.z,
      behind: {
        way: (value, to) => {
          const hand = side.onDesk(scene.pointAt(to.x / window.innerWidth, to.y / window.innerHeight, near), near)
          const spot = cardOnWay(value, hand)
          const { x, y, z, scale } = side.onWindow(spot)
          // In a low window, the camera doesn't draw the depth where the card has its real size, so it grows a little.
          const larger = unit / side.onWindow(hand).scale
          return { x, y, z, scale: value >= 1 ? 1 : (scale / unit) * larger ** value, tilt: spot.tilt }
        },
        end: Infinity,
      },
    }
  }
  const onCopy = async () => {
    if (card.ownAddress == null) return
    try {
      // Without HTTPS, a browser has no clipboard.
      await navigator.clipboard.writeText(card.ownAddress)
      playSound('stamp')
      setIsCopied(true)
      announce(cardCopied())
    } catch {
      if (address.current) window.getSelection()?.selectAllChildren(address.current)
      announce(cardSelect())
    }
  }
  const show = (line: CardLine) => {
    const place = { left: `${String(line.left)}em`, top: `${String(line.top)}em`, width: `${String(line.width)}em`, height: `${String(line.height)}em` }
    const letters = { fontSize: `${sizeOf(line).toFixed(3)}em` }
    if (line.name === 'copy' || line.name === 'back') {
      return (
        <div key={line.name} style={place}>
          <button type="button" className="paper-word" style={letters} data-quiet={line.name === 'back' || undefined} autoFocus={line.name === (card.ownAddress == null ? 'back' : 'copy')} onClick={line.name === 'copy' ? () => { void onCopy() } : state.close}>
            {line.name === 'copy' && isCopied ? cardCopied() : line.text}
          </button>
        </div>
      )
    }
    // Only the address is selected, and not the words around it.
    const [before = '', after] = line.name === 'own' && card.ownAddress != null ? line.text.split(card.ownAddress) : [line.text]
    return <div key={line.name} style={place}><p style={letters} data-lines={line.lines}>{before}{after !== undefined && <><bdi ref={address}>{card.ownAddress}</bdi>{after}</>}</p></div>
  }
  return (
    <PaperLayer
      engine={engine}
      className="library-card"
      isOpen={state.isOpen}
      rect={rect}
      unit={unit}
      z={SLIP_Z}
      depth={depth}
      home={home}
      build={build}
      handleRef={paper}
      onGone={() => {
        setIsCopied(false)
        state.onGone()
      }}
    >
      <div ref={words} className="library-card-words" role="group" aria-label={librarySpoken()} style={{ fontSize: unit }} onKeyDown={onlyOnce}>
        {lines.map(show)}
      </div>
    </PaperLayer>
  )
}
