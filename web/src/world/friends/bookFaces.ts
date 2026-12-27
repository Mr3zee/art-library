import type { BufferGeometry } from 'three'
import { BLOCK, GUTTER, pageTint, PAPER_FINENESS } from '../objects/bookForms.ts'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'
import { isAtRight, pagesOfSpread, placeTab, type AddressPages, type Leaf } from './addressPages.ts'
import { BOOK, TAB, type BookPlan, type Side } from './bookPlan.ts'

interface Sheet {
  x: number
  y: number
  width: number
  height: number
}

/** The paper on one side of a page, in millimeters from the fold and from the lower edge of the page. */
export interface Face {
  cards: readonly Sheet[]
  /** The places of the cards, also of the ones that the reader took out: their paper corners stay on the page. */
  slots: readonly Sheet[]
  /** The pocket with its calling cards, on the inner side of the cover. */
  pocket: { x: number; hasBlanks: boolean } | null
  tabs: readonly { y: number; height: number }[]
}

export type Faces = Record<Side, Face | null>

/** The free space beside a card. The side at the fold is wider. */
export const CARD_X = { fold: 5, edge: 3.5 }
export const CARD_WIDTH = BOOK.width - CARD_X.fold - CARD_X.edge
/** The pocket for the calling cards on the inner side of the cover. */
export const POCKET = { height: 34, bottom: 5 }
/** The part of a blank calling card above the pocket. */
export const BLANK = { height: 4.5, aside: 6 }
/** The ID of the blank calling cards. */
export const CALLING_CARD = 'calling'

/**
 * Which page and which tabs are on each side. During a turn, the leaf lies between the pair of pages at its left and the one at its right.
 *
 * @param low the number of the left pair, and `high` of the right one. In a relaid book, each number counts in the pages of its own pair.
 * @param isRelaid the pages get new places with this turn. The leaf then turns also when both pairs of pages have the same number.
 */
export function sidesOf(low: number, high: number, hasTwoPages: boolean, isRelaid = false) {
  const [first, last] = [pagesOfSpread(low, hasTwoPages), pagesOfSpread(high, hasTwoPages)]
  const isTurning = low !== high || isRelaid
  return {
    page: { left: first.left, right: last.right, front: isTurning ? first.right : null, back: isTurning ? last.left : null } satisfies Record<Side, number | null>,
    /**
     * The sides where the tab of a page is. The tab of the leaf is visible from both sides.
     *
     * @param page the page of the tab for the lower pair, and `highPage` for the higher one
     */
    hasTab: (side: Side, page: number, highPage = page): boolean => {
      const [atLow, atHigh] = [isAtRight(page, low, hasTwoPages), isAtRight(highPage, high, hasTwoPages)]
      if (side === 'left') return !atLow
      if (side === 'right') return atHigh
      return isTurning && atLow && !atHigh
    },
  }
}

/** The pages of the lower and of the higher pair. They differ only while a leaf turns to pages that got new places. */
export interface TurnedPages {
  low: AddressPages
  high: AddressPages
}

/** The left page and the front of the leaf belong to the lower pair. */
export const pagesOn = (side: Side, { low, high }: TurnedPages) => (side === 'left' || side === 'front' ? low : high)

/** @param taken the cards that aren't in their slits */
export function facesOf(turned: TurnedPages, low: number, high: number, { unit, hasTwoPages }: BookPlan, taken: ReadonlySet<string>): Faces {
  const isRelaid = turned.low !== turned.high
  const { page, hasTab } = sidesOf(low, high, hasTwoPages, isRelaid)
  const { tabs } = turned.low
  const face = (side: Side): Face | null => {
    const isLeaf = side === 'front' || side === 'back'
    if (isLeaf && low === high && !isRelaid) return null
    const index = page[side]
    const isLeftHand = side === 'left' || side === 'back'
    return {
      ...papersOf(index === null ? undefined : pagesOn(side, turned).pages[index], unit, isLeftHand, taken),
      tabs: tabs.flatMap((tab, at) => {
        if (!hasTab(side, tab.page, turned.high.tabs[at]?.page)) return []
        const { top, height } = placeTab(at, tabs.length, BOOK.height)
        return [{ y: BOOK.height * (1 - top - height), height: BOOK.height * height }]
      }),
    }
  }
  return { left: face('left'), right: face('right'), front: face('front'), back: face('back') }
}

function papersOf(leaf: Leaf | undefined, unit: number, isLeftHand: boolean, taken: ReadonlySet<string>): Pick<Face, 'cards' | 'slots' | 'pocket'> {
  const x = isLeftHand ? CARD_X.edge - BOOK.width : CARD_X.fold
  if (leaf?.kind === 'cover') return { cards: [], slots: [], pocket: { x, hasBlanks: !taken.has(CALLING_CARD) } }
  if (leaf?.kind !== 'cards') return { cards: [], slots: [], pocket: null }
  const placed = leaf.cards.map(({ id, top, height }) => ({ id, sheet: { x, y: BOOK.height - (top + height) / unit, width: CARD_WIDTH, height: height / unit } }))
  return { cards: placed.filter(({ id }) => !taken.has(id)).map(({ sheet }) => sheet), slots: placed.map(({ sheet }) => sheet), pocket: null }
}

/** The lamp is at the right, so the right page has so much light that a paper needs a darker tone there to be as clear as on the left one. */
const SOFT = { left: 0.36, right: 0.62 }
/** All papers of a page have one material, so the brightness makes them different: a white card on a page of cream. */
const TINT = { card: 1.07, corner: { left: 0.5, right: 0.33 }, pocket: 0.82, blank: 1.08, tab: 1.05 }
/** The heights over the page. A shadow lies on what is below it. */
const Z = { shade: 0.05, card: 0.3, corner: 0.42, blanks: 0.12, blankStep: 0.16, pocket: 1.05 }
const CHAMFER = 0.16
/** The legs of a paper corner. The words on a card begin beside it. */
const CORNER = { leg: 1.45, over: 0.16 }
/** The edge of the pocket is folded over, and it has a round cut for the thumb. */
const HEM = 2.2
const THUMB = { fromRight: 11, radius: 5.8 }

const range = (from: number, to: number, most: number) => {
  const count = Math.max(1, Math.ceil((to - from) / most))
  return Array.from({ length: count + 1 }, (_, index) => from + ((to - from) * index) / count)
}

interface Slab extends Sheet {
  z: number
  depth: number
  tint: number
  /** The radius of the corners at the left and at the right. */
  round?: readonly [left: number, right: number]
  /** How much is cut off the upper edge at a place. `at` has the places where the cut bends. */
  cut?: { at: readonly number[]; depth: (x: number) => number }
  /** The paper is so much darker at its left or right end. */
  dark?: (x: number) => number
}

/** A piece of paper or card with a cut edge. The light comes from above, so its upper edge is the lightest part and its lower one the darkest. */
function slab({ x, y, width, height, z, depth, tint, round = [0, 0], cut, dark }: Slab): Patch[] {
  const right = x + width
  const bends = (radius: number, from: number, sign: number) => (radius === 0 ? [] : [0.03, 0.13, 0.3, 0.55, 0.8, 1].map((share) => from + sign * radius * share))
  const places = [...new Set([...range(x, right, 5), ...bends(round[0], x, 1), ...bends(round[1], right, -1), ...(cut?.at ?? [])])].sort((a, b) => a - b)
  const inset = (at: number) => {
    const [radius, from] = at - x < right - at ? [round[0], at - x] : [round[1], right - at]
    return from >= radius ? 0 : radius - Math.sqrt(radius ** 2 - (radius - from) ** 2)
  }
  const top = (at: number) => y + height - inset(at) - (cut?.depth(at) ?? 0)
  const bottom = (at: number) => y + inset(at)
  const high = z + depth
  const bright = (at: number) => tint * (dark?.(at) ?? 1)
  /** The rows of a strip along the outline: how far it is inside of the edge, its height, and its brightness. */
  const edge = (isTop: boolean): Patch => ({
    columns: places.length, rows: 3, out: [0, isTop ? 1 : -1, 0.5],
    at: (column, row, spot) => {
      const at = places[column] ?? x
      const inside = row === 0 ? CHAMFER : 0
      Object.assign(spot, { x: at, y: isTop ? top(at) - inside : bottom(at) + inside, z: row === 2 ? z : row === 1 ? high - CHAMFER * 0.5 : high, tint: bright(at) * (isTop ? [1, 1.06, 0.9] as const : [1, 0.74, 0.5] as const)[row as 0] })
    },
  })
  const end = (at: number, out: number): Patch => ({
    columns: 2, rows: 2, out: [out, 0, 0],
    at: (column, row, spot) => { Object.assign(spot, { x: at, y: column === 0 ? bottom(at) : top(at), z: row === 0 ? high - CHAMFER * 0.5 : z, tint: bright(at) * 0.72 }) },
  })
  return [
    { columns: places.length, rows: 2, out: [0, 0, 1], at: (column, row, spot) => {
      const at = places[column] ?? x
      Object.assign(spot, { x: at, y: row === 0 ? bottom(at) + CHAMFER : top(at) - CHAMFER, z: high, tint: bright(at) })
    } },
    edge(true), edge(false), end(x, -1), end(right, 1),
  ]
}

/** The soft shadow of a sheet on the paper below it. Its outer edge has the brightness of this paper. @param soft how dark it is at the middle of its reach */
function shade({ x, y, width, height }: Sheet, z: number, reach: number, dark: number, ground: (x: number) => number, soft = 0.36): Patch {
  const steps = [0, 0.25, 0.5, 0.75, 1].map((share) => (share * Math.PI) / 2)
  const along = range(x, x + width, 3)
  const [right, top] = [x + width, y + height]
  // Along the upper and the lower edge, the shadow needs places too: the page isn't as light everywhere, and a leaf that turns bends there.
  const outline = [
    ...steps.map((angle) => ({ x: right, y: top, angle })),
    ...along.slice(1, -1).reverse().map((at) => ({ x: at, y: top, angle: Math.PI / 2 })),
    ...steps.map((angle) => ({ x, y: top, angle: angle + Math.PI / 2 })),
    ...steps.map((angle) => ({ x, y, angle: angle + Math.PI })),
    ...along.slice(1, -1).map((at) => ({ x: at, y, angle: 1.5 * Math.PI })),
    ...steps.map((angle) => ({ x: right, y, angle: angle + 1.5 * Math.PI })),
    { x: right, y: top, angle: 0 },
  ]
  const inside = 0.4
  return {
    columns: outline.length, rows: 3, out: [0, 0, 1],
    at: (column, row, spot) => {
      const from = outline[column] ?? { x, y, angle: 0 }
      const away = ([-inside, reach * 0.4, reach] as const)[row as 0]
      const at = from.x + Math.cos(from.angle) * away
      Object.assign(spot, { x: at, y: from.y + Math.sin(from.angle) * away - reach * 0.32, z, tint: ground(at) * (1 - dark * ([1, soft, 0] as const)[row as 0]) })
    },
  }
}

/** A corner of thicker paper that is pasted on the page. The card is in it. */
function paperCorner(x: number, y: number, sideX: number, sideY: number, tint: number): Patch[] {
  const { leg, over } = CORNER
  const [outX, outY] = [x - sideX * over, y - sideY * over]
  const long = leg + over
  const between = (share: number, more: number) => ({ x: outX + sideX * (long + more) * (1 - share), y: outY + sideY * (long + more) * share })
  const face: Patch = {
    columns: 2, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => { Object.assign(spot, row === 0 ? { x: outX, y: outY } : between(column, 0), { z: Z.card + Z.corner - 0.3, tint: tint * (row === 0 ? 0.94 : 1.04) }) },
  }
  /** The fold of the corner is a light line, and it throws a thin shadow on the card. */
  const line = (from: number, to: number, z: number, tints: readonly [number, number]): Patch => ({
    columns: 2, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => { Object.assign(spot, between(column, row === 0 ? from : to), { z, tint: tints[row as 0] }) },
  })
  return [line(-0.1, 0.62, Z.card + 0.04, [TINT.card * 0.52, TINT.card]), face, line(-0.2, 0, Z.card + Z.corner - 0.28, [tint * 1.3, tint * 1.3])]
}

/** The pocket: a sheet of strong paper that is pasted at three sides. The calling cards look out of it. */
function pocketOf({ x, hasBlanks }: NonNullable<Face['pocket']>, ground: (x: number) => number): Patch[] {
  const sheet = { x, y: POCKET.bottom, width: CARD_WIDTH, height: POCKET.height }
  const top = POCKET.bottom + POCKET.height
  const thumb = x + CARD_WIDTH - THUMB.fromRight
  const { radius } = THUMB
  const cut = {
    at: [-1.24, -1.12, -1, ...Array.from({ length: 13 }, (_, index) => Math.cos((index / 12) * Math.PI)), 1, 1.12, 1.24].map((share) => thumb + share * radius),
    // The cut comes into the edge with a small round.
    depth: (at: number) => {
      const share = Math.abs(at - thumb) / radius
      return share < 1 ? radius * (0.12 + 0.72 * Math.sqrt(1 - share ** 2)) : share < 1.24 ? radius * 0.12 * (1 - (share - 1) / 0.24) ** 2 : 0
    },
  }
  const inside = { x: x + 0.5, y: top - 9, width: CARD_WIDTH - 1, height: 9 }
  const behind = range(inside.x, inside.x + inside.width, 3)
  // The card at the back is the highest, so the reader sees that there is a pile of them.
  const blanks = [[0, 0, 0], [1, 1.3, 1.5], [2, 0.5, 2.9]].map(([index = 0, aside = 0, lower = 0]) => ({
    x: x + BLANK.aside + aside, y: top - 12, width: CARD_WIDTH - 2 * BLANK.aside - aside * 0.4, height: 12 + BLANK.height - lower, z: Z.blanks + index * Z.blankStep, depth: 0.14, tint: TINT.blank - (2 - index) * 0.05, round: [0.9, 0.9] as const,
  }))
  const places = [...new Set([...range(x, x + CARD_WIDTH, 5), ...cut.at])].sort((a, b) => a - b)
  /** A line that follows the edge of the pocket. */
  const along = (from: number, to: number, tints: readonly [number, number]): Patch => ({
    columns: places.length, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => {
      const at = places[column] ?? x
      Object.assign(spot, { x: at, y: top - cut.depth(at) - (row === 0 ? from : to), z: Z.pocket + 0.03, tint: tints[row as 0] })
    },
  })
  return [
    shade(sheet, Z.shade, 1.7, 0.42, ground),
    // It is dark behind the edge of the pocket.
    { columns: behind.length, rows: 3, out: [0, 0, 1], at: (column, row, spot) => { Object.assign(spot, { x: behind[column], y: inside.y + ([0, inside.height - 2, inside.height - 0.2] as const)[row as 0], z: Z.shade + 0.02, tint: ([0.3, 0.42, 0.5] as const)[row as 0] }) } },
    ...(hasBlanks ? blanks.flatMap((card) => [shade({ ...card, y: card.y + 1, height: card.height - 1 }, card.z - 0.01, 0.9, 0.5, () => (card.z > 0.2 ? TINT.blank - 0.08 : 0.88)), ...slab(card)]) : []),
    ...slab({ ...sheet, z: 0, depth: Z.pocket, tint: TINT.pocket, round: [0.6, 0.6], cut, dark: (at) => 1 - 0.05 * Math.exp(-Math.min(at - x, x + CARD_WIDTH - at) / 1.6) }),
    along(HEM - 0.16, HEM, [TINT.pocket * 1.08, TINT.pocket * 0.62]),
    along(HEM, HEM + 0.55, [TINT.pocket * 0.7, TINT.pocket]),
  ]
}

/** The cards and the tabs of a side. The page is the plane z = 0, and it looks to +Z. */
function patchesOf({ cards, slots, pocket, tabs }: Face, isLeftHand: boolean): Patch[] {
  const ground = (x: number) => pageTint(Math.max(GUTTER, Math.abs(x)), 1)
  const hand = isLeftHand ? 'left' : 'right'
  const out = isLeftHand ? [1.3, 0] as const : [0, 1.3] as const
  return [
    ...(pocket ? pocketOf(pocket, ground) : []),
    ...cards.flatMap((card) => [shade(card, Z.shade, 1.2, 0.82, ground, SOFT[hand]), ...slab({ ...card, z: 0, depth: Z.card, tint: TINT.card })]),
    ...slots.flatMap(({ x, y, width, height }) => ([[x, 1], [x + width, -1]] as const).flatMap(([at, sideX]) => [...paperCorner(at, y, sideX, 1, TINT.corner[hand]), ...paperCorner(at, y + height, sideX, -1, TINT.corner[hand])])),
    // A tab is pasted on the back of its leaf, so it comes out from under the edge.
    ...tabs.flatMap(({ y, height }, index) => slab({ x: isLeftHand ? -BOOK.width - TAB.out : BOOK.width - 1.6, y, width: TAB.out + 1.6, height, z: -0.32, depth: 0.26, tint: TINT.tab - 0.015 * (index % 2), round: out, dark: (at) => 1 - 0.34 * Math.exp(-Math.max(0, Math.abs(at) - BOOK.width) / 0.7) })),
  ]
}

/** How high the papers of a side are over their page. A leaf that lies down comes to rest on them. */
export const thicknessOf = (face: Face | null) => (face?.pocket ? Z.pocket + 0.1 : face?.slots.length ? Z.card + Z.corner - 0.2 : 0)

/** One step of the stair of tabs in the shut book. */
const SHUT_TABS = 13

/** The tabs at the fore edge of the shut book: each leaf is below the one before it, so they make a stair. The back of the pages is the plane z = 0. */
export function buildShutTabs(): BufferGeometry {
  const steps = Array.from({ length: SHUT_TABS }, (_, index) => {
    const { top, height } = placeTab(index, SHUT_TABS, BOOK.height)
    return slab({ x: BOOK.width - 2, y: BOOK.height * (1 - top - height), width: TAB.out + 2, height: BOOK.height * height, z: BLOCK * (1 - (index + 1) / (SHUT_TABS + 1)), depth: 0.26, tint: TINT.tab - 0.015 * (index % 2), round: [0, 1.3] })
  })
  return new LiveForm(steps.flat(), PAPER_FINENESS).geometry
}

/** The papers on the two pages that lie. */
export const buildFace = (face: Face | null, isLeftHand: boolean): LiveForm | null => {
  const patches = face ? patchesOf(face, isLeftHand) : []
  return patches.length === 0 ? null : new LiveForm(patches, PAPER_FINENESS)
}

/** The papers on both sides of the leaf that turns. They bend with it, see `TurningLeaf`. */
export const patchesOfLeaf = ({ front, back }: Faces) => ({ front: front ? patchesOf(front, false) : [], back: back ? patchesOf(back, true) : [] })
