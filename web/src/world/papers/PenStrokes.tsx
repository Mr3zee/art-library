import { useLayoutEffect, useRef, useState } from 'react'

interface Row { left: number; right: number; middle: number; height: number }

/** Two parts of the same row have their middles nearer to each other than this part of the height of a letter. */
const SAME_ROW = 0.6
/** The pen starts a little before the words, and it stops a little after them, in parts of the height of a letter. */
const BEYOND = 0.12
/** The height of the stroke in the letters: a little below their middle. */
const LOW = 0.06
/** How far the hand goes up and down, and how thick the line of the pen is, with less and with more pressure. */
const HAND = { up: 0.05, thin: 0.05, thick: 0.075 }

/** The strokes of a pen through the words of its parent. Each stroke ends where the words of its row end. */
export function PenStrokes() {
  const picture = useRef<SVGSVGElement>(null)
  const [drawn, setDrawn] = useState<{ width: number; height: number; rows: readonly Row[] } | null>(null)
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
  }, [])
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

/** One line of the pen: thin at its ends, and thicker where the hand presses. @param index each row has its own form */
export function strokesOf({ left, right, middle, height }: Row, index: number) {
  const start = Math.max(0, left - height * BEYOND)
  const long = right + height * BEYOND - start
  const y = middle + height * LOW
  const up = height * HAND.up * (index % 2 === 0 ? 1 : -1)
  const at = (share: number, high: number) => `${(start + long * share).toFixed(2)} ${(y + up * high).toFixed(2)}`
  return [
    { path: `M${at(0, 0.6)}C${at(0.2, -1.2)} ${at(0.36, 1.3)} ${at(0.55, 0.2)}S${at(0.86, -1.1)} ${at(1, -0.5)}`, width: height * HAND.thin },
    { path: `M${at(0.55, 0.2)}C${at(0.65, -0.3)} ${at(0.76, -0.85)} ${at(0.9, -0.72)}`, width: height * HAND.thick },
  ]
}
