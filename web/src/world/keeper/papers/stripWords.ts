import { transformTo, isFront, type Quad } from '../../friends/quad.ts'
import type { HalfPlace } from '../../friends/tornFall.ts'
import { outlineOf, type Point } from '../../papers/cutOut.ts'
import type { Rect } from '../../papers/rect.ts'
import { STRIP } from '../ledgerPlan.ts'
import { tearAt, type PanelPlace, type SheetSize } from './stripForm.ts'

type Panels = readonly PanelPlace[]

/**
 * The corners of each panel on the window, as the camera sees them.
 *
 * @param first the place of the first panel on the window
 * @param width the width of the sheet in millimeters
 * @param lens see `LENS` of the camera
 */
export function quadsOf(panels: Panels, first: Rect, width: number, screen: { width: number; height: number }, lens: number): Quad[] {
  const unit = first.width / width
  const [middleX, middleY] = [screen.width / 2, screen.height / 2]
  const eye = screen.height / 2 / lens
  const seen = (x: number, y: number, z: number): Point => {
    const nearer = eye / (eye - z * unit)
    return { x: middleX + (x - middleX) * nearer, y: middleY + (first.top + first.height / 2 - y * unit - middleY) * nearer }
  }
  return panels.map(({ y, z, angle }) => {
    const [endY, endZ] = [y - Math.cos(angle) * STRIP.height, z - Math.sin(angle) * STRIP.height]
    const [left, right] = [first.left, first.left + first.width]
    return [seen(left, y, z), seen(right, y, z), seen(left, endY, endZ), seen(right, endY, endZ)]
  })
}

/** The part of the sheet that a quad covers on the window. */
export const outlineOfQuad = (quad: Quad): Point[] => outlineOf([...quad])

/** The outline of one half in parts of the sheet, clockwise. It has the line of the torn paper. */
export function halfOutline(seed: number, side: 'left' | 'right', size: SheetSize): Point[] {
  const steps = size.panels * 6
  const line = Array.from({ length: steps + 1 }, (_, index) => ({ x: tearAt(seed, (index / steps) * size.height, size) / size.width, y: index / steps }))
  return side === 'left' ? [{ x: 0, y: 0 }, ...line, { x: 0, y: 1 }] : [{ x: 1, y: 1 }, ...line.reverse(), { x: 1, y: 0 }]
}

/** Where a falling half is on the window. @param first the place of the first panel */
export function placeHalf(seed: number, side: 'left' | 'right', { x, y, angle }: HalfPlace, first: Rect, size: SheetSize): Point[] {
  const unit = first.width / size.width
  const [width, height] = [first.width, first.height * size.panels]
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return halfOutline(seed, side, size).map((point) => {
    const [dx, dy] = [(point.x - 0.5) * width, (point.y - 0.5) * height]
    return { x: first.left + width / 2 + x * unit + dx * cos - dy * sin, y: first.top + height / 2 + y * unit + dx * sin + dy * cos }
  })
}

/** The part of a panel that the next one covers, from its lower edge. Each second fold goes to the front. */
export function coverOf(index: number, panels: Panels): number {
  const [own, next] = [panels[index], panels[index + 1]]
  return own && next && index % 2 === 1 ? Math.max(0, -Math.cos(next.angle - own.angle)) : 0
}

/**
 * The part of a panel behind the ones above it, from its upper edge. A folded panel lies behind them and comes out below them while the strip unfolds.
 * It is 1 until more than a pixel of the panel is out.
 */
export function hiddenOf(index: number, quads: readonly Quad[]): number {
  const own = quads[index]
  if (!own) return 1
  const lowest = Math.max(-Infinity, ...quads.slice(0, index).map((each) => each[2].y))
  return own[2].y <= lowest + 1 ? 1 : Math.max(0, (lowest - own[0].y) / (own[2].y - own[0].y))
}

const percent = (value: number) => `${(value * 100).toFixed(2)}%`

/**
 * The words on a strip that folds or falls. A page of the browser is always flat, so each panel and each half has a copy of the words and shows only its
 * part. The copies are only a picture: nobody can press them, and a screen reader doesn't see them.
 */
export class StripWords {
  private readonly host: HTMLElement
  private readonly source: HTMLElement
  private readonly size: SheetSize
  private pieces: HTMLElement[] = []

  /** @param source the words on the flat sheet, which the reader can press */
  constructor(host: HTMLElement, source: HTMLElement, size: SheetSize) {
    this.host = host
    this.source = source
    this.size = size
  }

  /** The words changed, or the sheet starts to move. */
  copy(count = this.size.panels) {
    this.pieces = Array.from({ length: count }, () => {
      const piece = this.source.cloneNode(true) as HTMLElement
      piece.inert = true
      piece.style.visibility = 'visible'
      for (const each of piece.querySelectorAll('[role="alert"]')) each.removeAttribute('role')
      return piece
    })
    this.host.replaceChildren(...this.pieces)
  }

  /** The sheet is flat, so the words of the page itself are on it. */
  rest() {
    this.host.replaceChildren()
    this.pieces = []
    this.source.style.visibility = ''
  }

  /** @param first the place of the first panel, where the words begin */
  fold(quads: readonly Quad[], panels: Panels, first: Rect) {
    const count = this.size.panels
    if (this.pieces.length !== count) this.copy()
    this.source.style.visibility = 'hidden'
    for (const [index, piece] of this.pieces.entries()) {
      const quad = quads[index]
      const covered = coverOf(index, panels)
      const hidden = hiddenOf(index, quads)
      const isVisible = quad !== undefined && isFront(quad) && covered < 1 && hidden < 1
      piece.style.visibility = isVisible ? 'visible' : 'hidden'
      if (!isVisible) continue
      const own = quad.map(({ x, y }) => ({ x: x - first.left, y: y - first.top })) as unknown as Quad
      piece.style.transform = [transformTo(first.width, first.height, own), `translateY(${(-index * first.height).toFixed(2)}px)`].join(' ')
      piece.style.clipPath = `inset(${percent((index + hidden) / count)} 0 ${percent(1 - (index + 1 - covered) / count)} 0)`
    }
  }

  tear(seed: number, fall: Record<'left' | 'right', HalfPlace>, unit: number) {
    if (this.pieces.length !== 2) this.copy(2)
    this.source.style.visibility = 'hidden'
    for (const [index, side] of (['left', 'right'] as const).entries()) {
      const piece = this.pieces[index]
      if (!piece) continue
      const { x, y, angle } = fall[side]
      piece.style.transformOrigin = '50% 50%'
      piece.style.transform = `translate(${(x * unit).toFixed(2)}px, ${(y * unit).toFixed(2)}px) rotate(${angle.toFixed(4)}rad)`
      piece.style.clipPath = `polygon(${halfOutline(seed, side, this.size).map((point) => `${percent(point.x)} ${percent(point.y)}`).join(', ')})`
    }
  }
}
