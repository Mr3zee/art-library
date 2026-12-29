import { pagesOfSpread } from '../../friends/addressPages.ts'
import type { Side } from '../../friends/bookPlan.ts'
import { shade } from '../../friends/paperShade.ts'
import { slab, tintOfTab, type Sheet } from '../../friends/paperSlab.ts'
import type { LeafPapers } from '../../friends/TurningLeaf.ts'
import { smooth } from '../../books/pose.ts'
import { GUTTER, pageTint, PAPER_FINENESS } from '../../objects/bookForms.ts'
import { LiveForm, type Patch } from '../../objects/LiveForm.ts'
import { hash } from '../../../design/noise.ts'
import { letterAt, SEALED, type Letter } from './letterCorner.ts'
import { LEDGER, listOf, PAGE, placeStrip, SLIP, STRIP, stripsOn, TAB, type LedgerList } from '../ledgerPlan.ts'
import { INVITES, tabSides, type LedgerTab } from '../ledgerTabs.ts'

/** How the strip of a reader looks: white, on its gray side, or glued to the page. `SLIP` is the shorter one of an open invite. */
export type StripLook = 'WHITE' | 'GRAY' | 'GLUED' | 'SLIP'

export const widthOf = (look: StripLook): number => (look === 'SLIP' ? SLIP.width : STRIP.width)

/** The strips on one side of a page, in millimeters from the fold and from the lower edge of the page. A strip that the reader took out left its slits. */
export interface LedgerFace {
  strips: readonly { sheet: Sheet; look: StripLook; isOut: boolean; move?: StripMove; letter?: Letter }[]
  /** The thumb tabs of the leaves on this side. */
  tabs?: readonly LedgerTab[]
  isLeftHand?: boolean
}

/** The strips after a deleted one move up by one place. `from` is the place that is free, and `value` goes from 0 to 1. */
export interface Rise {
  from: number
  /** The place after the last strip that moves. The slips stay when a reader is gone. */
  end: number
  value: number
}

/**
 * How a strip gets to its new place: it moves up to the slits above it. The first strip of a page goes through a slit to the page before, and it comes out of
 * a slit there.
 */
export interface StripMove {
  kind: 'UP' | 'IN' | 'OUT'
  rise: Rise
}

/** The envelope of each strip, at its place in the list. */
export type Letters = readonly (Letter | undefined)[]

export type LedgerFaces = Record<Side, LedgerFace | null>

/** The heights over the page, in millimeters. */
const Z = { shade: 0.05, slit: 0.07, lip: 0.09, strip: 0.3 }
/** The two sides of a strip, the glued strip, and the slip. */
export const STRIP_TINT = { WHITE: 1.17, GRAY: 0.6, GLUED: 1.17, SLIP: 1.17 }
/** Each end of a strip goes down into its slit on so many millimeters. The slit is a little longer than the strip is high. */
const SLIT = { dip: 3.4, over: 1.5, half: 0.32, lip: 0.55 }

/** How far a strip comes out of the page while it moves up. */
const LIFTED = 1.6

/** Brings a part of a strip to its place on the way. Nothing of it goes farther than the slit where it goes through the page. */
function moved(patch: Patch, { x, width }: Sheet, move: StripMove | undefined): Patch {
  if (!move) return patch
  const { kind, rise } = move
  return {
    ...patch,
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      if (kind === 'IN') spot.x = Math.max(x, spot.x - width * (1 - rise.value))
      else if (kind === 'OUT') spot.x = Math.min(x + width, spot.x + width * rise.value)
      else {
        spot.y -= STRIP.step * (1 - rise.value)
        spot.z += LIFTED * Math.sin(Math.PI * rise.value)
      }
    },
  }
}

/** The end of a strip goes below the page at the slit, so it is lower and darker there. */
function tucked(patch: Patch, { x, width }: Sheet): Patch {
  return {
    ...patch,
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      const share = smooth(0, SLIT.dip, Math.min(spot.x - x, x + width - spot.x))
      spot.z *= 0.12 + 0.88 * share
      spot.tint *= 0.7 + 0.3 * share
    },
  }
}

/** A cut in the page, as a dark line that ends in two points, and the light edge of the paper beside it. @param out the side of the slit away from the strip */
function slitAt(x: number, { y, height }: Sheet, out: number, ground: (x: number) => number): Patch[] {
  const rows = [0, 0.08, 0.5, 0.92, 1]
  const wide = [0, 1, 1, 1, 0]
  const [low, long] = [y - SLIT.over, height + 2 * SLIT.over]
  const band = (from: number, to: number, z: number, tint: number): Patch => ({
    columns: 2, rows: rows.length, out: [0, 0, 1],
    at: (column, row, spot) => { Object.assign(spot, { x: x + (column === 0 ? from : to) * (wide[row] ?? 0), y: low + long * (rows[row] ?? 0), z, tint: ground(x) * tint }) },
  })
  const [near, far] = [out * SLIT.half, out * (SLIT.half + SLIT.lip)]
  return [band(-SLIT.half, SLIT.half, Z.slit, 0.34), band(Math.min(near, far), Math.max(near, far), Z.lip, 1.1)]
}

const ground = (x: number) => pageTint(Math.max(GUTTER, Math.abs(x)), 1)

/** A form gets its texture and its front sides from the complete envelopes. After that, it shows them as far as they are out. */
export interface Building {
  isDone: boolean
}

/** The envelopes on a page. A strip that goes through a slit has its envelope with it only while its end is at the outer slit. */
function lettersOf({ strips }: LedgerFace, building: Building): { paper: Patch[]; wax: Patch[] } {
  const all = strips.flatMap(({ sheet, move, letter }) => {
    if (!letter) return []
    const isLeftHand = sheet.x < 0
    const share = () => (move?.kind === 'IN' ? smooth(0.7, 1, move.rise.value) : move?.kind === 'OUT' ? 1 - smooth(0, 0.3, move.rise.value) : 1)
    const place = { slit: isLeftHand ? sheet.x : sheet.x + sheet.width, side: isLeftHand ? -1 : 1, middle: sheet.y + sheet.height / 2, seed: Math.floor(1000 * hash(sheet.y, 3, 7)) } as const
    const { paper, wax } = letterAt(place, () => (building.isDone ? { out: letter.out * share(), crack: letter.crack, open: letter.open } : SEALED), ground)
    const up = (patch: Patch) => (move?.kind === 'UP' ? moved(patch, sheet, move) : patch)
    return [{ paper: paper.map(up), wax: wax.map(up) }]
  })
  return { paper: all.flatMap(({ paper }) => paper), wax: all.flatMap(({ wax }) => wax) }
}

/** A tab is pasted on the back of its leaf, so it comes out from under the edge. The one of the invites is from brown paper. */
const tabOf = ({ name, top, height }: LedgerTab, index: number, isLeftHand: boolean): Patch[] => slab({
  x: isLeftHand ? -LEDGER.width - TAB.out : LEDGER.width - 2, y: LEDGER.height - top - height, width: TAB.out + 2, height, z: -0.5, depth: 0.42,
  tint: name === INVITES ? 0.7 : tintOfTab(index), round: isLeftHand ? [2, 0] : [0, 2], dark: (at) => 1 - 0.34 * Math.exp(-Math.max(0, Math.abs(at) - LEDGER.width) / 1.1),
})

const patchesOf = (face: LedgerFace): Patch[] => [...(face.tabs ?? []).flatMap((tab, index) => tabOf(tab, index, face.isLeftHand === true)), ...stripsOf(face)]

function stripsOf({ strips }: LedgerFace): Patch[] {
  return strips.flatMap(({ sheet, look, isOut, move }) => {
    const { x, width } = sheet
    // The strip that leaves has the same slits as the one that comes.
    const slits = look === 'GLUED' || move?.kind === 'OUT' ? [] : [...slitAt(x, sheet, -1, ground), ...slitAt(x + width, sheet, 1, ground)]
    if (isOut) return slits
    const bends = [0.8, 1.7, 2.6, SLIT.dip].flatMap((inside) => [x + inside, x + width - inside])
    const paper = slab({ ...sheet, z: 0, depth: Z.strip, tint: STRIP_TINT[look], cut: { at: bends, depth: () => 0 } })
    const below = shade(sheet, Z.shade, 1.3, 0.7, ground, 0.42)
    return [moved(below, sheet, move), ...slits, ...(look === 'GLUED' ? paper : paper.map((patch) => tucked(moved(patch, sheet, move), sheet)))]
  })
}

/** Which page is on each side while a leaf turns between two pairs of pages, or while no leaf turns. */
export function ledgerSides(low: number, high: number, hasTwoPages: boolean) {
  const [first, last] = [pagesOfSpread(low, hasTwoPages), pagesOfSpread(high, hasTwoPages)]
  const isTurning = low !== high
  return { left: first.left, right: last.right, front: isTurning ? first.right : null, back: isTurning ? last.left : null }
}

/** How the strip at a place comes there while the strips move up, or `null` when it stays. */
export const moveOf = (index: number, list: LedgerList, rise: Rise | null): 'UP' | 'IN' | null =>
  (!rise || index < rise.from || index >= rise.end ? null : placeStrip(index, list).row === PAGE.strips - 1 ? 'IN' : 'UP')

/** The strip that goes from the top of this page to the page before, as its new place in the list. */
export function leavingStrip(page: number, list: LedgerList, rise: Rise | null): number | null {
  // The page before the first slips has readers.
  if (!rise || page === 0 || page === list.slipPage) return null
  const index = (page < list.slipPage ? page * PAGE.strips : list.readers + (page - list.slipPage) * PAGE.strips) - 1
  return index >= rise.from && index < rise.end ? index : null
}

/** What is different from an open ledger at rest. */
export interface Changes {
  /** The place in the list of the strip that is out of its slits. */
  out?: number | null
  rise?: Rise | null
  letters?: Letters
  /** Where the slips begin. Without it, they begin on the first page after the readers. */
  slipPage?: number
  tabs?: readonly LedgerTab[]
}

/** The strips of a page in their places. */
export function faceOfPage(page: number | null, looks: readonly StripLook[], isLeftHand: boolean, { out = null, rise = null, letters = [], slipPage = 0 }: Changes = {}): LedgerFace | null {
  if (page === null) return null
  const slips = looks.filter((look) => look === 'SLIP').length
  const list = listOf(looks.length - slips, slips, slipPage)
  const { start, end } = stripsOn(page, list)
  const x = isLeftHand ? -STRIP.x - STRIP.width : STRIP.x
  const sheetOf = (row: number, look: StripLook): Sheet => ({ x, y: LEDGER.height - PAGE.head - row * STRIP.step - STRIP.height, width: widthOf(look), height: STRIP.height })
  const letterOf = (index: number) => (letters[index] && index !== out ? { letter: letters[index] } : {})
  const strips = looks.slice(start, end).map((look, row) => {
    const kind = moveOf(start + row, list, rise)
    return { look, isOut: start + row === out, sheet: sheetOf(row, look), ...letterOf(start + row), ...(rise && kind ? { move: { kind, rise } } : {}) }
  })
  const leaving = leavingStrip(page, list, rise)
  const look = leaving === null ? undefined : looks[leaving]
  return { strips: rise && look && leaving !== null ? [...strips, { look, isOut: false, ...letterOf(leaving), sheet: sheetOf(0, look), move: { kind: 'OUT', rise } }] : strips }
}

/** The strips and the envelopes on a page that lies. */
export const buildLedgerFace = (face: LedgerFace): LiveForm | null => build((building) => [...patchesOf(face), ...lettersOf(face, building).paper])
/** The seals of its envelopes. */
export const buildLedgerWax = (face: LedgerFace): LiveForm | null => build((building) => lettersOf(face, building).wax)

function build(patchesFor: (building: Building) => Patch[]): LiveForm | null {
  const building = { isDone: false }
  const patches = patchesFor(building)
  if (patches.length === 0) return null
  const form = new LiveForm(patches, PAPER_FINENESS)
  building.isDone = true
  form.update()
  return form
}

/** The strips on all sides. @param low the number of the left pair of pages, and `high` of the right one: they differ while a leaf turns between them */
export function facesOfLedger(looks: readonly StripLook[], low: number, high: number, hasTwoPages: boolean, changes: Changes = {}): LedgerFaces {
  const hasTab = tabSides(low, high, hasTwoPages)
  const withTabs = (side: Side, face: LedgerFace | null) => face && { ...face, tabs: (changes.tabs ?? []).filter(({ page }) => hasTab(side, page)), isLeftHand: side === 'left' || side === 'back' }
  const { left, right, front, back } = ledgerSides(low, high, hasTwoPages)
  const onLeaf = { ...changes, rise: null }
  return {
    left: withTabs('left', faceOfPage(left, looks, true, changes)), right: withTabs('right', faceOfPage(right, looks, false, changes)),
    front: withTabs('front', faceOfPage(front, looks, false, onLeaf)), back: withTabs('back', faceOfPage(back, looks, true, onLeaf)),
  }
}

/** The strips and the envelopes on both sides of the leaf that turns. @param building is done when the leaf has its form */
export function leafOfLedger(faces: LedgerFaces, building: Building = { isDone: true }): LeafPapers {
  const [front, back] = [faces.front, faces.back].map((face) => {
    const { paper, wax } = face ? lettersOf(face, building) : { paper: [], wax: [] }
    return { paper: face ? [...patchesOf(face), ...paper] : [], wax }
  })
  return {
    front: front?.paper ?? [],
    back: back?.paper ?? [],
    seals: { front: front?.wax ?? [], back: back?.wax ?? [] },
    below: { left: heightOf(faces.left), right: heightOf(faces.right) },
  }
}

const heightOf = (face: LedgerFace | null) => (face?.strips.some(({ isOut }) => !isOut) ? Z.strip : 0)
