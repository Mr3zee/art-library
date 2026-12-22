import { useRef } from 'react'
import { tokens } from '../design/design.ts'
import type { Geometry } from './geometry.ts'

interface ScrollSliderProps {
  geometry: Geometry
  /** The visible part of the boards, from 0 to 1. */
  share: number
  /** The scroll position, from 0 to 1. */
  position: number
  onMove: (position: number) => void
}

/** The keyboard scrolls with the focus, so the slider is only for the pointer. */
export function ScrollSlider({ geometry, share, position, onMove }: ScrollSliderProps) {
  const { opening, mm } = geometry
  const drag = useRef<{ y: number; position: number } | null>(null)
  const length = opening.height * 0.5
  const grip = length * Math.max(0.18, share * 0.6)
  return (
    <div
      className="scroll-slider"
      aria-hidden
      style={{
        left: opening.left + opening.width - (tokens['size.stile'] * mm) / 2,
        top: opening.top + opening.height * 0.25,
        height: length,
      }}
    >
      <div
        className="scroll-slider-grip"
        style={{ height: grip, transform: `translateY(${String(position * (length - grip))}px)` }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { y: event.clientY, position }
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          const moved = (event.clientY - drag.current.y) / (length - grip)
          onMove(Math.min(1, Math.max(0, drag.current.position + moved)))
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
      />
    </div>
  )
}
