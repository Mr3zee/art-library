import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from 'three'
import { smooth } from '../books/pose.ts'

/** Two folds are at most this far from each other, and never farther than the lid is wide. */
const PANEL_MM = 62
const LID_AIR_MM = 4
const MOST_PANELS = 21
/** Two sheets of the folded strip. */
const LAYER_MM = 0.22
/** The paper keeps this angle at its folds, so the light shows them. */
const PLEAT = 0.045
/** A pair of folds starts before the last one is open. Its size is in parts of the time for one pair. */
const OVERLAP = 1.4

export interface StripFolds {
  /** The left edge of the strip and its width when it is out, in millimeters from the left side of the lid. */
  left: number
  width: number
  panels: number
  /** The length of a panel. */
  length: number
  /** The panel that stays in the lid. The other ones lie on it while the strip is folded. */
  fixed: number
}

/** @param lid the width of the lid */
export function foldStrip(left: number, width: number, lid: number): StripFolds {
  const most = Math.min(PANEL_MM, lid - LID_AIR_MM)
  let panels = Math.ceil(width / most)
  // Pairs of panels open to a side, so an even number stays at each side of the fixed one.
  if (panels % 2 === 0) panels++
  const length = width / panels
  let fixed = 0
  while (left + fixed * length < LID_AIR_MM / 2 - 0.01 && fixed + 2 < panels) fixed += 2
  return { left, width, panels, length, fixed }
}

/** The direction of the first panel of a pair: it lies back on the other ones at 0, and it is almost flat at 1. */
const angleAt = (open: number) => Math.PI + (PLEAT - Math.PI) * open

interface Fold { x: number; z: number }

/**
 * The folds of the strip from the left to the right. The pairs beside the bar open first.
 *
 * @param out from 0 for the folded strip to 1
 * @returns two points for each panel, because the light breaks at a fold
 */
export function foldsAt({ left, panels, length, fixed }: StripFolds, out: number): { from: Fold; to: Fold }[] {
  const start = left + fixed * length
  const result: { from: Fold; to: Fold }[] = []
  result[fixed] = { from: { x: start, z: 0 }, to: { x: start + length, z: 0 } }
  for (const side of [1, -1] as const) {
    const pairs = side === 1 ? (panels - 1 - fixed) / 2 : fixed / 2
    let at: Fold = { x: side === 1 ? start + length : start, z: 0 }
    for (let pair = 0; pair < pairs; pair++) {
      const turn = pairs - 1 - pair
      const all = pairs + OVERLAP
      const open = smooth(turn / all, (turn + 1 + OVERLAP) / all, out)
      const angle = angleAt(open)
      const [across, up] = [Math.cos(angle) * length, Math.sin(angle) * length]
      const layer = LAYER_MM * (1 - open)
      const top = { x: at.x + side * across, z: at.z + up + layer }
      // The second panel goes down as far as the first one went up. So the bar stays on its rods.
      const end = { x: top.x + side * Math.abs(across), z: at.z + 2 * layer }
      const first = fixed + side * (2 * pair + 1)
      const second = first + side
      result[first] = side === 1 ? { from: at, to: top } : { from: top, to: at }
      result[second] = side === 1 ? { from: top, to: end } : { from: end, to: top }
      at = end
    }
  }
  return result
}

/** The parts of the picture on the strip, from 0 at its upper edge to 1. */
export interface StripPart { top: number; bottom: number; from: number; to: number }

/** The paper of the strip: the head, which stays, and the rows below it. Its points change while it moves, and its memory stays the same. */
export class StripGeometry extends BufferGeometry {
  constructor() {
    super()
    const count = MOST_PANELS * 8
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
      this.setAttribute(name, new BufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage))
    }
    // The picture isn't a tile of the paper, see `hasPictures` in `solidMaterial.ts`.
    this.setAttribute('pictureRect', new BufferAttribute(new Float32Array(count * 4).map((_, index) => (index % 4 < 2 ? 0 : 1)), 4))
    this.setIndex(Array.from({ length: MOST_PANELS * 2 }, (_, index) => {
      const at = index * 4
      return [at, at + 1, at + 2, at, at + 2, at + 3]
    }).flat())
  }

  /** @param parts the two parts. Their heights are in millimeters from the hinge, down. @param z the depth of the paper @returns the left and the right end */
  lay(folds: StripFolds, out: number, parts: readonly StripPart[], z: number): { left: number; right: number } {
    const { position, normal, uv } = this.attributes as Record<'position' | 'normal' | 'uv', BufferAttribute>
    const panels = foldsAt(folds, out)
    let at = 0
    panels.forEach(({ from, to }, index) => {
      const [across, up] = [to.x - from.x, to.z - from.z]
      const long = Math.hypot(across, up) || 1
      for (const part of parts) {
        for (const [point, share, height, v] of [[from, 0, part.bottom, part.to], [to, 1, part.bottom, part.to], [to, 1, part.top, part.from], [from, 0, part.top, part.from]] as const) {
          position.setXYZ(at, point.x, -height, z + point.z)
          normal.setXYZ(at, -up / long, 0, across / long)
          uv.setXY(at, (index + share) / folds.panels, 1 - v)
          at++
        }
      }
    })
    this.setDrawRange(0, panels.length * parts.length * 6)
    for (const each of [position, normal, uv]) each.needsUpdate = true
    return { left: panels[0]?.from.x ?? 0, right: panels.at(-1)?.to.x ?? 0 }
  }
}
