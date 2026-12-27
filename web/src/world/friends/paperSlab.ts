import type { BufferGeometry } from 'three'
import { BLOCK, PAPER_FINENESS } from '../objects/bookForms.ts'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'
import { BOOK, placeTab, TAB } from './bookPlan.ts'

export interface Sheet {
  x: number
  y: number
  width: number
  height: number
}

/** The width of the light line along a cut edge. */
export const CHAMFER = 0.16

/** The brightness of a thumb tab. Two neighbors are a little different. */
export const tintOfTab = (index: number) => 1.05 - 0.015 * (index % 2)

export const range = (from: number, to: number, most: number) => {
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
export function slab({ x, y, width, height, z, depth, tint, round = [0, 0], cut, dark }: Slab): Patch[] {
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
    columns: 2, rows: 3, out: [out, 0, 0.5],
    // Its first row is on the face, so there is no gap between them.
    at: (column, row, spot) => { Object.assign(spot, { x: at - (row === 0 ? out * 0.01 : 0), y: column === 0 ? bottom(at) : top(at), z: row === 0 ? high : row === 1 ? high - CHAMFER * 0.5 : z, tint: bright(at) * ([1, 0.92, 0.72] as const)[row as 0] }) },
  })
  return [
    { columns: places.length, rows: 2, out: [0, 0, 1], at: (column, row, spot) => {
      const at = places[column] ?? x
      Object.assign(spot, { x: at, y: row === 0 ? bottom(at) + CHAMFER : top(at) - CHAMFER, z: high, tint: bright(at) })
    } },
    edge(true), edge(false), end(x, -1), end(right, 1),
  ]
}

/** One step of the stair of tabs in the shut book. */
const SHUT_TABS = 13

/** The tabs at the fore edge of the shut book: each leaf is below the one before it, so they make a stair. The boards hide their corners, so these are not round. The back of the pages is the plane z = 0. */
export function buildShutTabs(): BufferGeometry {
  const steps = Array.from({ length: SHUT_TABS }, (_, index) => {
    const { top, height } = placeTab(index, SHUT_TABS, BOOK.height)
    return slab({ x: BOOK.width - 2, y: BOOK.height * (1 - top - height), width: TAB.out + 2, height: BOOK.height * height, z: BLOCK * (1 - (index + 1) / (SHUT_TABS + 1)), depth: 0.26, tint: tintOfTab(index) })
  })
  return new LiveForm(steps.flat(), PAPER_FINENESS).geometry
}
