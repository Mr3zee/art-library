import type { Tokens } from '../design/schema.ts'

/**
 * The positions of the furniture for one size of the window, in pixels. All objects stand on the same
 * vertical plane (z = 0) in front of the camera, so a point of this plane has the same position on the
 * screen. The books and the boards extend behind the plane.
 */
export interface Geometry {
  width: number
  height: number
  /** Pixels for one millimeter. */
  mm: number
  camera: { x: number; y: number; distance: number }
  /** The outer frame of the bookcase. */
  bookcase: Rect
  /** The part of the bookcase between the cornice and the base, where the boards scroll. */
  opening: Rect
  bays: number
  bayWidth: number
  /** The left edge of the inner space of a bay, from the left edge of the opening. */
  bayLeft: (bay: number) => number
  /** The number of boards between the cornice and the base. */
  visibleRows: number
  rowHeight: number
  cart: { left: number; width: number; bottom: number; boardLeft: number }
  duster: { x: number; y: number }
  lampX: number
}

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** The cart shows at most this number of boards. It scrolls to the others. */
export const MAX_CART_BOARDS = 2

/** On a narrow screen, more boards make the scene smaller until one bay fits. This is the limit. */
const MAX_NARROW_ROWS = 4

export function computeGeometry(width: number, height: number, tallestMm: number, tokens: Tokens): Geometry {
  const rowMm = tallestMm + tokens['size.headroom'] + tokens['size.plank']
  const aroundMm =
    tokens['size.wall-above'] + tokens['size.cornice'] + tokens['size.base'] + tokens['size.floor']
  // The boards fill the height, so only some scales are possible. The nearest one to the token wins.
  const scaleFor = (rows: number) => height / (aroundMm + rows * rowMm)
  const deviation = (rows: number) => Math.abs(Math.log(scaleFor(rows) / tokens['scene.scale']))
  const besideMm =
    2 * tokens['size.margin'] + tokens['size.aisle'] + tokens['size.cart-board'] + 2 * tokens['size.cart-post']
  const isTooNarrow = (rows: number) =>
    width / scaleFor(rows) < besideMm + tokens['size.bay-min'] + 2 * tokens['size.stile'] && rows < MAX_NARROW_ROWS
  let visibleRows = 1
  while (deviation(visibleRows + 1) < deviation(visibleRows) || isTooNarrow(visibleRows)) visibleRows++
  const mm = scaleFor(visibleRows)

  const margin = tokens['size.margin'] * mm
  const aisle = tokens['size.aisle'] * mm
  const stile = tokens['size.stile'] * mm
  const post = tokens['size.cart-post'] * mm
  const cartWidth = tokens['size.cart-board'] * mm + 2 * post
  const bookcaseWidth = Math.max(tokens['size.bay-min'] * mm * 0.6, width - 2 * margin - aisle - cartWidth)
  const bays = Math.max(1, Math.floor((bookcaseWidth - stile) / (tokens['size.bay-min'] * mm + stile)))
  const bayWidth = (bookcaseWidth - stile) / bays - stile

  const top = tokens['size.wall-above'] * mm
  const opening = {
    left: margin,
    top: top + tokens['size.cornice'] * mm,
    width: bookcaseWidth,
    height: visibleRows * rowMm * mm,
  }
  const cartLeft = margin + bookcaseWidth + aisle
  return {
    width,
    height,
    mm,
    camera: {
      x: width / 2,
      y: height * tokens['scene.camera-height'],
      distance: height * tokens['scene.camera-distance'],
    },
    bookcase: {
      left: margin,
      top,
      width: bookcaseWidth,
      height: opening.height + (tokens['size.cornice'] + tokens['size.base']) * mm,
    },
    opening,
    bays,
    bayWidth,
    bayLeft: (bay) => stile + bay * (bayWidth + stile),
    visibleRows,
    rowHeight: rowMm * mm,
    cart: {
      left: cartLeft,
      width: cartWidth,
      bottom: height - tokens['size.floor'] * mm * 0.42,
      boardLeft: cartLeft + post,
    },
    duster: { x: margin + bookcaseWidth + aisle / 2, y: opening.top + 34 * mm },
    lampX: cartLeft + cartWidth / 2,
  }
}

/** The point that the camera sees at [x, y] of the screen, for an object at the depth `z`. */
export function atDepth(geometry: Geometry, x: number, y: number, z: number): { x: number; y: number } {
  const { camera } = geometry
  const scale = (camera.distance - z) / camera.distance
  return { x: camera.x + (x - camera.x) * scale, y: camera.y + (y - camera.y) * scale }
}
