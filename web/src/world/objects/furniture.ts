import type { BookcaseView, RowView } from 'art-library-client'
import { CanvasTexture, CylinderGeometry, LatheGeometry, Matrix4, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, type BufferGeometry, type Texture } from 'three'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import type { Tokens } from '../../design/schema.ts'
import { placeSections, type Section } from '../../scene/rows.ts'
import { directionOf, shorten } from '../books/textFit.ts'
import { bayLeft, type Layout } from '../layout.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The depth of the wall behind the furniture. */
export const WALL_Z = -262

export interface Shelving {
  sections: Section[]
  /** The number of the boards of the highest bay. At least the visible ones. */
  rows: number
  /** The first free board of each bay. */
  ends: number[]
}

export function planShelving(view: BookcaseView, layout: Layout): Shelving {
  const { sections, ends } = placeSections(view.shelves, layout.bays)
  return { sections, ends, rows: Math.max(layout.visibleRows, ...ends) }
}

const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)
const facing = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationX(Math.PI / 2))
const lying = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2))

/** A turned knob that looks to the reader. */
function addKnob(brass: SolidBuilder, x: number, y: number, z: number, radius: number) {
  const profile = [[0, 0], [0.62, 0], [0.5, 0.25], [0.42, 0.7], [0.7, 0.95], [1, 1.35], [0.92, 1.75], [0.55, 2.05], [0, 2.15]]
  brass.add(new LatheGeometry(profile.map(([r = 0, h = 0]) => new Vector2(r * radius, h * radius)), 20), facing(x, y, z))
}

/** The parts that don't scroll: the base with the drawers of the card catalog, the cornice, the wall, and the floor. */
export function buildFixed(layout: Layout, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const { bookcase, opening } = layout
  const bevel = tokens['radius.wood']
  const width = bookcase.right - bookcase.left
  const depth = tokens['size.board-depth']
  const { left } = bookcase
  const baseHeight = opening.bottom - bookcase.bottom

  // The base: a plinth, a body with drawers, and a ledge.
  wood.block({ x: left, y: bookcase.bottom, z: -depth, width, height: baseHeight - 5, depth: depth - 7, bevel, grain: 'x', seed: 11, tint: 0.62 })
  wood.block({ x: left - 2, y: bookcase.bottom, z: -depth, width: width + 4, height: 9, depth: depth + 5, bevel, grain: 'x', seed: 12 })
  wood.block({ x: left - 2, y: opening.bottom - 6, z: -depth, width: width + 4, height: 6, depth: depth + 5, bevel: 2, grain: 'x', seed: 13 })
  const drawers = Math.max(2, Math.round(layout.bayWidth / 104))
  const drawerHeight = baseHeight - 9 - 6 - 4
  for (let bay = 0; bay < layout.bays; bay++) {
    const start = bayLeft(layout, bay, tokens)
    const drawerWidth = layout.bayWidth / drawers
    for (let index = 0; index < drawers; index++) {
      const x = start + index * drawerWidth
      const seed = 40 + bay * 13 + index
      wood.block({ x: x + 1.5, y: bookcase.bottom + 11, z: -14, width: drawerWidth - 3, height: drawerHeight, depth: 13, bevel: 1.6, grain: 'x', seed })
      const middle = x + drawerWidth / 2
      addKnob(brass, middle, bookcase.bottom + 11 + drawerHeight / 2, -1.2, Math.min(4.4, drawerHeight * 0.16))
    }
  }

  // The cornice: a board with a molding below its edge.
  const top = opening.top
  const cornice = bookcase.top - top
  const step = cornice / 30
  wood.molding(
    [[-40, 0], [1, 0], [1.6, 1], [1.6, 5], [4, 5.6], [4.6, 7], [6, 11], [9.5, 14.5], [13, 16.4], [13.6, 17], [13.6, 19], [17, 19.6], [17.6, 20.4], [17.6, 28.6], [16.6, 30], [-depth, 30]].map(
      ([z = 0, y = 0]) => [z, top + y * step] as const,
    ),
    left - 6,
    bookcase.right + 6,
    21,
  )
  return { wood: wood.build(), brass: brass.build() }
}

export function buildRoom(layout: Layout) {
  const wall = new SolidBuilder()
  const floor = new SolidBuilder()
  const { view } = layout
  const spare = 500
  wall.block({ x: -spare, y: 0, z: WALL_Z - 10, width: view.width + 2 * spare, height: view.height * 1.6 + spare, depth: 10, bevel: 0.1, grain: 'x', seed: 3 })
  const skirting = new SolidBuilder()
  skirting.molding(
    [[14, 0], [14, 52], [12, 56], [7, 60], [5.5, 66], [0, 68]].map(([z = 0, y = 0]) => [WALL_Z + z, layout.floor + y] as const),
    -spare,
    view.width + spare,
    5,
  )
  const plank = 118
  for (let index = 0; index < 9; index++) {
    // The planks have joints at different places.
    const start = -spare - ((index * 377) % 900)
    for (let part = 0; start + part * 1280 < view.width + spare; part++) {
      floor.block({ x: start + part * 1280, y: layout.floor - 12, z: WALL_Z + index * plank, width: 1279.2, height: 12, depth: plank - 0.7, bevel: 0.9, grain: 'x', seed: 60 + index * 7 + part })
    }
  }
  return { wall: wall.build(), floor: floor.build(), skirting: skirting.build() }
}

/** The texts of the brass labels in one picture. */
export class LabelSheet {
  private readonly rects = new Map<string, readonly [number, number, number, number]>()
  readonly texture: Texture

  constructor(names: readonly string[], width: number, height: number, density: number, tokens: Tokens) {
    const canvas = document.createElement('canvas')
    const unique = [...new Set(names)]
    const columns = Math.max(1, Math.min(8, Math.floor(4096 / (width * density + 2))))
    const rows = Math.ceil(unique.length / columns)
    const fit = Math.min(density, 4096 / Math.max(1, rows * (height + 1)))
    const cell = [Math.ceil(width * fit) + 2, Math.ceil(height * fit) + 2] as const
    canvas.width = cell[0] * columns
    canvas.height = Math.max(1, cell[1] * rows)
    const context = canvas.getContext('2d')
    unique.forEach((name, index) => {
      const x = (index % columns) * cell[0]
      const y = Math.floor(index / columns) * cell[1]
      if (context) {
        context.save()
        context.translate(x, y)
        context.scale(fit, fit)
        paintLabel(context, name, width + 2 / fit, height + 2 / fit, tokens)
        context.restore()
      }
      this.rects.set(name, [(x + 1) / canvas.width, 1 - (y + cell[1] - 1) / canvas.height, (cell[0] - 2) / canvas.width, (cell[1] - 2) / canvas.height])
    })
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
  }

  rectOf(name: string) {
    return this.rects.get(name) ?? ([0, 0, 0, 0] as const)
  }
}

function paintLabel(context: CanvasRenderingContext2D, name: string, width: number, height: number, tokens: Tokens) {
  context.beginPath()
  context.rect(0, 0, width, height)
  context.clip()
  context.fillStyle = tokens['color.paper.base']
  context.fillRect(0, 0, width, height)
  const family = tokens['font.label']
  const fallback = isFontFamily(family) ? fontFamilies[family] : 'serif'
  const size = Math.min(tokens['size.label-text'] * 1.12, height * 0.74)
  context.fillStyle = tokens['color.ink.print']
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.direction = directionOf(name)
  // A long name gets smaller letters first. Then it gets an ellipsis.
  let used = size
  const measure = (text: string) => context.measureText(text).width
  for (; used > size * 0.72; used *= 0.94) {
    context.font = `600 ${String(used)}px "${family}", ${fallback}`
    if (measure(name) <= width - 5) break
  }
  context.fillText(shorten(name, width - 5, measure), width / 2, height / 2 + used * 0.05)
}

/** The brass holder with the paper label on the front edge of a board. */
function addLabel(brass: SolidBuilder, paper: SolidBuilder, sheet: LabelSheet, name: string, x: number, y: number, z: number, size: LabelSize) {
  const { width, height } = size
  const rim = 1.7
  const left = x - width / 2
  const bottom = y - height / 2
  brass.block({ x: left, y: bottom, z, width, height: rim, depth: 2, bevel: 0.5, grain: 'x', seed: 1 })
  brass.block({ x: left, y: bottom + height - rim, z, width, height: rim, depth: 2, bevel: 0.5, grain: 'x', seed: 2 })
  for (const side of [left, left + width - 8]) {
    brass.block({ x: side, y: bottom, z, width: 8, height, depth: 2, bevel: 0.5, grain: 'x', seed: 3 })
    const screw = new SphereGeometry(1.7, 12, 6)
    brass.add(screw, at(side + 4, y, z + 2).multiply(new Matrix4().makeScale(1, 1, 0.45)), 0.9)
  }
  paper.picture(left + 7.5, bottom + rim - 0.3, z + 0.7, width - 15, height - 2 * rim + 0.6, sheet.rectOf(name))
}

interface LabelSize {
  width: number
  height: number
}

export function labelSize(tokens: Tokens): LabelSize {
  return { width: tokens['size.label-width'] + 16, height: Math.min(tokens['size.plank'] - 2, 18) }
}

export function createLabelSheet(rows: readonly RowView[], density: number, tokens: Tokens): LabelSheet {
  const { width, height } = labelSize(tokens)
  return new LabelSheet([...rows.map((row) => row.name), CART_NAME], width - 15, height - 2.8, density, tokens)
}

export const CART_NAME = 'Wishlist'

/**
 * The boards of the bookcase, which scroll behind the cornice. The origin is the top of the first board on the
 * front of the bookcase, and Y goes down to negative values.
 */
export function buildBoards(layout: Layout, plan: Shelving, sheet: LabelSheet, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const paper = new SolidBuilder()
  const { row, bays, bayWidth, opening } = layout
  const plank = tokens['size.plank']
  const stile = tokens['size.stile']
  const depth = tokens['size.board-depth']
  const bevel = tokens['radius.wood']
  const total = plan.rows * row

  for (let index = 0; index <= bays; index++) {
    const x = opening.left + index * (bayWidth + stile)
    wood.block({ x, y: -total - 60, z: -depth - 8, width: stile, height: total + 120, depth: depth + 8, bevel: bevel * 1.4, grain: 'y', seed: 101 + index })
  }
  for (let bay = 0; bay < bays; bay++) {
    const x = bayLeft(layout, bay, tokens)
    // The back is made of upright boards with a small gap.
    const strips = Math.max(2, Math.round(bayWidth / 96))
    for (let strip = 0; strip < strips; strip++) {
      const isFirst = strip === 0
      const isLast = strip === strips - 1
      // The outer strips go behind the uprights, so no light comes through at the corner.
      wood.block({ x: x + (strip * bayWidth) / strips - (isFirst ? 5 : 0), y: -total - 60, z: -depth - 6, width: bayWidth / strips - 0.5 + (isFirst || isLast ? 5 : 0), height: total + 120, depth: 6, bevel: 1, grain: 'y', seed: 131 + bay * 11 + strip, tint: 0.72 })
    }
    // The plank above the first board, behind the cornice.
    const end = plan.ends[bay] ?? 0
    for (let board = -1; board < plan.rows; board++) {
      // High doors cover two boards.
      if (board >= end && (board - end) % 2 === 0 && board + 1 < plan.rows) continue
      wood.block({ x: x - 4, y: -(board + 1) * row, z: -depth - 5, width: bayWidth + 8, height: plank, depth: depth + 2.5, bevel, grain: 'x', seed: 211 + bay * 53 + board })
    }
    for (let board = end; board < plan.rows; board += 2) {
      addDoors(wood, brass, layout, x, board, Math.min(2, plan.rows - board), tokens)
    }
  }
  const size = labelSize(tokens)
  for (const { row: shelf, bay, start } of plan.sections) {
    // A long shelf has more than one label, so one of them is always visible.
    for (let board = 0; board < shelf.boards; board += layout.visibleRows) {
      const y = -(start + board + 1) * row + plank / 2
      addLabel(brass, paper, sheet, shelf.name, bayLeft(layout, bay, tokens) + bayWidth / 2, y, -2.6, size)
    }
  }
  return { wood: wood.build(), brass: brass.build(), paper: paper.build() }
}

/** A pair of doors with frames and panels closes the space below the last shelf. */
function addDoors(wood: SolidBuilder, brass: SolidBuilder, layout: Layout, x: number, board: number, rows: number, tokens: Tokens) {
  const { row, bayWidth } = layout
  const plank = tokens['size.plank']
  const bottom = -(board + rows) * row + plank
  const height = rows * row - plank
  const width = bayWidth / 2
  const frame = Math.min(26, width * 0.17)
  for (const side of [0, 1]) {
    const seed = 301 + board * 7 + side * 3 + Math.round(x)
    const left = x + side * width + 0.6
    const w = width - 1.2
    const block = (dx: number, dy: number, bw: number, bh: number, z: number, grain: 'x' | 'y', step: number, tint = 1) => {
      wood.block({ x: left + dx, y: bottom + dy, z, width: bw, height: bh, depth: 14, bevel: 1.3, grain, seed: seed + step, tint })
    }
    block(0, 0.6, frame, height - 1.2, -19, 'y', 1)
    block(w - frame, 0.6, frame, height - 1.2, -19, 'y', 2)
    block(frame, 0.6, w - 2 * frame, frame, -19.4, 'x', 3)
    block(frame, height - frame - 0.6, w - 2 * frame, frame, -19.4, 'x', 4)
    // The raised panel stands in the frame with a wide bevel.
    wood.block({ x: left + frame - 1, y: bottom + frame - 1, z: -28, width: w - 2 * frame + 2, height: height - 2 * frame + 2, depth: 12, bevel: 0.5, grain: 'y', seed: seed + 5, tint: 0.92 })
    wood.block({ x: left + frame + 9, y: bottom + frame + 9, z: -26, width: w - 2 * frame - 18, height: height - 2 * frame - 18, depth: 14, bevel: 4, grain: 'y', seed: seed + 5 })
    addKnob(brass, left + (side === 0 ? w - frame / 2 : frame / 2), bottom + height * 0.5, -5, 4.6)
  }
}

export interface CartPlan {
  /** The visible boards. */
  rows: number
  boards: number
  /** The top and the bottom of the space where the boards are. */
  top: number
  bottom: number
}

const LOW_DECK_MM = 74

export function planCart(cart: RowView, layout: Layout, tokens: Tokens): CartPlan {
  const rows = Math.min(layout.cart.maxRows, cart.boards)
  const under = tokens['size.caster'] + (rows === 1 && layout.visibleRows > 1 ? LOW_DECK_MM : 0)
  const bottom = layout.cart.bottom + under
  return { rows, boards: cart.boards, bottom, top: bottom + rows * layout.row }
}

/** The library cart: two posts at each side, rails of brass, and rubber wheels. */
export function buildCart(layout: Layout, plan: CartPlan, sheet: LabelSheet, tokens: Tokens) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const rubber = new SolidBuilder()
  const { cart, row } = layout
  const post = tokens['size.cart-post']
  const plank = tokens['size.plank']
  const depth = tokens['size.board-depth']
  const wheel = tokens['size.caster'] / 2
  const low = layout.cart.bottom + tokens['size.caster'] - 1
  // The posts end above the last board. They hold the rail.
  const top = plan.top + 4

  for (const x of [cart.left, cart.right - post]) {
    for (const z of [-post, -depth]) {
      wood.block({ x, y: low, z, width: post, height: top - low, depth: post, bevel: 2, grain: 'y', seed: 401 + x + z })
      brass.add(new SphereGeometry(post * 0.42, 18, 12), at(x + post / 2, top + 3, z + post / 2))
      // The fork and the wheel of a caster.
      brass.block({ x: x + post / 2 - 3, y: layout.cart.bottom + wheel - 2, z: z + post / 2 - 5, width: 6, height: wheel + 2, depth: 10, bevel: 1, grain: 'y', seed: 5 })
      rubber.add(new TorusGeometry(wheel * 0.72, wheel * 0.3, 10, 24), at(x + post / 2, layout.cart.bottom + wheel, z + post / 2 + 4))
      brass.add(new CylinderGeometry(wheel * 0.5, wheel * 0.5, 4, 18), facing(x + post / 2, layout.cart.bottom + wheel, z + post / 2 + 4))
    }
    // Slats at the sides keep the books on the cart.
    for (let board = 0; board < plan.rows; board++) {
      for (const share of [0.32, 0.62]) {
        wood.block({ x: x + post / 2 - 2.5, y: plan.bottom + board * row + plank + share * (row - plank), z: -depth + post, width: 5, height: 15, depth: depth - 2 * post, bevel: 1.4, grain: 'z', seed: 431 + board })
      }
    }
  }
  const rail = (y: number, z: number) => {
    brass.add(new CylinderGeometry(2.1, 2.1, cart.right - cart.left - post, 14, 1), lying((cart.left + cart.right) / 2, y, z))
  }
  rail(top - 8, -post / 2)
  rail(top - 8, -depth + post / 2)
  if (plan.bottom - low > 30) {
    wood.block({ x: cart.left + post - 1, y: low + 6, z: -depth + 4, width: cart.boardWidth + 2, height: plank * 0.8, depth: depth - 8, bevel: 1.6, grain: 'x', seed: 441 })
  }

  const boards = new SolidBuilder()
  const boardBrass = new SolidBuilder()
  const paper = new SolidBuilder()
  for (let board = 0; board < plan.boards; board++) {
    boards.block({ x: cart.boardLeft - 1, y: -(board + 1) * row, z: -depth + 2, width: cart.boardWidth + 2, height: plank, depth: depth - 5, bevel: 1.6, grain: 'x', seed: 451 + board })
    if (board % plan.rows === 0) {
      addLabel(boardBrass, paper, sheet, CART_NAME, cart.boardLeft + cart.boardWidth / 2, -(board + 1) * row + plank / 2, -3.1, labelSize(tokens))
    }
  }
  return {
    fixed: { wood: wood.build(), brass: brass.build(), rubber: rubber.build() },
    boards: { wood: boards.build(), brass: boardBrass.build(), paper: paper.build() },
  }
}

export function disposeAll(...groups: Record<string, BufferGeometry>[]) {
  for (const group of groups) for (const geometry of Object.values(group)) geometry.dispose()
}
