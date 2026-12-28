import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Engine } from '../../../Engine.ts'
import { cutOut, outlineOf } from '../../../papers/cutOut.ts'
import type { Rect } from '../../../papers/rect.ts'
import { CardInHand } from '../../../friends/CardInHand.tsx'

interface CaseSheetProps {
  engine: Engine
  label: string
  /** The cartridge on the window. The sheet comes out of it. */
  cartridge: Rect
  /** The place of the sheet on the window when it is out. */
  place: Rect
  isOpen: boolean
  focusKey: string
  onGone: () => void
  children: ReactNode
}

/** A folded sheet that comes out of the cartridge in the hand. */
export function CaseSheet({ engine, label, cartridge, place, isOpen, focusKey, onGone, children }: CaseSheetProps) {
  const mark = useRef<HTMLSpanElement>(null)
  const { width, height } = place
  // The sheet is behind its cartridge, and all words are over the whole 3D scene.
  useLayoutEffect(() => {
    const set = engine.objects.friendsSet
    if (!set) return
    const { left, top } = cartridge
    const front = outlineOf([{ x: left, y: top }, { x: left + cartridge.width, y: top }, { x: left, y: top + cartridge.height }, { x: left + cartridge.width, y: top + cartridge.height }])
    const stopFollow = set.follow({ onCover: ([paper]) => {
      const text = mark.current?.parentElement
      if (!text || !paper) return
      const xs = paper.map(({ x }) => x)
      const [start, end] = [Math.min(...xs), Math.max(...xs)]
      // The outline ends where the paper is still in the cartridge, so only its width gives the scale.
      const scale = (end - start) / width
      text.style.clipPath = cutOut({ width, height }, { x: (start + end) / 2, y: Math.min(...paper.map(({ y }) => y)) + (height * scale) / 2, angle: 0, scaleX: scale, scaleY: scale }, [front])
    } })
    set.tellCover()
    return stopFollow
  }, [engine, cartridge, width, height])
  return (
    <CardInHand engine={engine} label={label} place={place} slot={cartridge} isOpen={isOpen} isInCase focusKey={focusKey} onGone={onGone}>
      <span ref={mark} hidden />
      {children}
    </CardInHand>
  )
}
