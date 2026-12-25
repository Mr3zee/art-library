import type { Rect } from '../papers/rect.ts'

/**
 * The two sizes of the bookplate, in parts of the height of the book. So its print has the same size on the screen for each book. The flat one
 * has its picture beside the words. It is for a page whose title leaves little space.
 */
const SIZES = { tall: { width: 0.235, height: 0.158 }, flat: { width: 0.29, height: 0.104 } }
/** The free space around the plate, in millimeters. */
const GAP = 2.5
/** The three stamps of the format, or the reason why a book has no ribbon, need this space above the lower print of the page. */
const GROWTH = 15
/** The empty head of the title page, see `.page-title` in `page.css`. */
const HEAD = 24

export interface PlatePlace {
  shape: keyof typeof SIZES
  sheet: Rect
}

const sizeOf = (shape: PlatePlace['shape'], bookHeight: number) => ({ width: bookHeight * SIZES[shape].width, height: bookHeight * SIZES[shape].height })

/**
 * The place of the bookplate on the title page: in the middle between the title and the line for the format. A long title on a small page leaves
 * too little space there. The plate is then above the authors, where no title page has a print.
 *
 * @param header the lower end of the title
 * @param footer the upper end of the line for the format
 */
export function platePlace(pages: { width: number; height: number }, header: number, footer: number): PlatePlace {
  const sheetOf = ({ width, height }: { width: number; height: number }, top: number) => ({ left: (pages.width - width) / 2, top, width, height })
  const highest = header + GAP
  for (const shape of ['tall', 'flat'] as const) {
    const size = sizeOf(shape, pages.height)
    const lowest = footer - GROWTH - size.height
    if (lowest >= highest) return { shape, sheet: sheetOf(size, Math.min(Math.max((header + footer - size.height) / 2, highest), lowest)) }
  }
  const flat = sizeOf('flat', pages.height)
  return { shape: 'flat', sheet: sheetOf(flat, Math.max(1, (HEAD - flat.height) / 2)) }
}

/** @param value from 0 for the first side to 1 for the other one */
export function platePose(value: number, width: number): { angle: number; lift: number } {
  const angle = Math.PI * Math.min(1, Math.max(0, value))
  // The lower edge stays above the page.
  return { angle, lift: Math.sin(angle) * (width / 2 + 2) }
}

/** The line of an engraved frame whose corners go inward, for a picture of this size in millimeters. */
export function framePath({ width, height }: { width: number; height: number }, inset: number, corner: number): string {
  const [left, right, top, bottom] = [inset, width - inset, inset, height - inset].map((value) => Number(value.toFixed(2)))
  const r = String(corner)
  const arc = (x: number, y: number) => `A${r} ${r} 0 0 0 ${x.toFixed(2)} ${y.toFixed(2)}`
  const [l = 0, e = 0, t = 0, b = 0] = [left, right, top, bottom]
  return `M${(l + corner).toFixed(2)} ${String(t)} H${(e - corner).toFixed(2)} ${arc(e, t + corner)} V${(b - corner).toFixed(2)} ${arc(e - corner, b)} H${(l + corner).toFixed(2)} ${arc(l, b - corner)} V${(t + corner).toFixed(2)} ${arc(l + corner, t)} Z`
}

/**
 * The lines of the dark behind the picture of a hidden item. The picture is 40 wide and 26 high.
 *
 * @param besideOf a half of the width that the thing in the middle takes at this height, or 0
 */
export function hatchPath(besideOf: (y: number) => number): string {
  return Array.from({ length: 12 }, (_, index) => {
    const y = 2 + index * 2
    const half = 17 * Math.sqrt(Math.max(0, 1 - ((y - 13) / 13.5) ** 2))
    const beside = besideOf(y)
    // The dark is narrower than the thing here.
    if (beside >= half) return ''
    const [left, right] = [(20 - half).toFixed(2), (20 + half).toFixed(2)]
    return beside ? `M${left} ${String(y)} H${String(20 - beside)} M${String(20 + beside)} ${String(y)} H${right}` : `M${left} ${String(y)} H${right}`
  }).filter(Boolean).join(' ')
}
