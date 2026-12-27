import { useLayoutEffect, useRef, useState } from 'react'
import { useArrivedFonts } from '../useArrivedFonts.ts'
import { strokesOf, type Row } from './penStroke.ts'

/** Two parts of the same row have their middles nearer to each other than this part of the height of a letter. */
const SAME_ROW = 0.6
/** The strokes of a pen through the words of its parent. Each stroke ends where the words of its row end. */
export function PenStrokes() {
  const picture = useRef<SVGSVGElement>(null)
  const [drawn, setDrawn] = useState<{ width: number; height: number; rows: readonly Row[] } | null>(null)
  // The words can have the full width of the line, so their box stays the same with the letters of another font.
  const arrivedFonts = useArrivedFonts()
  useLayoutEffect(() => {
    const words = picture.current?.parentElement
    if (!words) return
    const measure = () => {
      const box = words.getBoundingClientRect()
      const [width, height] = [words.offsetWidth, words.offsetHeight]
      if (box.width === 0 || box.height === 0) return
      const rows = rowsOf(words).map((row) => ({
        left: ((row.left - box.left) * width) / box.width,
        right: Math.min(width, ((row.right - box.left) * width) / box.width),
        middle: ((row.middle - box.top) * height) / box.height,
        height: (row.height * height) / box.height,
      }))
      setDrawn((before) => (JSON.stringify(before) === JSON.stringify({ width, height, rows }) ? before : { width, height, rows }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(words)
    return () => { observer.disconnect() }
  }, [arrivedFonts])
  return (
    <svg ref={picture} className="crossed-strokes" viewBox={`0 0 ${String(drawn?.width ?? 1)} ${String(drawn?.height ?? 1)}`} aria-hidden>
      {drawn?.rows.flatMap((row, index) => strokesOf(row, index).map(({ path, width }) => <path key={`${String(index)} ${String(width)}`} d={path} strokeWidth={width} />))}
    </svg>
  )
}

/** The rows of the words, as the browser broke them. */
function rowsOf(words: HTMLElement): Row[] {
  const range = document.createRange()
  const rows: Row[] = []
  const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    range.selectNodeContents(node)
    // A row that is too long ends at the edge of its place.
    const edge = node.parentElement?.closest('[data-clip]')?.getBoundingClientRect().right ?? Infinity
    for (const { left, right, top, height, width } of range.getClientRects()) {
      if (width < 1) continue
      const middle = top + height / 2
      const end = Math.min(right, edge)
      const row = rows.find((each) => Math.abs(each.middle - middle) < Math.max(each.height, height) * SAME_ROW)
      if (row) Object.assign(row, { left: Math.min(row.left, left), right: Math.max(row.right, end) })
      else rows.push({ left, right: end, middle, height })
    }
  }
  return rows
}
