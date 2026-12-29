import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react'
import type { Engine } from '../Engine.ts'
import { useNight } from '../useNight.ts'
import type { Materials } from '../materials/materials.ts'
import type { Paper, PaperSpec, ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import './papers.css'

const NOWHERE = { x: 0, y: 0 }

export type PaperParts = Pick<PaperSpec, 'parts' | 'dispose' | 'onPlace' | 'onPeek' | 'onWay' | 'tilt' | 'route' | 'isLevel' | 'leavesAtOnce'>

export interface PaperLayerProps {
  /** `null` without the 3D scene. The layer is then a plain sheet. */
  engine: Engine | null
  className: string
  isOpen: boolean
  rect: Rect
  /** CSS pixels for one unit of the 3D part. */
  unit: number
  z: number
  /** The depth now, for a paper on a thing that has another depth in each window, see `PaperSpec`. */
  depth?: (() => number) | undefined
  /** Where the paper comes from. It can ask the engine for a place that moves. */
  home: (engine: Engine) => ScreenPose
  build: (materials: Materials) => PaperParts
  stands?: PaperSpec['stands']
  canCome?: ((engine: Engine) => boolean) | undefined
  drift?: PaperSpec['drift']
  /** Gets the paper of the 3D scene, for a caller that turns it over. */
  handleRef?: RefObject<Paper | null>
  onGone?: () => void
  /** Called when the paper comes to rest in front of the reader, and when it moves again. */
  onStill?: (isStill: boolean) => void
  style?: CSSProperties
  children: ReactNode
}

/**
 * A paper that comes to the reader and goes back. The children are the text on it. They stay until the paper is gone, so
 * the caller must keep the last content while `isOpen` is `false`.
 */
export function PaperLayer(props: PaperLayerProps) {
  const [isThere, setIsThere] = useState(props.isOpen)
  if (props.isOpen && !isThere) setIsThere(true)
  if (!isThere) return null
  return (
    <Layer
      {...props}
      onGone={() => {
        setIsThere(false)
        props.onGone?.()
      }}
    />
  )
}

function Layer({ engine, className, isOpen, rect, unit, z, home, build, stands, canCome, drift, depth, handleRef, onGone, onStill, style, children }: PaperLayerProps) {
  const element = useRef<HTMLDivElement>(null)
  const paper = useRef<Paper | null>(null)
  const isNight = useNight(engine)
  const latest = useRef({ rect, unit, home, stands, canCome, drift, depth, onGone, onStill })
  useLayoutEffect(() => {
    latest.current = { rect, unit, home, stands, canCome, drift, depth, onGone, onStill }
  })
  const { left, top, width, height } = rect
  useLayoutEffect(() => {
    const { current } = element
    if (!engine || !current) return
    const { rect, unit, stands, canCome } = latest.current
    const added = engine.papers.add({ element: current, rect, z, unit, home: () => latest.current.home(engine), onStill: (isStill) => latest.current.onStill?.(isStill), ...(stands ? { stands: { canRise: () => latest.current.stands?.canRise() ?? true, drift: () => latest.current.stands?.drift() ?? NOWHERE } } : {}), ...(canCome ? { canCome: () => latest.current.canCome?.(engine) ?? true } : {}), ...(latest.current.depth ? { depth: () => latest.current.depth?.() ?? z } : {}), ...(latest.current.drift ? { drift: () => latest.current.drift?.() ?? NOWHERE } : {}), ...build(engine.materials) })
    paper.current = added
    if (handleRef) handleRef.current = added
    return () => {
      paper.current = null
      if (handleRef) handleRef.current = null
      engine.papers.remove(added)
      latest.current.onStill?.(false)
    }
    // A sheet with another shape needs other parts. A new size of the window only moves them.
  }, [engine, z, build, handleRef])
  useLayoutEffect(() => {
    paper.current?.setRect({ left, top, width, height }, unit)
  }, [left, top, width, height, unit])
  // The room gets its new books in a layout effect of a parent. A paper starts on its way before that, so the books can wait for it.
  useLayoutEffect(() => {
    if (isOpen) paper.current?.open()
    else paper.current?.close(() => latest.current.onGone?.())
  }, [engine, isOpen, build])
  // Without the 3D scene, the sheet has no way, so it is gone at once. The layout effects of the parents run first: they update the handlers that `onGone` calls.
  useEffect(() => {
    if (engine) return
    if (!isOpen) latest.current.onGone?.()
    latest.current.onStill?.(isOpen)
  }, [engine, isOpen])
  return (
    <div ref={element} className={`paper ${className}`} data-layer data-plain={!engine} data-night={isNight} inert={!isOpen} style={{ ...style, left, top, width, height }} onMouseDown={keepFocus}>
      {children}
    </div>
  )
}

/** A press on a word doesn't take the focus from the field. Safari gives it to nothing, and the field would close. */
function keepFocus(event: MouseEvent) {
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) event.preventDefault()
}
