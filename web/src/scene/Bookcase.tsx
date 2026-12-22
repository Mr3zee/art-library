import { motion } from 'motion/react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { tokens } from '../design/design.ts'
import type { BoardWindow } from '../bookcase/BookRow.tsx'
import type { Geometry } from './geometry.ts'
import { useCamera, useRoomMotion } from './roomMotion.ts'
import { ScrollSlider } from './ScrollSlider.tsx'

interface BookcaseProps {
  geometry: Geometry
  /** The first free board of each bay. Doors close the space below. */
  ends: number[]
  /** The number of boards of the highest bay. */
  rows: number
  hasDoors: boolean
  scroll: number
  /** The boards near the view. The wood outside of it isn't in the DOM. */
  window: BoardWindow
  scroller: RefObject<HTMLDivElement | null>
  onScroll: () => void
  children: ReactNode
}

const DRAWERS_PER_BAY = 4

/** The wooden frame, and the boards that scroll in it. */
export function Bookcase({ geometry, ends, rows, hasDoors, scroll, window, scroller, onScroll, children }: BookcaseProps) {
  const { bookcase, opening, camera, rowHeight, bayWidth, visibleRows } = geometry
  useCamera(scroller, geometry, opening.left, opening.top)
  const { shadow } = useRoomMotion()
  const stile = tokens['size.stile'] * geometry.mm
  const rowHeightStyle = { '--row-height': `${String(rowHeight)}px` } as CSSProperties
  return (
    <>
      <motion.div className="bookcase-shadow" style={{ ...bookcase, x: shadow }} />
      <div className="bookcase-inside" style={opening} />
      <div className="bookcase-frame" style={bookcase}>
        <div className="cornice" />
        <div className="bookcase-base">
          {Array.from({ length: geometry.bays * DRAWERS_PER_BAY }, (_, index) => (
            <div key={index} className="catalog-drawer" style={grain(index * -211)} />
          ))}
        </div>
      </div>
      <div
        ref={scroller}
        className="bookcase-scroller"
        onScroll={onScroll}
        style={{
          ...opening,
          perspective: camera.distance,
        }}
      >
        <div className="bookcase-content" style={{ height: rows * rowHeight }}>
          {children}
          {Array.from({ length: geometry.bays + 1 }, (_, index) => (
            <div
              key={index}
              className="stile"
              style={{
                left: index * (bayWidth + stile),
                top: window.first * rowHeight,
                height: (window.last - window.first + 1) * rowHeight,
                backgroundPosition: `0 0, 0 0, ${String(index * 71)}px ${String(-window.first * rowHeight)}px`,
                ...rowHeightStyle,
              }}
            />
          ))}
          {hasDoors &&
            ends.flatMap((end, bay) =>
              cabinetsIn(end, rows)
                .filter(({ top, height }) => top <= window.last && top + height > window.first)
                .map(({ top, height }) => (
                  <div
                    key={`${String(bay)}-${String(top)}`}
                    className="cabinet"
                    style={{
                      left: geometry.bayLeft(bay),
                      top: top * rowHeight,
                      width: bayWidth,
                      height: height * rowHeight,
                    }}
                  >
                    <div className="cabinet-door" style={grain(-40 - top * 90)} />
                    <div className="cabinet-door" style={grain(-130 - top * 90)} />
                  </div>
                )),
            )}
        </div>
      </div>
      {rows > visibleRows && (
        <ScrollSlider
          geometry={geometry}
          share={visibleRows / rows}
          position={scroll / ((rows - visibleRows) * rowHeight)}
          onMove={(position) => {
            scroller.current?.scrollTo({ top: position * (rows - visibleRows) * rowHeight })
          }}
        />
      )}
    </>
  )
}

/** A pair of doors closes at most two boards. */
function cabinetsIn(end: number, rows: number): { top: number; height: number }[] {
  const count = Math.ceil((rows - end) / 2)
  return Array.from({ length: count }, (_, index) => ({
    top: end + index * 2,
    height: Math.min(2, rows - end - index * 2),
  }))
}

/** The part of the wood texture, so two pieces don't look the same. */
function grain(offset: number): CSSProperties {
  return { '--grain': `${String(offset)}px` } as CSSProperties
}
