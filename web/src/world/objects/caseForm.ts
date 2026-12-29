import { BufferAttribute, BufferGeometry, MathUtils, ShapeUtils, Vector2 } from 'three'
import { hash } from '../../design/noise.ts'
import { GRAIN_TILE } from './SolidBuilder.ts'

/**
 * The case of an old label in millimeters. It has the form of a luggage tag: two layers of card with two cut corners, a punched hole, and a dark line inside
 * the outline. The label is between the layers, and the reader sees it in the window. The lower end is open. The middle of the hole is the origin.
 */
export const CASE = { width: 26, height: 110, cut: 7, eye: 6.5, hole: 2, line: 2.2, layer: 0.55, gap: 0.9 } as const
/** The lower end of the case. */
export const CASE_END = CASE.eye - CASE.height
/** From the front of the case to its back. */
export const CASE_DEPTH = 2 * CASE.layer + CASE.gap
export const WINDOW = { width: 12.4, height: 91, y: CASE_END + 4.6 + 45.5 } as const
/** The label and the card with the question lie at these depths. */
export const LABEL_Z = -CASE.layer - 0.1
export const CARD_Z = -CASE.layer - 0.45
/** The card with the question. It is folded along its length, and each leaf has this size. Its end looks out of the case. */
export const CARD = { long: 100, wide: 22, out: 1.7 } as const
/** The middle of the card in the case. */
export const CARD_Y = CASE_END - CARD.out + CARD.long / 2

export type Rect = readonly [number, number, number, number]
export interface PaperSize {
  width: number
  height: number
}

/** Parts of the picture: the color of the case, and a paper without words. */
export interface CaseColors {
  card: Rect
  blank: Rect
}

/** The case is lighter than its twine, which has the same color in the picture. */
const TONE = 1.34
/** The way of the tear across the case, below the hole. It goes through the upper end of the label. */
const TEAR = { y: -13, slope: 3, steps: 16 }
/** The white fibers at a torn edge, in millimeters. */
const FIBERS = { least: 0.25, more: 0.95 }

export type Part = 'whole' | 'stub' | 'body'

/** The height of the torn edge at a place across the case. All layers tear along the same line. */
export function tearAt(seed: number, x: number): number {
  const step = (x / CASE.width + 0.5) * TEAR.steps
  const slow = (hash(Math.floor(step / 4), seed, 3) - 0.5) * 1.6
  const fast = (hash(Math.round(step), seed, 4) - 0.5) * 0.9
  return TEAR.y - TEAR.slope * (step / TEAR.steps - 0.5) + slow + fast
}

/** The places of the points on the tear, from the left to the right. */
const tornPlaces = (half: number) => [...new Set([...Array.from({ length: TEAR.steps + 1 }, (_, step) => (step / TEAR.steps - 0.5) * 2 * half), -WINDOW.width / 2, WINDOW.width / 2])].sort((a, b) => a - b)

/** The outline, against the clock from the left lower corner, made smaller by `inset`. */
function outlineOf(inset: number): Vector2[] {
  const [half, top, bottom] = [CASE.width / 2 - inset, CASE.eye - inset, CASE_END + inset]
  const corner = CASE.cut - inset * (2 - Math.SQRT2)
  const round = Math.max(0.2, 1.6 - inset * 0.5)
  const arc = (x: number, from: number) => [0, 1, 2, 3].map((step) => {
    const angle = from + (step / 3) * (Math.PI / 2)
    return new Vector2(x + Math.cos(angle) * round, bottom + round + Math.sin(angle) * round)
  })
  return [...arc(round - half, Math.PI), ...arc(half - round, Math.PI * 1.5), new Vector2(half, top - corner), new Vector2(half - corner, top), new Vector2(corner - half, top), new Vector2(-half, top - corner)]
}

const HOLE_POINTS = 12
const circle = (radius: number) => Array.from({ length: HOLE_POINTS }, (_, step) => new Vector2(Math.cos((step / HOLE_POINTS) * Math.PI * 2) * radius, Math.sin((step / HOLE_POINTS) * Math.PI * 2) * radius))

/** The window, against the clock from its right side. */
function windowOf(more: number): Vector2[] {
  const [half, high, round] = [WINDOW.width / 2 + more, WINDOW.height / 2 + more, 1 + more]
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([right, up], quarter) => [0, 1, 2].map((step) => {
    const angle = (quarter + step / 2) * (Math.PI / 2)
    return new Vector2(right * (half - round) + Math.cos(angle) * round, WINDOW.y + up * (high - round) + Math.sin(angle) * round)
  }))
}

/** How much light an edge gets that looks to (nx, ny). The lamp is at the upper right. */
const lit = (nx: number, ny: number) => 0.5 + 0.5 * (nx * 0.45 + ny * 0.89)

/** Collects the points of papers with the attributes of a sheet, see `buildSheet`. */
class PaperBuilder {
  private readonly values: Record<'position' | 'normal' | 'uv' | 'tint' | 'spread' | 'pictureRect', number[]> = { position: [], normal: [], uv: [], tint: [], spread: [], pictureRect: [] }
  private readonly indices: number[] = []
  private readonly own: number
  /** All next points have the color of this place in the picture. */
  color: Rect = [0, 0, 0, 0]

  constructor(seed: number) {
    this.own = (seed * 0.37) % 1
  }

  get count(): number {
    return this.values.tint.length
  }

  push([x, y, z]: readonly [number, number, number], normal: readonly [number, number, number], tint: number, ink?: { rect: Rect; u: number; v: number }) {
    const { values, color } = this
    const long = Math.hypot(...normal) || 1
    values.position.push(x, y, z)
    values.normal.push(...normal.map((each) => each / long))
    values.uv.push(ink?.u ?? 0, ink?.v ?? 0)
    values.tint.push(tint)
    // The fibers go along the case.
    values.spread.push((y + z) / GRAIN_TILE.length + this.own + 1, (x + z) / GRAIN_TILE.width + this.own + 1)
    values.pictureRect.push(...(ink?.rect ?? [color[0] + color[2] / 2, color[1] + color[3] / 2, 0, 0]))
  }

  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c)
  }

  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d)
  }

  /** A flat face with holes. @param side 1 for a face that looks to the reader */
  face(outline: readonly Vector2[], holes: readonly (readonly Vector2[])[], z: number, side: 1 | -1, tint: number) {
    const cuts = holes.map((each) => [...each].reverse())
    const start = this.count
    for (const { x, y } of [...outline, ...cuts.flat()]) this.push([x, y, z], [0, 0, side], tint)
    for (const [a = 0, b = 0, c = 0] of ShapeUtils.triangulateShape([...outline], cuts)) this.triangle(start + a, start + (side === 1 ? b : c), start + (side === 1 ? c : b))
  }

  /**
   * A band between two lines with the same number of points. @param slope how much the band looks to the side
   *
   * @param isClosed the last point goes on to the first one
   */
  band(outer: readonly Vector2[], inner: readonly Vector2[], [outerZ, innerZ]: readonly [number, number], tint: (nx: number, ny: number) => number, slope: number, isClosed = true) {
    outer.forEach((from, index) => {
      if (!isClosed && index === outer.length - 1) return
      const next = (index + 1) % outer.length
      const [to, innerFrom, innerTo] = [outer[next], inner[index], inner[next]]
      if (!to || !innerFrom || !innerTo) return
      const way = to.clone().sub(from).normalize()
      const [nx, ny] = [way.y, -way.x]
      const start = this.count
      for (const [point, z] of [[from, outerZ], [to, outerZ], [innerTo, innerZ], [innerFrom, innerZ]] as const) this.push([point.x, point.y, z], [nx * slope, ny * slope, slope === SIDE ? 0 : 1], tint(nx, ny))
      this.quad(start, start + 1, start + 2, start + 3)
    })
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 1], ['spread', 2], ['pictureRect', 4]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(this.values[name]), size))
    geometry.setIndex(this.indices)
    return geometry
  }
}

/** The band is a cut side, across the card. */
const SIDE = 6

/** Points of an outline above or below the tear. The line of the tear closes the outline. @param hasWindow the window cuts the layer there */
function tornOutlineOf(part: 'stub' | 'body', inset: number, seed: number, hasWindow: boolean): { outline: Vector2[]; torn: Vector2[][] } {
  const whole = outlineOf(inset)
  const half = CASE.width / 2 - inset
  const edge = tornPlaces(half).map((x) => new Vector2(x, tearAt(seed, x)))
  const side = WINDOW.width / 2
  const [left, right] = [edge.filter(({ x }) => x <= -side + 1e-6), edge.filter(({ x }) => x >= side - 1e-6)]
  const isStub = part === 'stub'
  const end = isStub ? WINDOW.y + WINDOW.height / 2 : WINDOW.y - WINDOW.height / 2
  // The two corners of the window that are in this part.
  const line = hasWindow ? [...left, new Vector2(-side, end), new Vector2(side, end), ...right] : edge
  const outline = isStub ? [...line, ...whole.slice(8)] : [...whole.slice(0, 8), ...[...line].reverse()]
  return { outline, torn: hasWindow ? [left, right] : [edge] }
}

interface Layer {
  front: number
  tone: number
  seed: number
  part: Part
  hasWindow: boolean
  /** The label lies in front of it, so nobody sees its front. */
  isCovered?: boolean
}

/** One layer of card with its cut sides. The bevel at its edges catches the light. */
function addLayer(paper: PaperBuilder, { front, tone, seed, part, hasWindow, isCovered = false }: Layer) {
  const back = front - CASE.layer
  const punched = part === 'body' ? [] : [circle(CASE.hole)]
  const [bevel, side] = [(nx: number, ny: number) => tone * (0.74 + 0.5 * lit(nx, ny)), (nx: number, ny: number) => tone * (0.5 + 0.4 * lit(nx, ny))]
  if (part === 'whole') {
    const [outer, face] = [outlineOf(0), outlineOf(0.3)]
    if (!isCovered) {
      paper.face(face, [...punched, ...(hasWindow ? [windowOf(0.3)] : [])], front, 1, tone)
      paper.band(outer, face, [front - 0.18, front], bevel, 0.8)
    }
    paper.band(outer, outer, [back, front - 0.18], side, SIDE)
    // Nobody sees the back of the front layer.
    if (!hasWindow) paper.face(outer, punched, back, -1, tone * 0.9)
  } else {
    const { outline, torn } = tornOutlineOf(part, 0, seed, hasWindow)
    paper.face(outline, punched, front, 1, tone)
    paper.face(outline, punched, back, -1, tone * 0.9)
    paper.band(outline, outline, [back, front], side, SIDE)
    // White fibers come out of the torn edge.
    const down = part === 'stub' ? -1 : 1
    for (const line of torn) {
      const fibers = line.map(({ x, y }, index) => new Vector2(x, y + down * (Math.abs(x) > CASE.width / 2 - 0.1 ? 0 : FIBERS.least + FIBERS.more * hash(index, seed, part === 'stub' ? 13 : 11) ** 2)))
      paper.band(part === 'stub' ? [...line].reverse() : line, part === 'stub' ? [...fibers].reverse() : fibers, [front - 0.05, front - CASE.layer / 2], () => TONE * 1.3, 0, false)
    }
  }
  if (part === 'body') return
  // The sides of the hole. Its line goes with the clock, so the band looks to the middle.
  const hole = [...circle(CASE.hole)].reverse()
  paper.band(hole, hole, [back, front], (nx, ny) => tone * (0.42 + 0.3 * lit(nx, ny)), SIDE)
}

/** The shade that the edge of the window throws on the label, from 0 to 1. */
function shadeAt(x: number, y: number): number {
  const [toTop, toRight, toLeft] = [WINDOW.y + WINDOW.height / 2 - y, WINDOW.width / 2 - x, WINDOW.width / 2 + x]
  return Math.max(Math.exp(-Math.max(0, toTop) / 0.9) * 0.42, Math.exp(-Math.max(0, toRight) / 0.8) * 0.34, Math.exp(-Math.max(0, toLeft) / 0.4) * 0.16)
}

/** The label in the case. Its words go down along the case. */
function addLabel(paper: PaperBuilder, strip: PaperSize, rect: Rect, seed: number, part: Part) {
  const [half, long] = [strip.height / 2, strip.width / 2]
  const right = WINDOW.width / 2
  // Points only near the edges of the window, where the shade changes.
  const columns = part === 'whole' ? [-half, -right, -right + 0.6, 0, right - 2, right - 0.8, right, half] : [...new Set([-half, ...tornPlaces(CASE.width / 2).filter((x) => Math.abs(x) < half), half])]
  const top = WINDOW.y + WINDOW.height / 2
  const [low, high] = [WINDOW.y - long, WINDOW.y + long]
  const heights = [low, WINDOW.y, top - 3, top - 1.2, top - 0.4, high]
  const start = paper.count
  for (const height of heights) {
    for (const x of columns) {
      const cut = tearAt(seed, x)
      const y = part === 'stub' ? Math.max(height, cut) : part === 'body' ? Math.min(height, cut) : height
      paper.push([x, y, LABEL_Z], [0, 0, 1], 1 - shadeAt(x, y), { rect, u: (high - y) / strip.width, v: (x + half) / strip.height })
    }
  }
  const wide = columns.length
  for (let row = 0; row + 1 < heights.length; row++) for (let column = 0; column + 1 < wide; column++) {
    const a = start + row * wide + column
    paper.quad(a, a + 1, a + wide + 1, a + wide)
  }
}

/** The end of the card with the question that looks out of the open end. */
function addCardEnd(paper: PaperBuilder) {
  const half = CARD.wide / 2
  const start = paper.count
  for (const [y, shade] of [[CASE_END - CARD.out, 0.95], [CASE_END - 0.4, 0.82], [CASE_END + 3, 0.57]] as const) for (const x of [-half, half]) paper.push([x, y, CARD_Z], [0, 0, 1], shade)
  paper.quad(start, start + 1, start + 3, start + 2)
  paper.quad(start + 2, start + 3, start + 5, start + 4)
}

export interface CaseFilling {
  /** The part of the picture with the name, or `null` for a case without its label. */
  label: Rect | null
  hasCard: boolean
  part?: Part
  /** The line of the tear, see `tearAt`. */
  tear?: number
}

/** The case with the things in it. A torn case is two of them: the `stub` on the twine, and the `body` that falls. */
export function buildCase(strip: PaperSize, { card, blank }: CaseColors, seed: number, { label, hasCard, part = 'whole', tear = seed }: CaseFilling): BufferGeometry {
  const paper = new PaperBuilder(seed)
  const tone = TONE + 0.05 * Math.sin(seed * 2.3)
  paper.color = card
  addLayer(paper, { front: -CASE.layer - CASE.gap, tone: tone * 0.9, seed: tear, part, hasWindow: false, isCovered: label !== null })
  addLayer(paper, { front: 0, tone, seed: tear, part, hasWindow: true })
  if (part === 'whole') {
    // The cut edge of the window: its lower side has the light, and its upper side is dark.
    const [wide, window] = [[...windowOf(0.3)].reverse(), [...windowOf(0)].reverse()]
    paper.band(window, wide, [-0.2, 0], (nx, ny) => tone * (0.62 + 0.62 * lit(nx, ny)), 0.8)
    paper.band(window, window, [-CASE.layer, -0.2], (nx, ny) => tone * (0.42 + 0.4 * lit(nx, ny)), SIDE)
    // The dark line is pressed into the card, so its inner edge catches the light.
    const [out, middle, end] = [CASE.line, CASE.line + 0.52, CASE.line + 0.8]
    paper.band(outlineOf(out), outlineOf(middle), [0.03, 0.03], () => tone * 0.3, 0)
    paper.band(outlineOf(middle), outlineOf(end), [0.03, 0.03], (nx, ny) => tone * (0.86 + 0.32 * lit(-nx, -ny)), 0)
  }
  // The rim around the hole.
  if (part !== 'body') paper.band(circle(CASE.hole + 0.7), circle(CASE.hole), [0.02, 0.02], (nx, ny) => tone * (0.62 + 0.3 * lit(-nx, -ny)), 0)
  if (label) addLabel(paper, strip, label, tear, part)
  paper.color = blank
  if (hasCard && part !== 'stub') addCardEnd(paper)
  return paper.build()
}

/** The shadow of a case is soft, so nobody sees its hole or its layers there: one plain face. The lights draw the faces that look away from them. */
export function buildCaseShadow(seed: number, part: Part): BufferGeometry {
  const paper = new PaperBuilder(0)
  paper.face(part === 'whole' ? outlineOf(0) : tornOutlineOf(part, 0, seed, false).outline, [], 0, -1, 1)
  return paper.build()
}

/** The shadow of one leaf of the card. The front leaf turns over, so its face has two sides. @param left the left edge of the leaf */
export function buildLeafShadow(left: number): BufferGeometry {
  const paper = new PaperBuilder(0)
  const [right, half] = [left + CARD.wide, CARD.long / 2]
  const outline = [new Vector2(left, -half), new Vector2(right, -half), new Vector2(right, half), new Vector2(left, half)]
  for (const side of [-1, 1] as const) paper.face(outline, [], 0, side, 1)
  return paper.build()
}

/** The soft shadow close to a paper goes out from its edge by so many millimeters. `inner` is `uv.y` at the edge. */
const CLOSE = { reach: 3.4, inner: 0.05 }
/** The outer edge of the shadow goes around a corner in steps of this angle at most. */
const CORNER_STEP = Math.PI / 10

/**
 * A flat form with a soft edge around an outline that goes against the clock, for `createShadeMaterial`: it has its full shadow where `uv.y` is 0.07, and none
 * where it is 0. The soft edge is equally wide everywhere, also around a corner.
 */
function closeShade(outline: readonly Vector2[]): BufferGeometry {
  const count = outline.length
  const at = (index: number) => outline[(index + count) % count] ?? new Vector2()
  /** The way out from the edge that starts at a point of the outline. */
  const outOf = (index: number) => at(index + 1).clone().sub(at(index)).angle() - Math.PI / 2
  /** The outer points, each with the point of the outline that it belongs to. */
  const outer = outline.flatMap((point, index) => {
    const first = outOf(index - 1)
    const turn = MathUtils.euclideanModulo(outOf(index) - first + Math.PI, 2 * Math.PI) - Math.PI
    const steps = Math.max(1, Math.ceil(Math.abs(turn) / CORNER_STEP))
    return Array.from({ length: steps + 1 }, (_, step) => ({ index, place: new Vector2(CLOSE.reach, 0).rotateAround(new Vector2(), first + (turn * step) / steps).add(point) }))
  })
  const indices = ShapeUtils.triangulateShape([...outline], []).flat()
  outer.forEach(({ index }, here) => {
    const next = (here + 1) % outer.length
    const after = outer[next]?.index ?? index
    indices.push(index, count + here, count + next)
    if (after !== index) indices.push(index, count + next, after)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([...outline, ...outer.map(({ place }) => place)].flatMap(({ x, y }) => [x, y, 0])), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([...outline.flatMap(() => [0.5, CLOSE.inner]), ...outer.flatMap(() => [0.5, 0])]), 2))
  geometry.setIndex(indices)
  return geometry
}

export const buildCaseShade = () => closeShade(outlineOf(0))
/** The shade of the part that falls, around `BODY_MIDDLE`. It ends below the lowest point of the tear. */
export const buildBodyShade = () => {
  const top = TEAR.y - TEAR.slope / 2 - 1.25
  return closeShade([...outlineOf(0).slice(0, 8), new Vector2(CASE.width / 2, top), new Vector2(-CASE.width / 2, top)]).translate(0, -BODY_MIDDLE, 0)
}
/** The shade of the open card. Its right edge is at x = 0. */
export const buildCardShade = () => closeShade([[-2 * CARD.wide, -CARD.long / 2], [0, -CARD.long / 2], [0, CARD.long / 2], [-2 * CARD.wide, CARD.long / 2]].map(([x, y]) => new Vector2(x, y)))

/** The outline of the part that falls, from the hole of the case: [x, y]. */
export const bodyOutline = (seed: number): [number, number][] => tornOutlineOf('body', 0, seed, false).outline.map(({ x, y }) => [x, y])

/** The middle of the part that falls. It turns around this point in the air. */
export const BODY_MIDDLE = (TEAR.y + CASE_END) / 2
