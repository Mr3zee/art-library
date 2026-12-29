import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import type { Engine } from '../../../Engine.ts'
import type { Rect } from '../../../papers/rect.ts'
import { CardInHand } from '../../../friends/CardInHand.tsx'
import { FoldedSheet } from './FoldedSheet.ts'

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

/** A folded sheet that comes out of the cartridge in the hand and unfolds there. */
export function CaseSheet({ engine, label, cartridge, place, isOpen, focusKey, onGone, children }: CaseSheetProps) {
  const mark = useRef<HTMLSpanElement>(null)
  // A new size of the window gives another sheet.
  const sheet = useMemo(() => new FoldedSheet(engine, { place, slot: cartridge, side: place.left > cartridge.left + cartridge.width / 2 ? 'right' : 'top' }), [engine, place, cartridge])
  const isUnfolded = useSyncExternalStore(sheet.watch, sheet.isUnfolded)
  useLayoutEffect(() => (mark.current?.parentElement ? sheet.print(mark.current.parentElement) : undefined), [sheet])
  useLayoutEffect(() => {
    sheet.setOpen(isOpen)
  }, [sheet, isOpen])
  return (
    <CardInHand engine={engine} label={label} place={place} slot={cartridge} isOpen={isOpen} folded={sheet} isUnfolded={isUnfolded} focusKey={focusKey} onGone={onGone}>
      <span ref={mark} hidden />
      {children}
    </CardInHand>
  )
}
