import type { CSSProperties, ReactNode, RefObject } from 'react'
import { tokens } from '../design/design.ts'
import type { Geometry } from './geometry.ts'
import { ScrollSlider } from './ScrollSlider.tsx'

interface BookcaseProps {
  geometry: Geometry
  /** The first free board of each bay. Doors close the space below. */
  ends: number[]
  /** The number of boards of the highest bay. */
  rows: number
  hasDoors: boolean
  scroll: number
  scroller: RefObject<HTMLDivElement | null>
  onScroll: () => void
  children: ReactNode
}

const DRAWERS_PER_BAY = 4

/** The wooden frame, and the boards that scroll in it. */
export function Bookcase({ geometry, ends, rows, hasDoors, scroll, scroller, onScroll, children }: BookcaseProps) {
  const { bookcase, opening, camera, rowHeight, bayWidth, visibleRows } = geometry
  const stile = tokens['size.stile'] * geometry.mm
  return (
    <>
      <div className="bookcase-shadow" style={bookcase} />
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
          perspectiveOrigin: `${String(camera.x - opening.left)}px ${String(camera.y - opening.top)}px`,
        }}
      >
        <div className="bookcase-content" style={{ height: rows * rowHeight }}>
          {children}
          {Array.from({ length: geometry.bays + 1 }, (_, index) => (
            <div
              key={index}
              className="stile"
              style={{ left: index * (bayWidth + stile), backgroundPosition: `0 0, ${String(index * 61)}px 0` }}
            />
          ))}
          {hasDoors &&
            ends.map(
              (end, bay) =>
                end < rows && (
                  <div
                    key={bay}
                    className="cabinet"
                    style={{
                      left: geometry.bayLeft(bay),
                      top: end * rowHeight,
                      width: bayWidth,
                      height: (rows - end) * rowHeight,
                    }}
                  >
                    <div className="cabinet-door" style={grain(-40)} />
                    <div className="cabinet-door" style={grain(-130)} />
                  </div>
                ),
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

/** The part of the wood texture, so two pieces don't look the same. */
function grain(offset: number): CSSProperties {
  return { '--grain': `${String(offset)}px` } as CSSProperties
}
