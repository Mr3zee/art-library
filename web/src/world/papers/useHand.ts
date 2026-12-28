import type { PointerEvent } from 'react'
import type { Engine } from '../Engine.ts'

/** The hand must move the card so far that it goes into the slot or out of it, in millimeters. */
const PUSH_MM = 14
const PULL_MM = 26
const STILL_PX = 5

/** The hand pushes the card into the slot, or pulls it out. `press` is a press on the upper edge. */
export function useHand(engine: Engine | null, unit: number, isActive: boolean, { press, push, pull }: { press: () => void; push: () => void; pull: (() => void) | null }) {
  return (event: PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (event.button !== 0 || !isActive || !engine || target.closest('input, button, .card-code')) return
    const { currentTarget: paper, pointerId, clientX: startX, clientY: startY } = event
    // The pen stays on its line, and the hand marks no words.
    event.preventDefault()
    const { desk } = engine.objects
    const isEdge = target.closest('.card-edge') !== null
    const distanceOf = ({ clientY }: { clientY: number }) => (startY - clientY) / unit
    paper.setPointerCapture(pointerId)
    paper.dataset['held'] = 'true'
    const onMove = (move: globalThis.PointerEvent) => {
      if (move.pointerId === pointerId) desk.dragCard(distanceOf(move), pull !== null)
    }
    const end = (up: globalThis.PointerEvent) => {
      if (up.pointerId !== pointerId) return
      paper.removeEventListener('pointermove', onMove)
      paper.removeEventListener('pointerup', end)
      paper.removeEventListener('pointercancel', end)
      delete paper.dataset['held']
      const isDone = up.type !== 'pointercancel'
      const distance = distanceOf(up)
      const isPushed = isDone && distance < -PUSH_MM
      desk.dropCard(isPushed)
      const isStill = Math.hypot(up.clientX - startX, up.clientY - startY) < STILL_PX
      if (isPushed) push()
      else if (isDone && isStill && isEdge) press()
      else if (isDone && distance > PULL_MM) pull?.()
    }
    paper.addEventListener('pointermove', onMove)
    paper.addEventListener('pointerup', end)
    paper.addEventListener('pointercancel', end)
  }
}
