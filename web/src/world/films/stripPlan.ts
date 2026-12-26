/** The strip with the episodes, in millimeters from its left upper corner. The painter and the buttons over the strip use the same places. */

export interface StripRow {
  /** The index in the list of the seasons. */
  index: number
  count: number | null
  seen: number
  hasDial: boolean
}

export interface StripPlan {
  width: number
  height: number
  /** The head stays when the rows run. */
  head: number
  rowHeight: number
  /** All rows of the longest column. */
  rowsHeight: number
  /** The height of the rows that the reader sees at the same time. */
  viewHeight: number
  columns: { left: number; width: number }[]
  /** One season has one high row. */
  isSingle: boolean
  /** The width of the column with the numbers. A season can have a year as its number. */
  numberWidth: number
}

export interface Ring { x: number; y: number }

export const STRIP_HEIGHT = 184
const HEAD_MM = 32
/** At most so many rows are in the view, so their letters stay large. */
export const MOST_ROWS = 8
/** A series with more seasons has two cases, and a strip that is wide enough for two columns. */
const ONE_COLUMN = 20
const PAD = 7
/** The leather bar covers the right end of the paper. */
const BAR_PAD = 14

const NUMBER_MM = 17
const YEAR_MM = 27

/** @param labels the numbers of the seasons, as the strip shows them */
export function planStrip(width: number, labels: readonly string[]): StripPlan {
  const seasons = labels.length
  const columnCount = seasons > ONE_COLUMN ? 2 : 1
  const rows = Math.max(1, Math.ceil(seasons / columnCount))
  const viewHeight = STRIP_HEIGHT - HEAD_MM
  const rowHeight = viewHeight / Math.min(MOST_ROWS, rows)
  const columnWidth = (width - PAD - BAR_PAD - (columnCount - 1) * PAD) / columnCount
  return {
    width, height: STRIP_HEIGHT, head: HEAD_MM, rowHeight, rowsHeight: rowHeight * rows, viewHeight, isSingle: seasons === 1,
    numberWidth: labels.some((label) => label.length > 2) ? YEAR_MM : NUMBER_MM,
    columns: Array.from({ length: columnCount }, (_, index) => ({ left: PAD + index * (columnWidth + PAD), width: columnWidth })),
  }
}

/** The place of a season: its column, and the upper edge of its row below the head. */
export function rowPlace(plan: StripPlan, index: number): { left: number; width: number; top: number; height: number } {
  const each = Math.round(plan.rowsHeight / plan.rowHeight)
  const column = plan.columns[Math.min(plan.columns.length - 1, Math.floor(index / each))] ?? { left: 0, width: plan.width }
  return { ...column, top: (index % each) * plan.rowHeight, height: plan.rowHeight }
}

/** The farthest run of the rows, in millimeters. */
export const farthestRun = ({ rowsHeight, viewHeight }: StripPlan) => Math.max(0, rowsHeight - viewHeight)

/** The run that shows a row, from the run of now. The row gets the space of half a row above and below it, when the strip is long enough. */
export function runTo(plan: StripPlan, index: number, now: number): number {
  const { top, height } = rowPlace(plan, index)
  const air = height / 2
  const [most, least] = [top - air, top + height + air - plan.viewHeight]
  return Math.max(0, Math.min(farthestRun(plan), Math.min(most, Math.max(least, now))))
}

/** The parts of a row from its left side to its right one. All are in millimeters from the left upper corner of the row. */
export interface RowParts {
  number: { x: number; y: number }
  rings: { left: number; top: number; width: number; height: number }
  counter: { x: number; y: number } | null
  /** Its left edge is here. */
  date: { x: number; y: number; width: number }
  icon: { x: number; y: number } | null
  rating: { x: number; y: number }
}

const DATE_MM = 42
const RATING_MM = 18
const ICON_MM = 14
export const RATING_RADIUS = 7.4

export function partsOfRow({ width, height }: { width: number; height: number }, { isSingle, numberWidth }: StripPlan): RowParts {
  const middle = height / 2
  if (isSingle) {
    const low = height - 17
    return {
      number: { x: numberWidth / 2, y: 40 },
      rings: { left: numberWidth, top: 8, width: width - numberWidth - 2, height: height - 56 },
      counter: { x: numberWidth + 1, y: low - 20 },
      date: { x: numberWidth + 1, y: low, width: width - numberWidth - 1 - RATING_MM - ICON_MM },
      icon: { x: width - RATING_MM - ICON_MM / 2, y: low },
      rating: { x: width - RATING_MM / 2, y: low },
    }
  }
  const right = width - RATING_MM - ICON_MM - DATE_MM
  return {
    number: { x: numberWidth / 2, y: middle },
    rings: { left: numberWidth, top: 0, width: right - numberWidth - 3, height },
    counter: null,
    date: { x: right, y: middle, width: DATE_MM },
    icon: { x: width - RATING_MM - ICON_MM / 2, y: middle },
    rating: { x: width - RATING_MM / 2, y: middle },
  }
}

/** The largest distance between two rings. */
const PITCH = { usual: 11.4, single: 27 }

/** The middles of the rings in their place, line by line. More lines are there when the rings are larger with them. */
export function ringsOf(area: { width: number; height: number }, count: number, isSingle: boolean): { pitch: number; rings: Ring[] } {
  let best = { pitch: 0, across: 1, lines: 1 }
  for (let lines = isSingle && count > 5 ? 2 : 1; lines <= 4; lines++) {
    const across = Math.ceil(count / lines)
    const pitch = Math.min(isSingle ? PITCH.single : PITCH.usual, area.width / across, (area.height * 0.92) / lines)
    if (pitch > best.pitch + 0.01) best = { pitch, across, lines }
  }
  const { pitch, across, lines } = best
  const top = area.height / 2 - ((lines - 1) * pitch) / 2
  return { pitch, rings: Array.from({ length: count }, (_, index) => ({ x: (index % across + 0.5) * pitch, y: top + Math.floor(index / across) * pitch })) }
}

/** The dial of a season with more episodes than a row has space for. */
export const DIAL = { radius: 7, middle: 9 } as const

/** The left upper corner of the strip, from the left side of its group and from the hinge of the lid. */
export const STRIP_PLACE = { left: 2, top: 8, sides: 3 } as const

/** The loose end of the strap comes out behind the left edge of the strip, in millimeters. The reader pulls it for the status. */
export const STRAP_END = { width: 26, height: 13, out: 15, top: 24 } as const
