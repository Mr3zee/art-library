import type { PlatePlace } from '../books/plateShape.ts'
import type { Rect } from '../papers/rect.ts'
import { CARD, CARD_FOOT, type CanPlan } from './canPlan.ts'
import { SERIES_CARD } from './seriesPlan.ts'

/** The panel of the private note. The open sheet has two columns and three rows of them. */
const PANEL = { width: 46, height: 37 }
/** The folded note is under a clip, in the lower left corner of the card. */
const FOLDED = { left: 6, top: CARD.height - CARD_FOOT + 3 }

/**
 * The places of the private note in the units of the card. X starts at the left edge of the card, so a negative X is over the can. In a wide window,
 * the open note lies on the can, and the card stays free for the pen. In a high one, it lies on the card.
 */
export function filmNote({ can, card, unit }: CanPlan): { folded: Rect; open: Rect } {
  const size = { width: PANEL.width * 2, height: PANEL.height * 3 }
  const isBeside = can.x + can.radius <= card.left
  const middle = isBeside ? { x: (can.x - card.left) / unit, y: (can.y - card.top) / unit } : { x: CARD.width / 2, y: CARD.height * 0.42 }
  // The picture of the text reaches one width of the card to the left.
  const left = Math.max(-CARD.width + 1, middle.x - size.width / 2)
  const top = Math.min(CARD.height - size.height - 1, Math.max(1, middle.y - size.height / 2))
  return { folded: { ...FOLDED, ...PANEL }, open: { left, top, ...size } }
}

/** The label for friends in the upper right corner of the card. `film.css` keeps the printed head left of it. */
export const LABEL_PLACE: PlatePlace = { shape: 'tall', sheet: { left: 94.8, top: 2.4, width: 30.7, height: 31.6 } }

/** The place of the ink pad and of the rubber, right of the folded note. */
export const FILM_FOOT: Rect = { left: 0, top: CARD.height - CARD_FOOT, width: CARD.width, height: CARD_FOOT }

/** The word that brings the light table is at the lower edge of the card, right of the folded note. The ink pad takes this place while the reader writes. */
export const FILM_TABLE_WORD: Rect = { left: FOLDED.left + PANEL.width + 3, top: CARD.height - 13, width: CARD.width - FOLDED.left * 2 - PANEL.width - 3, height: 8 }

/** The folded note at the lower right corner of the wide card of a season and of a series. */
const LOW_PANEL = { width: 48, height: 26 }
const EDGE = 5

/** The open note lies on the card, so the strip stays free. */
export const SERIES_NOTE: { folded: Rect; open: Rect } = {
  folded: { left: SERIES_CARD.width - LOW_PANEL.width - EDGE, top: SERIES_CARD.height - LOW_PANEL.height - 2, ...LOW_PANEL },
  open: { left: (SERIES_CARD.width - 2 * LOW_PANEL.width) / 2, top: (SERIES_CARD.height - 3 * LOW_PANEL.height) / 2, width: 2 * LOW_PANEL.width, height: 3 * LOW_PANEL.height },
}

/** The lines of the wide card end here. The folded note and the offers are below them. */
export const SERIES_FOOT: Rect = { left: 0, top: SERIES_CARD.height - LOW_PANEL.height - 2, width: SERIES_CARD.width, height: LOW_PANEL.height + 2 }
/** The word that brings the light table on the card of a series. */
export const SERIES_TABLE_WORD: Rect = { left: EDGE + 1, top: SERIES_CARD.height - 12, width: 70, height: 8 }
/** The rings of a season on its card. */
export const CARD_EPISODES = { left: 32, top: 15.5, width: SERIES_CARD.width - 32 - 6, height: 12 } as const
