import { useLayoutEffect, useRef, type CSSProperties, type PointerEventHandler, type ReactNode } from 'react'
import { LEAST_TEXT_PX } from '../deskPlan.ts'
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
  onPointerDown?: PointerEventHandler
  children: ReactNode
}

/** The visible part of a card that has only its head. The words below the head start lower. */
const HEAD_MM = 28

/** The visible part of a paper without the outline of a thing in front of it, all in CSS pixels. */
function around({ width, top, bottom }: { width: number; top: number; bottom: number }, cover: readonly (readonly [number, number])[]): string {
  const sheet = [[-2, top], [width + 2, top], [width + 2, bottom], [-2, bottom], [-2, top]] as const
  const points = [...sheet, ...cover, ...cover.slice(0, 1)].map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`)
  return `polygon(evenodd, ${points.join(', ')})`
}

/**
 * The words on a paper of the desk. The paper is a part of the 3D scene, and the words ride on it: each frame of a motion
 * moves both. The desk and the other card hide the words where they hide the paper.
 */
export function DeskPaper({ engine, name, className, size, unit, isInert, onPointerDown, children }: DeskPaperProps) {
  const element = useRef<HTMLDivElement>(null)
  const width = size.width * unit
  const height = size.height * unit
  useLayoutEffect(() => {
    if (!engine) return
    return engine.objects.desk.listen(name, ({ x, y, right, down, hiddenTop, hiddenBottom, cover }) => {
      const { current } = element
      if (!current) return
      const axes = [...right, ...down].map((part) => (part / unit).toFixed(5))
      current.style.transform = `matrix(${axes.join(', ')}, ${(x - width / 2).toFixed(2)}, ${(y - height / 2).toFixed(2)})`
      const [top, bottom] = [hiddenTop, hiddenBottom].map((part) => Math.min(size.height, part) * unit) as [number, number]
      const isWhole = top === 0 && bottom === 0
      if (cover && top + bottom < height) current.style.clipPath = around({ width, top, bottom: height - bottom }, cover.map(([left, high]) => [left * unit, high * unit]))
      else current.style.clipPath = isWhole ? 'none' : `inset(${top.toFixed(1)}px -2px ${bottom.toFixed(1)}px -2px)`
      current.dataset['low'] = String(height - bottom < HEAD_MM * unit)
      current.dataset['gone'] = String(top + bottom >= height - 0.5)
    })
  }, [engine, name, unit, width, height, size.height])
  return (
    <div
      ref={element}
      className={`paper desk-paper ${className}`}
      data-layer={!isInert || undefined}
      data-plain={!engine}
      inert={isInert}
      style={{ width, height, '--u': `${String(unit)}px`, '--least': `${String(LEAST_TEXT_PX)}px` } as CSSProperties}
      onPointerDown={onPointerDown}
    >
      {children}
    </div>
  )
}
