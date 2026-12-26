import type { BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { hash } from '../../design/noise.ts'
import { BOOK } from '../friends/bookPlan.ts'
import { LiveForm, type Patch } from './LiveForm.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The pages of the book between its boards. */
export const BLOCK = BOOK.thickness - 2 * BOOK.board
/** The words and the cards begin beside the curve of the page at the fold. */
export const GUTTER = 5
/** Bookcloth has finer threads than the linen on the large books. */
const THREADS = 1.8
/** The cloth between a board and the spine lies in a groove, so the board can turn. */
const JOINT = { width: 2.6, depth: 0.7, cloth: 0.45 }
/** How far the round spine comes out of the boards, for the handles of its curve. */
const BULGE = 1.55
const SPINE = { joint: 6, arc: 10 }
/** One visible edge has a few pages. */
const LAYER = BLOCK / 26
/** The pages at the back come further out at the fore edge of an open book. A shut book has a hollow there. */
const FORE = { fan: 0.7, hollow: 0.5 }

const { width, height, board, over } = BOOK

/** The curve of a page at the fold: 1 in the fold and 0 where the page is flat. @param s millimeters from the fold */
export const curveAt = (s: number) => (s >= GUTTER ? 0 : 1 - Math.sqrt(1 - (1 - s / GUTTER) ** 2))
/**
 * How deep both pages go into the fold, where they meet. At the first and at the last pages, the paper goes over the joint of a board, and it
 * stays in front of the cloth there.
 */
export const foldDepth = (left: number, right: number, opened: number) => opened * Math.min(2.4, Math.min(left, right) + BOOK.board - 0.9)
/**
 * Less light comes into the fold. The light on the pages in the hand is even, so their color has it. The page is darker than its material, because
 * near the lamp a paper that is brighter would lose its shadows.
 */
export const pageTint = (s: number, opened: number) => 1 - opened * (0.46 * Math.exp(-s / 1.6) + 0.04 * Math.exp(-s / 8))

/** A board in its cloth. */
function buildBoard(z: number, seed: number): BufferGeometry {
  const cloth = new SolidBuilder()
  cloth.block({ x: JOINT.width - 0.4, y: -over, z, width: width + over - JOINT.width + 0.4, height: height + 2 * over, depth: board, bevel: 0.55, grain: 'y', seed, crown: 0.05 })
  const geometry = cloth.build()
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * THREADS, uv.getY(index) * THREADS)
  return geometry
}

/** Both boards: the back one lies on z = 0, and the inner side of the front one is z = 0 in the cover. */
export const buildBoards = () => ({ back: buildBoard(0, 11), front: buildBoard(0, 12) })

/** The cloth from board to board: the two joints and the round spine. */
export class Spine {
  private readonly form: LiveForm
  /** The points of the outer side from the back board to the front one, and how the cloth lies inside of them. */
  private readonly line = Array.from({ length: 2 * SPINE.joint + SPINE.arc + 1 }, () => ({ x: 0, z: 0, inX: 0, inZ: 0 }))
  private place = { plane: board + BLOCK, left: 0, turn: 0 }

  constructor() {
    this.trace()
    const { line } = this
    const [low, high] = [-over, height + over]
    const spot = (column: number, inside: number) => {
      const { x = 0, z = 0, inX = 0, inZ = 0 } = line[column] ?? {}
      return { x: x + inX * inside, z: z + inZ * inside }
    }
    const side = (inside: number, out: number): Patch => ({ columns: line.length, rows: 2, out: [out, 0, 0], at: (column, row, to) => { Object.assign(to, spot(column, inside), { y: row === 0 ? low : high, tint: inside > 0 ? 0.6 : 1 }) } })
    const cap = (y: number, out: number): Patch => ({ columns: line.length, rows: 2, out: [0, out, 0], at: (column, row, to) => { Object.assign(to, spot(column, row * JOINT.cloth), { y }) } })
    this.form = new LiveForm([side(0, -1), side(JOINT.cloth, 1), cap(low, -1), cap(high, 1)], THREADS)
  }

  get geometry() {
    return this.form.geometry
  }

  /**
   * @param plane the axis of the front board
   * @param left the pages between this axis and the front board
   * @param turn the angle of the front board
   */
  set(plane: number, left: number, turn: number) {
    const { place } = this
    if (place.plane === plane && place.left === left && place.turn === turn) return
    this.place = { plane, left, turn }
    this.trace()
    this.form.update()
  }

  private trace() {
    const { place: { plane, left, turn }, line } = this
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const front = (x: number, z: number) => ({ x: x * cos - z * sin, z: plane + x * sin + z * cos })
    const groove = (x: number) => 0.12 + JOINT.depth * Math.sin((Math.PI * x) / JOINT.width)
    const top = left + board
    const [from, to] = [{ x: 0, z: groove(0) }, front(0, top - groove(0))]
    const last = line.length - 1
    line.forEach((point, index) => {
      const fromBack = index / SPINE.joint
      const fromFront = (last - index) / SPINE.joint
      if (fromBack < 1) {
        const x = JOINT.width * (1 - fromBack)
        Object.assign(point, { x, z: groove(x) })
      } else if (fromFront < 1) {
        const x = JOINT.width * (1 - fromFront)
        Object.assign(point, front(x, top - groove(x)))
      } else {
        const t = (index - SPINE.joint) / SPINE.arc
        const [a, b, c, d] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t ** 2 * (1 - t), t ** 3]
        point.x = a * from.x + b * (from.x - BULGE) + c * (to.x - BULGE * cos) + d * to.x
        point.z = a * from.z + b * from.z + c * (to.z - BULGE * sin) + d * to.z
      }
    })
    line.forEach((point, index) => {
      const [before, after] = [line[Math.max(0, index - 1)] ?? point, line[Math.min(last, index + 1)] ?? point]
      const [dx, dz] = [after.x - before.x, after.z - before.z]
      const length = Math.hypot(dx, dz) || 1
      point.inX = dz / length
      point.inZ = -dx / length
    })
  }

  dispose() {
    this.form.dispose()
  }
}

/** The cloth of the shut book in one geometry. */
export function buildShut(): BufferGeometry {
  const { back, front } = buildBoards()
  const spine = new Spine()
  const parts = [back, front.translate(0, 0, board + BLOCK), spine.geometry]
  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}

/** The places over the page, from the fold to the fore edge. They are close at the fold, where the page bends. */
const ACROSS = [0, 0.25, 0.7, 1.3, 2.1, 3.1, GUTTER, 8, ...Array.from({ length: 13 }, (_, index) => 12 + index * 4), 61.4, width]
const LAYERS = Math.ceil(BLOCK / LAYER) + 1
/** A few pages together are a little lighter or darker, and some edges are in the shadow of the next one. */
const layerTint = (layer: number) => (layer % 6 === 5 ? 0.66 : 0.8 + 0.2 * hash(layer, 3, 41))

/** The pages at one side of the book. They have the thickness of their number, and their edges never stretch. */
export class PageStack {
  private readonly form: LiveForm
  private pages = 1
  private opened = 0
  private depth = 0

  /** @param isLeft the pages lie on the cover: z = 0 is the page that the reader sees, and the pages go to +z. At the right, they start at z = 0 on the back board. */
  constructor(isLeft: boolean) {
    /** @param up the height in the pages. The lowest ones are at the board. */
    const place = (s: number, up: number) => {
      const { pages, depth } = this
      const deep = pages - Math.min(pages, up)
      const drop = depth * curveAt(s)
      const below = drop + deep * Math.max(0, 1 - drop / pages)
      return isLeft ? below : pages - below
    }
    const edgeOf = (up: number) => {
      const share = 1 - Math.min(this.pages, up) / this.pages
      return width - (1 - this.opened) * FORE.hollow * Math.sin(Math.PI * share) + this.opened * FORE.fan * Math.min(1, this.pages / 3) * share
    }
    const upOf = (row: number) => ((row >> 1) + (row % 2)) * LAYER
    const front = isLeft ? -1 : 1
    const end = (y: number, out: number): Patch => {
      const places = ACROSS.filter((s, index) => s <= GUTTER || index === ACROSS.length - 1)
      return {
        columns: places.length, rows: 2 * LAYERS, isStepped: true, out: [0, out, 0],
        at: (column, row, spot) => {
          const up = upOf(row)
          const s = places[column] ?? 0
          Object.assign(spot, { x: s === width ? edgeOf(up) : s, y, z: place(s, up), tint: layerTint(row >> 1) * (0.55 + 0.45 * Math.min(1, s / 2)) })
        },
      }
    }
    this.form = new LiveForm([
      { columns: ACROSS.length, rows: 2, out: [0, 0, front], at: (column, row, spot) => {
        const s = ACROSS[column] ?? 0
        Object.assign(spot, { x: s, y: row * height, z: place(s, BLOCK * 2), tint: pageTint(s, this.opened) })
      } },
      { columns: 2, rows: 2 * LAYERS, isStepped: true, out: [1, 0, 0], at: (column, row, spot) => {
        const up = upOf(row)
        Object.assign(spot, { x: edgeOf(up), y: column * height, z: place(width, up), tint: layerTint(row >> 1) })
      } },
      end(0, -1),
      end(height, 1),
    ])
  }

  get geometry() {
    return this.form.geometry
  }

  /**
   * @param depth see `foldDepth`
   * @param light how much light comes to a page beside the leaf that turns, by the distance from the fold
   */
  set(pages: number, opened: number, depth: number, light: ((s: number) => number) | null) {
    if (this.pages !== pages || this.opened !== opened || this.depth !== depth) {
      Object.assign(this, { pages, opened, depth })
      this.form.update()
    }
    this.form.dim(light)
  }

  dispose() {
    this.form.dispose()
  }
}

/** The end of the ribbon between the pages. It hangs out below them, and it is cut to a swallowtail. Its length on the page is hidden. */
export function buildRibbon({ x, width: wide, height: long }: { x: number; width: number; height: number }): BufferGeometry {
  const rows = 9
  const silk = (z: number, out: number): Patch => ({
    columns: 5, rows, out: [0, 0, out],
    at: (column, row, spot) => {
      const [across, down] = [column / 4, row / (rows - 1)]
      const tail = row === rows - 1 ? 1.3 * (1 - Math.abs(2 * across - 1)) : 0
      Object.assign(spot, { x: x + across * wide + 0.35 * Math.sin(down * 2.6), y: 3 - down * (long + 3) + tail, z: z + 0.5 * Math.sin(down * 4.2) - 0.8 * down ** 2 + 0.12 * Math.sin(across * Math.PI), tint: (0.82 + 0.26 * Math.sin(down * 4.2 + 1.2)) * (column === 0 || column === 4 ? 0.8 : 1) })
    },
  })
  return new LiveForm([silk(0.1, 1), silk(-0.1, -1)], 5).geometry
}

/**
 * The label on the cover: a sheet with a cut edge, and the two printed lines of its frame. The picture with the word lies in it.
 * The middle of the upper edge of the picture is the origin.
 */
export function buildLabel({ width: wide, height: high }: { width: number; height: number }): BufferGeometry {
  /** A frame around the picture. */
  const ring = (from: number, to: number, z: readonly [number, number], tints: readonly [number, number], isEdge = false): Patch => ({
    columns: 5, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => {
      const [sideX = 1, sideY = 1] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][column % 4] ?? []
      const away = ([from, to] as const)[row as 0]
      // The light comes from above, so the lower edge of the sheet is darker.
      Object.assign(spot, { x: sideX * (wide / 2 + away), y: -high / 2 + sideY * (high / 2 + away), z: z[row as 0], tint: tints[row as 0] * (isEdge && row === 1 ? (sideY > 0 ? 1.1 : 0.7) : 1) })
    },
  })
  const flat = -0.02
  return new LiveForm([
    ring(-0.4, 1.3, [flat, flat], [1, 1]),
    ring(1.3, 1.5, [flat, -0.12], [1, 1], true),
    ring(1.5, 1.5001, [-0.12, -0.34], [0.8, 0.6], true),
    ring(0.02, 0.2, [flat + 0.01, flat + 0.01], [0.2, 0.2]),
    ring(0.5, 1, [flat + 0.01, flat + 0.01], [0.17, 0.17]),
  ]).geometry
}
