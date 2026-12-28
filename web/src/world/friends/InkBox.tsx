import { useRef } from 'react'
import { useInk } from './inkRubber.ts'
import { tickOf } from './tick.ts'

export interface Box {
  /** The same for each paper with this box. */
  name: string
  label: string
  isOn: boolean
  set: (isOn: boolean) => void
}

/** The pen writes a tick, and the rubber takes it away, also when the server refuses a change. */
export function InkBox({ box: { name, label, isOn, set } }: { box: Box }) {
  const tick = useRef<SVGSVGElement>(null)
  const isWritten = useInk(isOn, tick)
  const { line, width } = tickOf(name)
  return (
    <button type="button" role="switch" aria-checked={isOn} className="ink-box" data-box={name} onClick={() => { set(!isOn) }}>
      <span className="ink-square" aria-hidden>
        <svg viewBox="0 0 20 20"><rect x="2.5" y="3.5" width="14" height="14" /></svg>
        <svg ref={tick} viewBox="0 0 20 20" data-written={isWritten}><path pathLength={1} d={line} strokeWidth={width} /></svg>
      </span>
      {label}
    </button>
  )
}
