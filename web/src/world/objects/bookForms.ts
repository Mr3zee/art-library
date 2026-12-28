import { Box3, Vector3, type BufferAttribute, type BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { smooth } from '../books/pose.ts'
import { BOOK, COVER_WIDTH } from '../friends/bookPlan.ts'
import { joinGeometries } from './joinGeometries.ts'
import { LiveForm, type Patch } from './LiveForm.ts'
import { shadowBox } from './plainShadow.ts'
import { GRAIN_TILE } from './SolidBuilder.ts'

/** The pattern of the paper of the pages is so much smaller than on a wall or a box. By night, a large pattern looks like stains. */
export const PAPER_FINENESS = 2.4

/** The size of a bound book in millimeters. `board` is the thickness of a board, and `over` is how far the boards go over the pages above and below. */
export interface BookSize {
  width: number
  height: number
  thickness: number
  board: number
  over: number
  /** The width of a board, from the fold. */
  coverWidth: number
  /** The title sheet on the front board. The cloth has its shadow. */
  label: TitleSheet
}
/** A sheet with a printed frame and a title. `x` is its middle, and `top` is from the upper edge of the pages. */
export interface TitleSheet {
  width: number
  height: number
  top: number
  x: number
  /** The sheet and its paste are so thick. */
  thick: number
  /** The frame around the picture. */
  frame: number
}

/** The thickness of the pages between the boards. */
export const blockOf = ({ thickness, board }: BookSize) => thickness - 2 * board
/** The words and the cards begin beside the curve of the page at the fold. */
export const GUTTER = 5
/** Bookcloth has finer threads than the linen on the large books. */
const THREADS = 2.3
/** The cloth between a board and the spine lies in a groove, so the board can turn. */
const JOINT = { width: 2.6, depth: 0.7, cloth: 0.45 }
/** How far the round spine comes out of the boards, for the handles of its curve. */
const BULGE = 1.55
const SPINE = { joint: 6, arc: 10 }
/** The page is darker than the cards on it. */
const PAGE = 0.9
/** The wall of the fold looks aside, and there it would have only the cold light of the window. So it keeps this part of its own direction. */
const AT_FOLD = 0.25
/** The pages at the back come further out at the fore edge of an open book. A shut book has a hollow there. */
const FORE = { fan: 0.7, hollow: 0.5 }

/** The curve of a page at the fold: 1 in the fold and 0 where the page is flat. @param s millimeters from the fold */
export const curveAt = (s: number) => (s >= GUTTER ? 0 : 1 - Math.sqrt(1 - (1 - s / GUTTER) ** 2))
/**
 * How deep both pages go into the fold, where they meet. At the first and at the last pages, the paper goes over the joint of a board, and it
 * stays in front of the cloth there.
 */
export const foldDepth = ({ board }: BookSize, left: number, right: number, opened: number) => opened * Math.min(2.4, Math.min(left, right) + board - 0.9)
/**
 * Less light comes into the fold. The light on the pages in the hand is even, so their color has it. The page is darker than its material, because
 * near the lamp a paper that is brighter would lose its shadows.
 */
export const pageTint = (s: number, opened: number) => PAGE - opened * (0.4 * Math.exp(-s / 1.6) + 0.04 * Math.exp(-s / 8))

/** The middle of the front board, between the joint and the fore edge. */
export const middleOfBoard = (coverWidth: number) => (JOINT.width + coverWidth) / 2
/** The label on the cover of the address book. */
export const LABEL: TitleSheet = { width: 54, height: 21, top: 14, x: middleOfBoard(COVER_WIDTH), thick: 0.5, frame: 1.5 }
export const ADDRESS_BOOK: BookSize = { ...BOOK, coverWidth: COVER_WIDTH, label: LABEL }
export const BLOCK = blockOf(ADDRESS_BOOK)
/** One visible edge is a sheet or two. */
const LAYER = BLOCK / 44
/** The edge of a board. The cloth goes around it in a soft curve, and hands made the two corners at the fore edge round. */
const EDGE = { bevel: 0.6, round: 3.4, corner: 10 }
/** The outer side of the edge, from the front of the board to its back: how far it is inside of the outline, and its place in the depth. */
const RIM = [[1, 1], [0.62, 0.86], [0.29, 0.62], [0.08, 0.32], [0, 0]].map(([inside = 0, high = 0]) => ({ inside: inside * EDGE.bevel, high: high * EDGE.bevel }))

/** The shadow of the label on the cloth. The light comes from above, so it is longer below the label. */
function belowLabel({ height, label }: BookSize, x: number, y: number): number {
  const half = label.width / 2 + label.frame
  const [upper, lower] = [height - label.top + label.frame, height - label.top - label.height - label.frame]
  const aside = Math.max(0, Math.abs(x - label.x) - half) / 1.1
  const away = y < lower ? (lower - y) / 2 : Math.max(0, y - upper) / 0.5
  return 1 - 0.5 * (1 - smooth(0, 1, Math.hypot(aside, away)))
}

/** A board in its cloth. Its inner corners are at the joint, where the cloth of the spine begins. */
function buildBoard(size: BookSize, z: number, hasLabel: boolean, hasInside: boolean): BufferGeometry {
  const { height, board, over, coverWidth, label } = size
  const { bevel, round, corner } = EDGE
  const [left, right, low, high] = [JOINT.width - 0.4, coverWidth, -over, height + over]
  const turns = Array.from({ length: corner + 1 }, (_, step) => ((step / corner) * Math.PI) / 2)
  const inner = round - bevel
  const near = (at: number, steps: readonly number[]) => (hasLabel ? steps.map((step) => at + step) : [])
  const half = label.width / 2 + label.frame
  const xs = [left, ...near(label.x - half, [-1.1, -0.7, -0.35, 0]), ...near(label.x + half, [0, 0.35, 0.7, 1.1]), ...turns.map((turn) => right - round + inner * Math.sin(turn))].sort((a, b) => a - b)
  const [labelTop, labelEnd] = [height - label.top + label.frame, height - label.top - label.height - label.frame]
  const ys = [low + bevel, ...near(labelEnd, [-2, -1.4, -0.9, -0.45, 0]), ...near(labelTop, [0, 0.25, 0.5]), high - bevel].sort((a, b) => a - b)
  /** How much the round corners take away from the lower and from the upper end. */
  const less = (x: number) => inner - Math.sqrt(Math.max(0, inner ** 2 - Math.max(0, x - right + round) ** 2))
  const face = (isOuter: boolean): Patch => ({
    columns: xs.length, rows: ys.length, out: [0, 0, isOuter ? 1 : -1],
    at: (column, row, spot) => {
      const x = xs[column] ?? left
      const y = Math.max(low + bevel + less(x), Math.min(high - bevel - less(x), ys[row] ?? low))
      Object.assign(spot, { x, y, z: z + (isOuter ? board : 0), tint: hasLabel && isOuter ? belowLabel(size, x, y) : 1 })
    },
  })
  // From the lower end of the joint around the fore edge to its upper end.
  const outline = [
    { x: left, y: low, outX: 0, outY: -1 },
    ...turns.map((turn) => ({ x: right - round + round * Math.sin(turn), y: low + round - round * Math.cos(turn), outX: Math.sin(turn), outY: -Math.cos(turn) })),
    ...turns.map((turn) => ({ x: right - round + round * Math.cos(turn), y: high - round + round * Math.sin(turn), outX: Math.cos(turn), outY: Math.sin(turn) })),
    { x: left, y: high, outX: 0, outY: 1 },
  ]
  const rows = [...RIM.map(({ inside, high: up }) => ({ inside, z: board - bevel + up })), ...[...RIM].reverse().map(({ inside, high: up }) => ({ inside, z: bevel - up }))]
  const rim: Patch = {
    columns: outline.length, rows: rows.length, out: [1, 0, 0],
    at: (column, row, spot) => {
      const { x = 0, y = 0, outX = 0, outY = 0 } = outline[column] ?? {}
      const { inside = 0, z: deep = 0 } = rows[row] ?? {}
      // Hands polish the edge, so its threads are a little lighter there.
      Object.assign(spot, { x: x - outX * inside, y: y - outY * inside, z: z + deep, tint: 1.1 - 0.1 * (inside / bevel) })
    },
  }
  const { geometry } = new LiveForm([face(true), ...(hasInside ? [face(false)] : []), rim])
  // One piece of cloth goes over the whole board, so the threads are straight everywhere.
  const [uv, position] = [geometry.getAttribute('uv'), geometry.getAttribute('position')]
  const flat = (hasInside ? 2 : 1) * xs.length * ys.length
  for (let index = 0; index < uv.count; index++) {
    // Around an edge, the cloth goes on straight: the way through the thickness counts only across this edge.
    const { outX, outY } = index < flat ? { outX: 0, outY: 0 } : (outline[(index - flat) % outline.length] ?? { outX: 0, outY: 0 })
    const deep = position.getZ(index) - z
    uv.setXY(index, ((position.getY(index) + deep * outY) / GRAIN_TILE.length) * THREADS, ((position.getX(index) + deep * outX) / GRAIN_TILE.width) * THREADS)
  }
  return geometry
}

/** Both boards: the back one lies on z = 0, and the inner side of the front one is z = 0 in the cover. In a shut book, nobody sees the inner side of the front one. */
export const buildBoards = (size: BookSize, isShut = false) => ({ back: buildBoard(size, 0, false, true), front: buildBoard(size, 0, true, !isShut) })

/** The cloth from board to board: the two joints and the round spine. */
export class Spine {
  private readonly form: LiveForm
  /** The points of the outer side from the back board to the front one, and how the cloth lies inside of them. */
  private readonly line = Array.from({ length: 2 * SPINE.joint + SPINE.arc + 1 }, () => ({ x: 0, z: 0, inX: 0, inZ: 0 }))
  private place: { plane: number; left: number; turn: number }
  private readonly board: number

  constructor(size: BookSize) {
    const { height, board, over } = size
    this.board = board
    this.place = { plane: board + blockOf(size), left: 0, turn: 0 }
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
    const { place: { plane, left, turn }, line, board } = this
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
      // In an open book, the cloth lies behind the pages. It goes in a slope from board to board, on the side with fewer pages.
      const flat = Math.max(0, -cos)
      const across = JOINT.width * (1 - (2 * index) / last)
      const share = to.z < from.z ? across / JOINT.width : 1 + across / JOINT.width
      const slope = Math.max(0, Math.min(1, share))
      point.x += (across - point.x) * flat
      point.z += (to.z + (from.z - to.z) * slope * slope * (3 - 2 * slope) - point.z) * flat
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

/** The space between the round spine and the pages is shut with a band of cloth, sewn in light and dark stripes, as at both ends of a bound book. */
function buildHeadbands(size: BookSize): BufferGeometry {
  const { height, board } = size
  const block = blockOf(size)
  const stripes = 24
  const band = (y: number, out: number): Patch => ({
    columns: stripes, rows: 5, out: [0, out, 0],
    at: (column, row, spot) => {
      const share = column / (stripes - 1)
      const [behind, across] = [-BULGE * 0.72 * Math.sin(Math.PI * share), row / 4]
      Object.assign(spot, { x: behind + (0.9 - behind) * across, y: y + out * 0.8 * Math.sin(Math.PI * across), z: board + block * share, tint: column % 2 === 0 ? 1.5 : 0.75 })
    },
  })
  return new LiveForm([band(height - 0.1, 1), band(0.1, -1)], THREADS).geometry
}

/** The cloth of the shut book in one geometry. */
export function buildShut(size: BookSize): { cloth: BufferGeometry; casters: BufferGeometry[] } {
  const { width, height, board } = size
  const block = blockOf(size)
  const { back, front } = buildBoards(size, true)
  const spine = new Spine(size)
  const parts = [back, front.translate(0, 0, board + block), spine.geometry, buildHeadbands(size)]
  const cloth = joinGeometries(parts)
  const pages = new Box3(new Vector3(0, 0, board), new Vector3(width, height, board + block))
  // The two boards, the spine, and the pages between them, each a little smaller than the piece itself.
  const casters = [...[back, front, spine.geometry].map((part) => new Box3().setFromBufferAttribute(part.getAttribute('position') as BufferAttribute)), pages].map((box) => shadowBox(box.expandByScalar(-0.3)))
  for (const part of parts) part.dispose()
  return { cloth, casters }
}

/** The places over the page, from the fold to the fore edge. They are close at the fold, where the page bends. */
const placesAcross = (width: number) => [0, 0.25, 0.7, 1.3, 2.1, 3.1, GUTTER, 8, ...Array.from({ length: Math.floor((width - 14) / 4) + 1 }, (_, index) => 12 + index * 4), width - 0.6, width]
/** Each edge is a little lighter or darker, and some sheets lie a hair back in the shadow of the next one. */
const layerTint = (layer: number) => (hash(layer, 7, 41) < 0.2 ? 0.7 : 0.82 + 0.16 * hash(layer, 3, 41))

/** The pages at one side of the book. They have the thickness of their number, and their edges never stretch. */
export class PageStack {
  private readonly form: LiveForm
  private pages = 1
  private opened = 0
  private depth = 0
  private readonly columns: number

  /** @param isLeft the pages lie on the cover: z = 0 is the page that the reader sees, and the pages go to +z. At the right, they start at z = 0 on the back board. */
  constructor(size: BookSize, isLeft: boolean) {
    const { width, height } = size
    const block = blockOf(size)
    const across = placesAcross(width)
    const layers = Math.ceil(block / LAYER) + 1
    this.columns = across.length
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
      const places = across.filter((s, index) => s <= GUTTER || index === across.length - 1)
      return {
        columns: places.length, rows: 2 * layers, isStepped: true, out: [0, out, 0],
        at: (column, row, spot) => {
          const up = upOf(row)
          const s = places[column] ?? 0
          Object.assign(spot, { x: s === width ? edgeOf(up) : s, y, z: place(s, up), tint: layerTint(row >> 1) * (0.55 + 0.45 * Math.min(1, s / 2)) })
        },
      }
    }
    this.form = new LiveForm([
      { columns: across.length, rows: 2, out: [0, 0, front], at: (column, row, spot) => {
        const s = across[column] ?? 0
        Object.assign(spot, { x: s, y: row * height, z: place(s, block * 2), tint: pageTint(s, this.opened) })
      } },
      { columns: 2, rows: 2 * layers, isStepped: true, out: [1, 0, 0], at: (column, row, spot) => {
        const up = upOf(row)
        Object.assign(spot, { x: edgeOf(up), y: column * height, z: place(width, up), tint: layerTint(row >> 1) })
      } },
      end(0, -1),
      end(height, 1),
    ], PAPER_FINENESS)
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
      const normal = this.form.geometry.getAttribute('normal')
      for (let index = 0; index < 2 * this.columns; index++) {
        const [x, z] = [normal.getX(index) * AT_FOLD, normal.getZ(index)]
        const length = Math.hypot(x, z) || 1
        normal.setXYZ(index, x / length, 0, z / length)
      }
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
export function buildLabel({ width: wide, height: high, thick, frame }: TitleSheet): BufferGeometry {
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
  const flat = 0
  return new LiveForm([
    // The printed lines have their own places in the sheet, so nothing lies on something else at the same depth.
    ring(0, 0.04, [flat, flat], [1, 1]),
    ring(0.04, 0.22, [flat, flat], [0.2, 0.2]),
    ring(0.22, 0.5, [flat, flat], [1, 1]),
    ring(0.5, 1, [flat, flat], [0.17, 0.17]),
    ring(1, frame - 0.22, [flat, flat], [1, 1]),
    ring(frame - 0.22, frame, [flat, -0.14], [1, 1.06], true),
    ring(frame, frame + 0.02, [-0.14, -thick], [0.86, 0.6], true),
  ]).geometry
}
