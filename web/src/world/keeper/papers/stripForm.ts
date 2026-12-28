import type { HalfPlace } from '../../friends/tornFall.ts'
import { smooth } from '../../books/pose.ts'
import type { Patch, Spot } from '../../objects/LiveForm.ts'
import { tearLine } from '../../papers/tearLine.ts'
import { SLIP, STRIP } from '../ledgerPlan.ts'

/** A strip is a long sheet that is folded into panels of the same height. In its slits, only the first panel is visible. */
export interface SheetSize {
  width: number
  height: number
  panels: number
}

const sheetOf = (width: number, panels: number): SheetSize => ({ width, height: STRIP.height * panels, panels })
/** The strip of a reader, and the slip of an open invite, which has less to say. In a narrow window, the slip needs its last panel for the words. */
export const READER_SHEET = sheetOf(STRIP.width, 5)
export const INVITE_SHEET = sheetOf(SLIP.width, 4)

/** How a strip in the hand is now. All parts are from 0 to 1. */
export interface StripPose {
  /** From folded to flat. */
  open: number
  /** The right lower corner rolls up and shows the other side of the paper. */
  lift: number
  /** The first tear at the upper edge. */
  notch: number
  /** The halves of a torn strip on their way down. */
  fall: Record<'left' | 'right', HalfPlace> | null
}

/** The roll of the lifted corner in millimeters. `reach` is from the corner to the line where the paper leaves the plane. */
const ROLL = { reach: 15, radius: 2.8 }
/** The first tear in millimeters. */
export const NOTCH = { depth: 10, wide: 1.5, soft: 14 }
/** The panels lie so far apart when they are folded. */
const LAYER = 0.25
/** Each panel starts to unfold before the one above it is flat. */
const NEXT = { after: 0.2, takes: 0.4 }

/** The time until the last fold is open, as a part of the time of five panels. */
export const unfoldingTime = (panels: number): number => (panels - 2) * NEXT.after + NEXT.takes

/** How far a fold is open, from 0 to 1. @param fold 1 is between the first two panels */
const foldShare = (fold: number, open: number, panels: number) => smooth((fold - 1) * NEXT.after, (fold - 1) * NEXT.after + NEXT.takes, open * unfoldingTime(panels))

export interface PanelPlace {
  y: number
  z: number
  /** From 0 for a panel that looks at the reader to a half turn for one that looks away, in radians. */
  angle: number
}

/** The upper edges of the panels. The middle of the first panel is the origin. One fold goes back and the next one goes to the front, as in a letter. */
export function placePanels(open: number, count: number): PanelPlace[] {
  const places: PanelPlace[] = [{ y: STRIP.height / 2, z: 0, angle: 0 }]
  for (let fold = 1; fold < count; fold++) {
    const { y, z, angle } = places[fold - 1] ?? { y: 0, z: 0, angle: 0 }
    const side = fold % 2 === 1 ? 1 : -1
    const closed = Math.PI * (1 - foldShare(fold, open, count))
    const apart = (side * LAYER * (1 - Math.cos(closed))) / 2
    places.push({
      y: y - Math.cos(angle) * STRIP.height + Math.sin(angle) * apart,
      z: z - Math.sin(angle) * STRIP.height - Math.cos(angle) * apart,
      angle: angle + side * closed,
    })
  }
  return places
}

/** The panels that lie flat already, from the upper one. */
export const flatPanels = (open: number, count: number): number => 1 + Array.from({ length: count - 1 }, (_, index) => foldShare(index + 1, open, count)).filter((share) => share === 1).length

/** The place of a point of the flat sheet. @param down from the upper edge */
export function placeOnSheet(x: number, down: number, half: 'left' | 'right', pose: StripPose, panels: readonly PanelPlace[], size: SheetSize, spot: Spot) {
  const index = Math.min(size.panels - 1, Math.floor(down / STRIP.height))
  const { y, z, angle } = panels[index] ?? { y: 0, z: 0, angle: 0 }
  const inside = down - index * STRIP.height
  spot.x = x - size.width / 2
  spot.y = y - Math.cos(angle) * inside
  spot.z = z - Math.sin(angle) * inside
  if (pose.lift > 0) roll(spot, size.width - x, size.height - down, ROLL.reach * pose.lift)
  if (pose.notch > 0 && down < NOTCH.depth) spot.x += (half === 'left' ? -1 : 1) * pose.notch * NOTCH.wide * (1 - down / NOTCH.depth) * (1 - smooth(0, NOTCH.soft, Math.abs(x - size.width / 2)))
  if (pose.fall) {
    const { x: aside, y: sunk, angle: turn } = pose.fall[half]
    const middle = (STRIP.height - size.height) / 2
    const [dx, dy, cos, sin] = [spot.x, spot.y - middle, Math.cos(turn), Math.sin(turn)]
    spot.x = dx * cos + dy * sin + aside
    spot.y = middle - dx * sin + dy * cos - sunk
  }
}

/** Rolls the corner to the front, around a line across it. The paper keeps its length. */
function roll(spot: Spot, fromRight: number, fromBelow: number, reach: number) {
  const beyond = reach - (fromRight + fromBelow) / Math.SQRT2
  if (beyond <= 0) return
  const { radius } = ROLL
  const half = Math.PI * radius
  const turn = Math.min(beyond, half) / radius
  const out = radius * Math.sin(turn) - Math.max(0, beyond - half)
  spot.x += (out - beyond) / Math.SQRT2
  spot.y -= (out - beyond) / Math.SQRT2
  spot.z += radius * (1 - Math.cos(turn))
}

/** The points of a side: closer together where the paper bends. */
const COLUMNS = { left: 10, right: 8, corner: 24 }
const ROWS = { plain: 6, corner: 19 }
/** The fibers at the torn edge are under the other half until it is away. */
const FIBERS = { wide: 1.2, under: 0.25, z: -0.05, tint: 1.3 }
/** The cut edge: the light comes from above. A fold is a fine line. */
const EDGE = { size: 0.3, top: 1.06, bottom: 0.76, fold: 0.93 }

/** The torn edge at a place, in millimeters from the left end. The words of the halves take the same line. */
export function tearAt(seed: number, down: number, { width, height }: SheetSize): number {
  const line = tearLine(seed)
  const at = Math.max(0, Math.min(line.length - 1, (down / height) * (line.length - 1)))
  const [from, to] = [line[Math.floor(at)], line[Math.ceil(at)]]
  return width * ((from?.x ?? 0.5) + ((to?.x ?? 0.5) - (from?.x ?? 0.5)) * (at % 1))
}

/** The brightness of the two sides of the paper. */
export interface StripTint {
  front: number
  back: number
}

/** Both halves of the sheet with both of its sides. `pose` and `tint` can change, and `LiveForm.update` reads them again. */
export function patchesOfStrip(seed: number, size: SheetSize, now: { pose: StripPose; tint: StripTint; panels: readonly PanelPlace[] }): Patch[] {
  return (['left', 'right'] as const).flatMap((half) => Array.from({ length: size.panels }, (_, panel) => panel).flatMap((panel): Patch[] => {
    // Both halves have the same rows, or the line between them has gaps.
    const steps = panel >= size.panels - 2 ? ROWS.corner : ROWS.plain
    const top = panel * STRIP.height
    const rows = [0, EDGE.size, ...Array.from({ length: steps - 1 }, (_, index) => ((index + 1) / steps) * STRIP.height), STRIP.height - EDGE.size, STRIP.height]
    const bend = size.width - COLUMNS.corner
    const xs = (tear: number) => half === 'left'
      ? Array.from({ length: COLUMNS.left + 1 }, (_, index) => (index / COLUMNS.left) * tear)
      : [...Array.from({ length: COLUMNS.right }, (_, index) => tear + (index / COLUMNS.right) * (bend - tear)), ...Array.from({ length: COLUMNS.corner + 1 }, (_, index) => bend + index)]
    const lines = rows.map((row) => xs(tearAt(seed, top + row, size)))
    const shadeOf = (row: number) => (row === 0 ? (panel === 0 ? EDGE.top : EDGE.fold) : row === rows.length - 1 ? (panel === size.panels - 1 ? EDGE.bottom : EDGE.fold) : 1)
    /** The panel of a point on a fold is the one of this patch. */
    const downAt = (row: number) => Math.min(top + (rows[row] ?? 0), top + STRIP.height - 1e-6)
    const side = (isBack: boolean): Patch => ({
      columns: lines[0]?.length ?? 0, rows: rows.length, out: [0, 0, isBack ? -1 : 1],
      at: (column, row, spot) => {
        placeOnSheet(lines[row]?.[column] ?? 0, downAt(row), half, now.pose, now.panels, size, spot)
        spot.tint = (isBack ? now.tint.back : now.tint.front) * shadeOf(row)
      },
    })
    const sign = half === 'left' ? 1 : -1
    const fibers: Patch = {
      columns: 2, rows: rows.length, out: [0, 0, 1],
      at: (column, row, spot) => {
        const tear = tearAt(seed, top + (rows[row] ?? 0), size)
        const isTorn = now.pose.fall !== null || (now.pose.notch > 0 && downAt(row) < NOTCH.depth)
        const wide = isTorn ? FIBERS.wide * (0.35 + 0.65 * Math.abs(Math.sin(row * 12.9898 + panel * 78.233 + seed))) : 0
        placeOnSheet(tear + sign * (column === 0 ? -FIBERS.under : wide), downAt(row), half, now.pose, now.panels, size, spot)
        spot.z += FIBERS.z
        spot.tint = FIBERS.tint
      },
    }
    return [side(false), side(true), fibers]
  }))
}
