import type { CardCatalogView } from 'art-library-client'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { playSound } from '../../sound/player.ts'
import { useLatest } from '../../useLatest.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { CardSheet } from './CardSheet3D.ts'
import type { CardPlace } from './catalogRect.ts'
import { PaperLayer } from './PaperLayer.tsx'
import type { Paper } from './Papers.ts'
import { standIn, UNIT } from './standIn.ts'

interface IndexCardProps {
  engine: Engine | null
  drawer: number
  place: CardPlace
  isOut: boolean
  /** The part of the text that is in front now. When it changes, the card turns over. */
  face: string
  z: number
  view: CardCatalogView
  onEscape: () => void
  onGone: () => void
  children: (view: CardCatalogView, face: string) => ReactNode
}

/** One card of the catalog. It comes up out of its drawer, stands on it, and has two sides. */
export function IndexCard({ engine, drawer, place, isOut, face, view, z, onEscape, onGone, children }: IndexCardProps) {
  const { rect, drawerX, tilt } = place
  const { width, height } = rect
  const thread = Math.round((drawerX - rect.left - width / 2) / UNIT)
  const sheet = useRef<CardSheet | null>(null)
  const latestThread = useRef(thread)
  const build = useCallback(
    (materials: Materials) => {
      const made = new CardSheet(materials, { width: width / UNIT, height: height / UNIT, tilt })
      made.setThread(latestThread.current)
      sheet.current = made
      return made.parts
    },
    [width, height, tilt],
  )
  useEffect(() => {
    latestThread.current = thread
    sheet.current?.setThread(thread)
    engine?.changeShadows()
  }, [engine, thread])

  const [shown, setShown] = useState({ face, isOut, view })
  // A card that comes out shows the right side at once. It keeps its text while it turns over, and on its way back.
  const isTurning = isOut && shown.isOut && shown.face !== face
  if (shown.isOut !== isOut) setShown(isOut ? { face, isOut, view } : { ...shown, isOut })
  else if (isOut && !isTurning && shown.view !== view) setShown({ face, isOut, view })
  const paper = useRef<Paper | null>(null)
  const { showFace } = useLatest({
    showFace: () => {
      setShown({ face, isOut, view })
    },
  })
  useEffect(() => {
    if (!isTurning) return
    playSound('paper')
    if (paper.current) paper.current.turnOver(showFace)
    else showFace()
  }, [isTurning, showFace])

  const root = useRef<HTMLDivElement>(null)
  useCardFocus(root, isOut, isTurning, shown.face)
  useEffect(() => {
    if (isOut) playSound('paper')
  }, [isOut])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    onEscape()
  }
  return (
    <PaperLayer engine={engine} className="catalog-card" isOpen={isOut} rect={rect} unit={UNIT} z={z} {...standIn(engine, drawer, place)} handleRef={paper} build={build} onGone={onGone}>
      <div ref={root} key={shown.face} className="catalog-text" role="group" aria-label="Index card" tabIndex={-1} inert={isTurning} onKeyDown={onKeyDown}>
        {children(shown.view, shown.face)}
      </div>
    </PaperLayer>
  )
}

/**
 * The pen is on the first line of a new side of the card. A side without a line gets the focus itself and not one of its
 * words, because the user can still press Enter. A user who is somewhere else in the room keeps the focus there.
 */
function useCardFocus(root: RefObject<HTMLDivElement | null>, isOut: boolean, isTurning: boolean, face: string) {
  const wasOut = useRef(false)
  useEffect(() => {
    const isNew = !wasOut.current
    wasOut.current = isOut
    if (!isOut || isTurning) return
    const focus = () => {
      const { activeElement } = document
      const isOnCard = !!root.current?.contains(activeElement)
      // The user can take another line before this frame.
      if (isOnCard && activeElement !== root.current) return
      if (!isNew && activeElement !== document.body && !isOnCard) return
      const field = root.current?.querySelector<HTMLElement>('[data-first]')
      ;(field ?? root.current)?.focus({ preventScroll: true })
    }
    // The layer is active after this render.
    const frame = requestAnimationFrame(focus)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [root, isOut, isTurning, face])
}
