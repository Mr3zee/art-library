import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { Engine } from '../Engine.ts'
import type { PaperName } from '../objects/DeskObject.ts'
import './desk.css'

interface DeskPaperProps {
  engine: Engine | null
  name: PaperName
  className: string
  /** The size of the paper in millimeters, and the CSS pixels for one millimeter when the reader reads it. */
  size: { width: number; height: number }
  unit: number
  /** Another thing has the attention, so the words don't react. */
  isInert: boolean
  children: ReactNode
}

/** A difference of the size that nobody sees. Without a scale, the browser draws the letters sharp. */
const SAME_SIZE = 0.004

/**
 * The words on a paper of the desk. The paper is a part of the 3D scene, and the words ride on it: each frame of a motion
 * moves both. The desk hides the words where it hides the paper.
 */
export function DeskPaper({ engine, name, className, size, unit, isInert, children }: DeskPaperProps) {
  const element = useRef<HTMLDivElement>(null)
  const width = size.width * unit
  const height = size.height * unit
  useLayoutEffect(() => {
    if (!engine) return
    return engine.objects.desk.listen(name, (place) => {
      const { current } = element
      if (!current) return
      const scale = place.unit / unit
      const isSame = Math.abs(scale - 1) < SAME_SIZE
      const [x, y] = [place.x - width / 2, place.y - height / 2]
      const turn = place.angle === 0 ? '' : ` perspective(${String(Math.round(window.innerHeight * 3.5))}px) rotateY(${place.angle.toFixed(4)}rad)`
      current.style.transform = `translate(${isSame ? String(Math.round(x)) : x.toFixed(2)}px, ${isSame ? String(Math.round(y)) : y.toFixed(2)}px)${turn}${isSame ? '' : ` scale(${scale.toFixed(4)})`}`
      const hidden = [place.hiddenTop, place.hiddenBottom].map((part) => Math.min(size.height, part) * unit)
      current.style.clipPath = hidden[0] === 0 && hidden[1] === 0 ? 'none' : `inset(${(hidden[0] ?? 0).toFixed(1)}px -2px ${(hidden[1] ?? 0).toFixed(1)}px -2px)`
      current.dataset['low'] = String((hidden[1] ?? 0) > height * 0.65)
      current.style.visibility = (hidden[0] ?? 0) + (hidden[1] ?? 0) >= height - 0.5 ? 'hidden' : 'visible'
    })
  }, [engine, name, unit, width, height, size.height])
  return (
    <div
      ref={element}
      className={`paper desk-paper ${className}`}
      data-layer={!isInert || undefined}
      data-plain={!engine}
      inert={isInert}
      style={{ width, height, '--u': `${String(unit)}px` } as CSSProperties}
    >
      {children}
    </div>
  )
}
