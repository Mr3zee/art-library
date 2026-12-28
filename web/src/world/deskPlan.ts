import type { Tokens } from '../design/schema.ts'
import { thingsAtCard } from './figures/figurePlan.ts'
import type { Framing } from './framing.ts'

/** The sizes of the front desk in millimeters. The origin is the card slot in the desk top. Y goes up, Z comes to the reader. */
export const DESK = {
  back: -200,
  front: 200,
  /** An index card. The lower part of a raised one is in the slot. */
  card: { width: 200, height: 140 },
  inSlot: 20,
  /** The card behind stands higher, so its title is above the one in front. */
  inSlotBehind: 8.4,
  /** The cards lean back, in radians. */
  lean: 0.06,
  /** The front board of the drawer, and how far the drawer comes out. */
  drawer: { width: 330, top: -12.8, bottom: -53, travel: 162, back: 30 },
  /** The small printed card that leans at the back of the drawer. */
  list: { x: 88, width: 112, height: 27, z: 46, bottom: -43.4 },
  /** The highest thing in front of the card slot is the key board: its upper edge above the desk top, and its place on Z. */
  standing: { height: 90, z: 118 },
  /** The brass slide with the engraved words of the motion. */
  slide: { left: -22, right: 134, z: 92, front: 107, text: 9.6 },
  /**
   * The brass rail on the desk top, in front of the pen and the ink, with a stop at each end. Things that go along the desk run on it. Its right end is
   * outside of each view. A weight behind the desk pulls the cord above the rail to the left: `cord` is the height of its middle: the reader sees
   * it in front of the wood between the slot and the rail. `hook` is the place
   * of its empty hook. The hook holds a ring, which is `ring` millimeters in front of the thing that runs. The catch keeps this thing beside the card: its
   * tooth goes from `catch.from` to its high face at `catch.to`.
   */
  rail: { left: -702.5, right: 1400, z: 110.5, bead: 1.5, base: 5, height: 1.65, stop: 7, cord: 5.8, hook: -703.9, ring: 1.9, catch: { from: 79, to: 90.9 } },
  /** The label on the front of the drawer. */
  label: { width: 64, height: 9.6, text: 6.6 },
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
  /** The high things on the desk that this window shows with the card: their upper edges above the desk top, and their places on Z. */
  standing: readonly { height: number; z: number }[]
  /** The camera goes down by this part of the way to the desk, in millimeters. The desk comes up for the rest. */
  sitDown: number
}

/** No text at the desk is smaller, in CSS pixels. */
export const LEAST_TEXT_PX = 12
const CARD_PX = 336
const CARD_SHARE = 0.45
const MARGIN_PX = 14
/** In the library view, the desk is so far below the window. */
const BELOW_PX = 8
/** The bell on the bookcase stays in the view at the desk: this space above the bookcase must stay visible. */
export const BELL_SPACE_MM = 54
/** The line with the name of the reader, on a card that is down while the drawer is open. */
export const NAME_LINE_MM = 24
/** The edge of the card that stands out of the slot while the figures ask for the first room (P-293). The reader pulls it to sign out. */
export const EDGE_MM = 11
/** The camera is so far above an open drawer, in parts of the distance. */
export const LOOK_DOWN = 0.43
const DRAWER_BOTTOM_PX = 26
const DRAWER_MARGIN_PX = 4
/** The nearest things at the sides of the drawer: the bell and the slide. */
const BELL = { side: 142, z: 92 }

export function planDesk({ width, height }: Framing, tokens: Tokens): DeskPlan {
  const half = height / 2
  const focal = half / Math.tan((tokens['scene.lens'] * Math.PI) / 360)
  const card = Math.min(Math.max(CARD_PX, height * CARD_SHARE), width - 2 * MARGIN_PX)
  const unit = card / DESK.card.width
  const distance = focal / unit
  // The back edge of the desk is below the window, and also each thing that stands on the desk. So nothing appears at once when the desk comes.
  const standing = [DESK.standing, ...thingsAtCard({ width, plan: { distance, unit } })]
  const below = (half + BELOW_PX) / focal
  const library = Math.max(below * (distance - DESK.back), ...standing.map((thing) => thing.height + below * (distance - thing.z)))
  // The front of the desk with its drawer is at the lower edge of the window.
  const desk = ((half - MARGIN_PX) * (distance - DESK.front)) / focal + DESK.drawer.bottom
  const side = width / 2 - DRAWER_MARGIN_PX
  const farEnough = Math.max(
    (focal * (DESK.list.width / 2 + DESK.list.x)) / side + DESK.list.z,
    (focal * (DESK.slide.right + 5)) / side + DESK.slide.front,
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
  return {
    distance,
    unit,
    listUnit,
    above: { library, desk, drawer },
    back,
    shift: (2 * axis) / height - 1,
    standing,
    sitDown: Math.min(library - desk, tokens['size.wall-above'] - BELL_SPACE_MM),
  }
}

/** A slip and the ledger in the hand are at least so far in front of the middle of the desk, so all things on the desk are behind them. In millimeters. */
export const BEFORE_DESK = 222
