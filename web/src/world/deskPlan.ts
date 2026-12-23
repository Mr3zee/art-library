import type { Tokens } from '../design/schema.ts'
import type { Framing } from './framing.ts'

/** The sizes of the front desk in millimeters. The origin is the card slot in the desk top. Y goes up, Z comes to the reader. */
export const DESK = {
  back: -200,
  front: 200,
  /** An index card of 8 x 5 inches. */
  card: { width: 200, height: 124 },
  /** The part of a raised card that stays in the slot. */
  inSlot: 4,
  /** The front board of the drawer, and how far the drawer comes out. */
  drawer: { width: 330, top: -12.8, bottom: -53, travel: 162, back: 30 },
  /** The printed card that stands at the back of the drawer. */
  list: { x: 1, width: 306, height: 30, z: 40, bottom: -43.4 },
} as const

/** What the reader looks at. */
export type DeskView = 'library' | 'desk' | 'drawer'

/**
 * The place of the desk in the window. The desk belongs to the reader, so its size on the window doesn't depend on the
 * distance to the bookcase: the card always has a size for reading and typing.
 */
export interface DeskPlan {
  /** From the camera to the card, in millimeters. */
  distance: number
  /** CSS pixels for one millimeter of the card, and of the printed card in the open drawer. */
  unit: number
  listUnit: number
  /** The camera is so far above the desk top, for each view. */
  above: Record<DeskView, number>
  /** The shift of the lens that looks into the drawer. The camera doesn't turn, so a paper isn't distorted. */
  shift: number
  /** In a narrow window, the reader leans back from the open drawer until everything in it is in the view. */
  back: number
  /** The part of a lowered card above the desk top: the line with the name. */
  tip: number
}

const CARD_PX = 336
const CARD_SHARE = 0.45
const MARGIN_PX = 14
/** The visible part of the desk in the library view. */
const STRIP_PX = 16
/** The lowered card ends below the drawers of the card catalog, at this height of the room. */
const BELOW_DRAWERS_MM = 46
/** The line with the name of the reader. */
export const NAME_LINE_MM = 24
/** The camera is so far above an open drawer, in parts of the distance. */
export const LOOK_DOWN = 0.43
const DRAWER_BOTTOM_PX = 26
const DRAWER_MARGIN_PX = 4
/** The edges of the bell of the drawer, which is the nearest thing at the side. */
const BELL = { side: 142, z: 110 }

export function planDesk({ width, height, scale, y }: Framing, tokens: Tokens): DeskPlan {
  const half = height / 2
  const focal = half / Math.tan((tokens['scene.lens'] * Math.PI) / 360)
  const card = Math.min(Math.max(CARD_PX, height * CARD_SHARE), width - 2 * MARGIN_PX)
  const unit = card / DESK.card.width
  const distance = focal / unit
  const library = ((half - STRIP_PX) * (distance - DESK.back)) / focal
  // The front of the desk with its drawer is at the lower edge of the window.
  const desk = ((half - MARGIN_PX) * (distance - DESK.front)) / focal + DESK.drawer.bottom
  const side = width / 2 - DRAWER_MARGIN_PX
  const farEnough = Math.max(
    (focal * (DESK.list.width / 2 + DESK.list.x)) / side + DESK.list.z,
    (focal * BELL.side) / side + BELL.z,
  ) + DESK.drawer.travel
  const back = Math.max(0, farEnough - distance)
  const away = distance + back
  const front = focal / (away - DESK.front - DESK.drawer.travel)
  const listUnit = focal / (away - DESK.list.z - DESK.drawer.travel)
  // In a low window, the reader looks in from less far above, so the printed card stays in the view.
  const highest = (height - DRAWER_BOTTOM_PX - DRAWER_MARGIN_PX + DESK.drawer.bottom * front - (DESK.list.bottom + DESK.list.height) * listUnit) / (front - listUnit)
  const drawer = Math.min(away * LOOK_DOWN, highest)
  const axis = height - DRAWER_BOTTOM_PX - (drawer - DESK.drawer.bottom) * front
  const roomBelow = Math.max(0, (half / scale - y) * scale)
  const visible = Math.min(BELOW_DRAWERS_MM * scale + roomBelow, NAME_LINE_MM * unit)
  return {
    distance,
    unit,
    listUnit,
    above: { library, desk, drawer },
    back,
    shift: (2 * axis) / height - 1,
    tip: library + (visible - half) / unit,
  }
}
