import type { Tokens } from '../design/schema.ts'

/**
 * The composition of the room for one size of the window. All lengths are in millimeters, except `width`,
 * `height`, and `scale`. The origin is the lower left corner of the view on the plane of the bookcase front
 * (z = 0). X goes to the right, Y goes up, and Z comes to the reader.
 */
export interface Layout {
  /** The size of the window in CSS pixels. */
  width: number
  height: number
  /** CSS pixels for one millimeter at z = 0. */
  scale: number
  /** The part of the plane z = 0 that the camera shows. */
  view: { width: number; height: number }
  /** The distance of the camera from the plane z = 0. */
  cameraDistance: number
  /** The height of a board with its books. */
  row: number
  visibleRows: number
  floor: number
  bookcase: Box
  /** The space between the cornice and the base, where the boards scroll. */
  opening: Box
  bays: number
  bayWidth: number
  cart: { left: number; right: number; boardLeft: number; boardWidth: number; bottom: number; maxRows: number }
  duster: { x: number; y: number }
  bell: { x: number; y: number }
  lampX: number
}

export interface Box {
  left: number
  right: number
  bottom: number
  top: number
}

const MIN_ROWS = 2
const MAX_ROWS = 6
/** A lower window shows one board, because two boards are too small to read. */
const LOW_WINDOW_PX = 430
/** A longer board bends under the books. */
const MAX_BAY_MM = 620
const MAX_CART_ROWS = 3
/** Books are better than closed doors, so a small library gets fewer and larger boards. */
const EMPTY_ROW_COST = 0.3
/** Larger books than this have a coarse look, also when the library is small. */
const MAX_SCALE_FACTOR = 1.6

/**
 * Fits the bookcase and the cart into the window. The number of the visible boards is the one with a scale
 * near `scene.scale` that also has the width for one bay and the cart. A small library shows fewer boards. On a very narrow window, the width
 * decides the scale: the camera goes back, and the wall and the floor fill the height.
 *
 * @param shelfWidths the width of all books of each named shelf in millimeters
 */
export function composeRoom(width: number, height: number, tallestMm: number, shelfWidths: readonly number[], tokens: Tokens): Layout {
  const row = tallestMm + tokens['size.headroom'] + tokens['size.plank']
  const around = tokens['size.wall-above'] + tokens['size.cornice'] + tokens['size.base'] + tokens['size.floor']
  const margin = tokens['size.margin']
  const stile = tokens['size.stile']
  const post = tokens['size.cart-post']
  const cartWidth = tokens['size.cart-board'] + 2 * post
  const lens = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
  // The reader sees the back of the cart nearer to the middle, so a wide room needs a wider aisle for the duster.
  const aisleOf = (viewWidth: number, viewHeight: number) => {
    const fromMiddle = Math.max(0, viewWidth / 2 - margin - cartWidth)
    const depth = tokens['size.board-depth']
    return tokens['size.aisle'] + (fromMiddle * depth) / (viewHeight / 2 / lens + depth)
  }
  const besideOf = (viewWidth: number, viewHeight: number) => 2 * margin + aisleOf(viewWidth, viewHeight) + cartWidth
  const bayAndSides = tokens['size.bay-min'] + 2 * stile

  const divide = (viewWidth: number, viewHeight: number) => {
    const maxWidth = viewWidth - besideOf(viewWidth, viewHeight)
    const most = Math.max(1, Math.floor((maxWidth - stile) / (tokens['size.bay-min'] + stile)))
    const fewest = Math.ceil((maxWidth - stile) / (MAX_BAY_MM + stile))
    const bays = Math.max(1, Math.min(most, Math.max(fewest, shelfWidths.length)))
    return { maxWidth, bays, bayWidth: (maxWidth - stile) / bays - stile }
  }
  const neededRows = (viewWidth: number, viewHeight: number) => {
    const { bays, bayWidth } = divide(viewWidth, viewHeight)
    const ends = Array.from({ length: bays }, () => 0)
    shelfWidths.forEach((shelf, index) => {
      ends[index % bays] = (ends[index % bays] ?? 0) + Math.max(1, Math.ceil(shelf / bayWidth))
    })
    return Math.max(...ends)
  }

  let scale = 0
  let best = Infinity
  for (let rows = height < LOW_WINDOW_PX ? 1 : MIN_ROWS; rows <= MAX_ROWS; rows++) {
    const candidate = height / (around + rows * row)
    if (width / candidate < besideOf(width / candidate, height / candidate) + bayAndSides) continue
    const empty = candidate < tokens['scene.scale'] * MAX_SCALE_FACTOR ? Math.max(0, rows - neededRows(width / candidate, height / candidate)) : 0
    const deviation = Math.abs(Math.log(candidate / tokens['scene.scale'])) + empty * EMPTY_ROW_COST
    if (deviation >= best) continue
    scale = candidate
    best = deviation
  }
  for (let minWidth = besideOf(0, height) + bayAndSides, step = 0; scale === 0; step++) {
    // The aisle depends on the width of the view, which depends on the aisle. A few steps are exact enough.
    if (step === 6) scale = width / (minWidth + 0.01)
    else minWidth = besideOf(minWidth, (height * minWidth) / width) + bayAndSides
  }
  const view = { width: width / scale, height: height / scale }
  const visibleRows = Math.max(1, Math.floor((view.height - around) / row + 1e-6))
  const spare = view.height - around - visibleRows * row

  const { maxWidth, bays, bayWidth } = divide(view.width, view.height)

  const floor = tokens['size.floor'] + spare * 0.4
  const openingBottom = floor + tokens['size.base']
  const openingTop = openingBottom + visibleRows * row
  const right = margin + maxWidth
  const cartLeft = right + aisleOf(view.width, view.height)
  const aisle = right + tokens['size.aisle'] * 0.52
  return {
    width,
    height,
    scale,
    view,
    cameraDistance: view.height / 2 / lens,
    row,
    visibleRows,
    floor,
    bookcase: { left: margin, right, bottom: floor, top: openingTop + tokens['size.cornice'] },
    opening: { left: margin, right, bottom: openingBottom, top: openingTop },
    bays,
    bayWidth,
    cart: {
      left: cartLeft,
      right: cartLeft + cartWidth,
      boardLeft: cartLeft + post,
      boardWidth: tokens['size.cart-board'],
      bottom: floor - tokens['size.floor'] * 0.3,
      maxRows: Math.min(visibleRows, MAX_CART_ROWS),
    },
    duster: { x: aisle, y: openingTop - 4 },
    bell: { x: aisle, y: Math.max(floor + 90, openingTop - 24 - tokens['size.duster'] * 1.4) },
    lampX: cartLeft + cartWidth / 2,
  }
}

/** The left end of the inner space of a bay. */
export function bayLeft(layout: Layout, bay: number, tokens: Tokens): number {
  const stile = tokens['size.stile']
  return layout.opening.left + stile + bay * (layout.bayWidth + stile)
}

/** The place where an object at the depth `z` must be, so the reader sees it at [x, y] of the plane z = 0. */
export function behind(layout: Layout, x: number, y: number, z: number): [number, number, number] {
  const share = (layout.cameraDistance - z) / layout.cameraDistance
  const { width, height } = layout.view
  return [width / 2 + (x - width / 2) * share, height / 2 + (y - height / 2) * share, z]
}
