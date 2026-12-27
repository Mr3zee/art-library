import type { Rect } from '../papers/rect.ts'

/** How much of the folded note stands out of the pocket: one line of the card. */
export const NOTE_CORNER_MM = 9.4
/** The ribbon hangs along the fold, beside the note. */
const RIBBON_ROOM = 12
/** The gap below the folded note in the pocket. */
const POCKET_FLOOR = 1.5
const SHADE_BELOW = 4.2

/**
 * The places of the private note in the open book. The sheet has two columns and three rows of panels. Folded, only one panel
 * is visible, and it is at the left side of the pocket. The ink pad lies on the right side.
 */
export function noteSheets(pages: { width: number; height: number; pocket: Rect }): { folded: Rect; open: Rect } {
  const { pocket, width, height } = pages
  const panel = { width: pocket.width * 0.385, height: pocket.height - POCKET_FLOOR + NOTE_CORNER_MM }
  const sheet = { width: panel.width * 2, height: panel.height * 3 }
  return {
    folded: { left: pocket.left + pocket.width * 0.03, top: pocket.top - NOTE_CORNER_MM, ...panel },
    open: { left: RIBBON_ROOM + (width - RIBBON_ROOM - sheet.width) / 2, top: topOf(height, sheet.height), ...sheet },
  }
}

/**
 * How far the soft shadow of the note goes below its lower edge, in millimeters. The pocket covers the shadow of a note that is in it, so nothing
 * shows below the pocket.
 *
 * @param out the way of the note out of its pocket until now
 */
export const shadeBelow = (out: number): number => Math.min(SHADE_BELOW, POCKET_FLOOR + out)

/** The slip in the pocket of a book that isn't on its shelf. It stands out as far as the folded note, at the other side. */
export function signSheet({ pocket }: { pocket: Rect }): Rect {
  return { left: pocket.left + pocket.width * 0.52, top: pocket.top - NOTE_CORNER_MM, width: pocket.width * 0.42, height: NOTE_CORNER_MM * 2 }
}

/**
 * The printed lines of the title page in millimeters, see `.page-title` in `page.css`: the authors are below the head, and the data of the
 * book is above the foot. `legible.spec.ts` compares them with the real lines.
 */
const TITLE = { head: 24, authors: 9, foot: 18, line: 8.06 }
/** The free part between the letters of two lines, at each line. */
const BETWEEN = 1
const FOOT_LINES = 4
const STEP = 0.25

/** @returns `true` when the edge of a paper at this height goes through the letters of a printed line of the title page */
export function cutsLine(y: number, height: number): boolean {
  const isIn = (top: number, line: number) => y > top + BETWEEN && y < top + line - BETWEEN
  return isIn(TITLE.head, TITLE.authors) || Array.from({ length: FOOT_LINES }, (_, index) => isIn(height - TITLE.foot - (index + 1) * TITLE.line, TITLE.line)).includes(true)
}

/** The open note lies near the middle of the page, and its upper and its lower edge are between two printed lines. */
function topOf(height: number, sheet: number): number {
  const middle = (height - sheet) / 2
  for (let way = 0; way < middle - BETWEEN; way += STEP) {
    for (const top of [middle - way, middle + way]) if (!cutsLine(top, height) && !cutsLine(top + sheet, height)) return top
  }
  return middle
}

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/** The parts of the motion, each from 0 to 1. */
export interface NotePose {
  /** Out of the pocket, along the card. */
  rise: number
  /** From the card to the page. */
  cross: number
  /** Above the book. A stamp on its way passes below the note. */
  lift: number
  /** The right half opens first, and then the upper and the lower third. */
  side: number
  upper: number
  lower: number
}

/** @param value the way from the pocket (0) to the page (1) */
export function notePose(value: number): NotePose {
  return {
    rise: smooth(0, 0.26, value),
    // It stays over its place until it is above the stamp.
    cross: smooth(0.32, 0.78, value),
    // The stamp can start from its pad below the note at any moment, and its handle comes up then.
    lift: smooth(0.23, 0.41, value) * (1 - smooth(0.72, 1, value)),
    side: smooth(0.38, 0.66, value),
    upper: smooth(0.62, 0.9, value),
    lower: smooth(0.7, 0.97, value),
  }
}
