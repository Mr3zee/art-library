import { pagesOfSpread } from '../../friends/addressPages.ts'
import type { Side } from '../../friends/bookPlan.ts'
import { shade } from '../../friends/paperShade.ts'
import { slab, type Sheet } from '../../friends/paperSlab.ts'
import type { LeafPapers } from '../../friends/TurningLeaf.ts'
import { smooth } from '../../books/pose.ts'
import { GUTTER, pageTint, PAPER_FINENESS } from '../../objects/bookForms.ts'
import { LiveForm, type Patch } from '../../objects/LiveForm.ts'
import { LEDGER, PAGE, placeStrip, SLIP, STRIP, stripsOn } from '../ledgerPlan.ts'

/** How the strip of a reader looks: white, on its gray side, or glued to the page. `SLIP` is the shorter one of an open invite. */
export type StripLook = 'WHITE' | 'GRAY' | 'GLUED' | 'SLIP'

export const widthOf = (look: StripLook): number => (look === 'SLIP' ? SLIP.width : STRIP.width)

/** The strips on one side of a page, in millimeters from the fold and from the lower edge of the page. A strip that the reader took out left its slits. */
export interface LedgerFace {
  strips: readonly { sheet: Sheet; look: StripLook; isOut: boolean; move?: StripMove }[]
}

/** The strips after a deleted one move up by one place. `from` is the place that is free, and `value` goes from 0 to 1. */
export interface Rise {
  from: number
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

function patchesOf({ strips }: LedgerFace): Patch[] {
  const ground = (x: number) => pageTint(Math.max(GUTTER, Math.abs(x)), 1)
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
export const moveOf = (index: number, rise: Rise | null): 'UP' | 'IN' | null => (!rise || index < rise.from ? null : index % PAGE.strips === PAGE.strips - 1 ? 'IN' : 'UP')

/** The strip that goes from the top of this page to the page before, as its new place in the list. */
export const leavingStrip = (page: number, readers: number, rise: Rise | null): number | null => {
  const index = page * PAGE.strips - 1
  return rise && index >= rise.from && index < readers ? index : null
}

/** The strips of a page in their places. @param out the place in the list of the reader whose strip is out of its slits */
export function faceOfPage(page: number | null, looks: readonly StripLook[], isLeftHand: boolean, out: number | null = null, rise: Rise | null = null): LedgerFace | null {
  if (page === null) return null
  const { start, end } = stripsOn(page, looks.length)
  const x = isLeftHand ? -STRIP.x - STRIP.width : STRIP.x
  const sheetOf = (index: number, look: StripLook): Sheet => ({ x, y: LEDGER.height - placeStrip(index).top - STRIP.height, width: widthOf(look), height: STRIP.height })
  const strips = looks.slice(start, end).map((look, row) => {
    const kind = moveOf(start + row, rise)
    return { look, isOut: start + row === out, sheet: sheetOf(start + row, look), ...(rise && kind ? { move: { kind, rise } } : {}) }
  })
  const leaving = leavingStrip(page, looks.length, rise)
  const look = leaving === null ? undefined : looks[leaving]
  return { strips: rise && look ? [...strips, { look, isOut: false, sheet: sheetOf(page * PAGE.strips, look), move: { kind: 'OUT', rise } }] : strips }
}

/** The strips on a page that lies. */
export const buildLedgerFace = (face: LedgerFace): LiveForm | null => (face.strips.length === 0 ? null : new LiveForm(patchesOf(face), PAPER_FINENESS))

/** The strips on all sides. @param low the number of the left pair of pages, and `high` of the right one: they differ while a leaf turns between them */
export function facesOfLedger(looks: readonly StripLook[], low: number, high: number, hasTwoPages: boolean, out: number | null = null, rise: Rise | null = null): LedgerFaces {
  const { left, right, front, back } = ledgerSides(low, high, hasTwoPages)
  return { left: faceOfPage(left, looks, true, out, rise), right: faceOfPage(right, looks, false, out, rise), front: faceOfPage(front, looks, false, out), back: faceOfPage(back, looks, true, out) }
}

/** The strips on both sides of the leaf that turns. */
export const leafOfLedger = (faces: LedgerFaces): LeafPapers => ({
  front: faces.front ? patchesOf(faces.front) : [],
  back: faces.back ? patchesOf(faces.back) : [],
  below: { left: heightOf(faces.left), right: heightOf(faces.right) },
})

const heightOf = (face: LedgerFace | null) => (face?.strips.some(({ isOut }) => !isOut) ? Z.strip : 0)
