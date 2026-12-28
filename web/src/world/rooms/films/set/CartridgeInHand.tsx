import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { playSound } from '../../../../sound/player.ts'
import { useLatest } from '../../../../useLatest.ts'
import type { Point } from '../../../papers/cutOut.ts'
import { hideBelowRubber } from '../../../papers/rubberMask.ts'
import type { CardInHandProps } from '../../../friends/CardInHand.tsx'
import { isFront, transformTo, type Quad } from '../../../friends/quad.ts'
import { TakenContext } from './taken.ts'

/** The words on the broad side of a cartridge that the reader took. They follow the paper on its whole way. */
export function CartridgeInHand({ ref, engine, label, isOpen, isLifted = false, isTorn = false, focusKey, onGone, children }: CardInHandProps) {
  const taken = useContext(TakenContext)
  if (!taken || !engine) throw new Error('A cartridge needs its set.')
  const { set, id, rect, isForSlot, isBlank, note, end } = taken
  const [isPosted, friendId] = [end?.kind === 'posted', end?.kind === 'friend' ? end.friendId : null]
  const { width, height } = rect
  const words = useRef<HTMLDivElement>(null)
  /** The left upper corner of the words. They stand still while the rubber works. */
  const corner = useRef({ x: 0, y: 0 })
  const latest = useLatest({ onGone })
  useEffect(() => {
    playSound('lift')
  }, [])
  useLayoutEffect(() => {
    const onSide = (corners: readonly { x: number; y: number; z: number }[] | null, isStill: boolean) => {
      const { current } = words
      if (!current) return
      const quad = corners?.map(({ x, y, z }) => engine.project(x, y, z)) as unknown as Quad | undefined
      const isShown = quad !== undefined && isFront(quad)
      // Words without `visibility` can't take the focus, and it comes before they are in sight.
      current.style.opacity = isShown ? '' : '0'
      current.dataset['still'] = String(isStill)
      if (!isShown) return
      const [{ x, y }] = quad
      corner.current = { x, y }
      // In the hand, the letters lie on whole pixels.
      current.style.transform = isStill ? `translate(${String(Math.round(x))}px, ${String(Math.round(y))}px)` : transformTo(width, height, quad)
    }
    const onRubber = (outline: readonly Point[] | null) => {
      if (words.current) hideBelowRubber(words.current, corner.current, outline)
    }
    const stopFollow = set.follow({ onSide, onRubber, onHome: latest.onGone })
    set.tellSide()
    return stopFollow
  }, [set, engine, width, height, latest])
  useLayoutEffect(() => {
    if (isTorn) set.letFall()
    else if (isPosted) set.post()
    else if (friendId !== null) set.befriend(friendId)
    else if (isOpen) set.take(id)
    else if (isForSlot) set.insert(id)
    else if (isBlank) set.putAway()
    else set.putBack()
  }, [set, id, isOpen, isTorn, isForSlot, isBlank, isPosted, friendId])
  useLayoutEffect(() => {
    if (!isTorn && !isPosted) set.pullFilm(isLifted ? 'first' : null)
  }, [set, isLifted, isTorn, isPosted])
  useEffect(() => {
    if (isOpen && !isTorn) words.current?.querySelector<HTMLElement>('input, textarea, button:not([role="switch"])')?.focus({ preventScroll: true })
  }, [isOpen, isTorn, focusKey])
  useImperativeHandle(ref, () => ({
    turnOver: (onSide) => { set.turnOver(onSide) },
    cover: (outline) => {
      if (words.current) hideBelowRubber(words.current, corner.current, outline)
    },
  }), [set])
  return (
    <div ref={words} className="paper friend-card cartridge-side" data-layer inert={!isOpen || isTorn} style={{ left: 0, top: 0, width, height, opacity: 0 }}>
      <div className="friend-card-text" role="group" aria-label={label}>{note}{children}</div>
    </div>
  )
}
