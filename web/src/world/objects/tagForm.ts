import { BufferAttribute, BufferGeometry, ShapeUtils, TorusGeometry, Vector2 } from 'three'
import { hash } from '../../design/noise.ts'
import { at } from './parts.ts'
import { PAPER_MM } from './paperSheet.ts'
import { GRAIN_TILE, type SolidBuilder } from './SolidBuilder.ts'

/**
 * A tag of the ring in millimeters: a card with two cut corners and a brass eyelet at its upper end. The middle of the eyelet is the origin. Two slits
 * near its lower edge hold the paper strip with the name of a shelf, as an album holds a photo.
 */
export const TAG = { width: 102, height: 36, cut: 8, eye: 5, hole: 1.5, eyelet: 2.6, thickness: PAPER_MM.card } as const
/** The strip is so far above the lower edge of its tag, and the slits hold it at this part of its corners. */
const STRIP = { above: 1.5, held: 7, air: 0.05 }
/** The card at a slit goes over the strip. */
const SLIT = { over: 1.2, front: STRIP.air + PAPER_MM.slip + 0.12 }
/** The way of the tear, below the upper edge of the tag: from below the eyelet at the left, down through the strip at the right. */
const TEAR = { left: 11, right: 32 }

export type Rect = readonly [number, number, number, number]
export interface TagSize {
  width: number
  height: number
}

/** The lower edge of the strip at its place on the tag. */
export const STRIP_BOTTOM = TAG.eye - TAG.height + STRIP.above
/** The depth of the front of the strip. */
export const STRIP_FRONT = STRIP.air + PAPER_MM.slip
/** The thing at the front of a tag is a slit. */
export const TAG_FRONT = SLIT.front

const STEPS = 34
/** The white fibers at a torn edge reach so far out of the paper, in millimeters. */
const FIBERS = { least: 0.25, more: 0.95, tint: 1.16 }
/** The cut edge is lighter at the top and at the left. */
const EDGE = { light: 1.09, dark: 0.62, back: 0.95 }

/** The height of the torn edge at a place from the left end (0) to the right end (1). All papers of a tag tear along the same line. */
export function tearAt(seed: number, share: number): number {
  const step = share * STEPS
  const slow = (hash(Math.floor(step / 5), seed, 3) - 0.5) * 2.6
  const fast = (hash(Math.round(step), seed, 4) - 0.5) * 1.1
  return TAG.eye - (TEAR.left + (TEAR.right - TEAR.left) * share + 1.2 * Math.sin(share * 5 + seed) + slow + fast)
}

type Part = 'whole' | 'stub' | 'body'

/** The card of a tag is a darker paper than the strip on it. */
const CARD_TONE = 0.72
/** The card with the question is lighter than the tags in front of it, so their edges show on it. */
export const QUESTION_TONE = 0.86

/** The card of a tag with its real hole, and with its sides. The front is at a depth of 0. @param seed another part of the fibers for each tag */
export function buildCard({ width, height }: TagSize, blank: Rect, seed: number, part: 'whole' | 'stub' = 'whole', tone = CARD_TONE): BufferGeometry {
  const [half, top] = [width / 2, TAG.eye]
  const upper = [new Vector2(half, top - TAG.cut), new Vector2(half - TAG.cut, top), new Vector2(TAG.cut - half, top), new Vector2(-half, top - TAG.cut)]
  const lower = part === 'whole' ? [new Vector2(-half, top - height), new Vector2(half, top - height)] : Array.from({ length: STEPS + 1 }, (_, step) => new Vector2((step / STEPS - 0.5) * width, tearAt(seed, step / STEPS)))
  const points = [...lower, ...upper]
  const hole = Array.from({ length: 24 }, (_, step) => new Vector2(Math.cos((-step * Math.PI) / 12) * TAG.hole, Math.sin((-step * Math.PI) / 12) * TAG.hole))
  const triangles = ShapeUtils.triangulateShape(points, [hole])
  const paper = new PaperBuilder(blank, seed)
  paper.tone = tone
  for (const side of [1, -1] as const) {
    const start = paper.count
    for (const { x, y } of [...points, ...hole]) paper.push([x, y, side === 1 ? 0 : -TAG.thickness], [0, 0, side], side === 1 ? 1 : EDGE.back)
    for (const [a = 0, b = 0, c = 0] of triangles) paper.triangle(start + a, start + (side === 1 ? b : c), start + (side === 1 ? c : b))
  }
  points.forEach((from, index) => {
    const to = points[(index + 1) % points.length] ?? from
    if (part === 'stub' && index < STEPS) paper.fibersBelow(from, to, index)
    else paper.side(from, to)
  })
  return paper.build()
}

/** The two flaps of the card between a slit and the corner of the strip. */
export function buildSlits(strip: TagSize, blank: Rect, seed: number): BufferGeometry {
  const paper = new PaperBuilder(blank, seed)
  for (const side of [-1, 1] as const) addSlit(paper, strip, side, seed, 'whole', () => 0)
  return paper.build()
}

function addSlit(paper: PaperBuilder, strip: TagSize, side: -1 | 1, seed: number, part: Part, bend: (y: number) => number) {
  paper.tone = CARD_TONE
  const reach = STRIP.held + SLIT.over
  const [corner, bottom] = [side * (strip.width / 2 + SLIT.over), STRIP_BOTTOM - SLIT.over]
  const columns = 9
  // From the corner to the end of the slit, always from the left to the right.
  const places = Array.from({ length: columns }, (_, index) => corner - side * reach * (index / (columns - 1))).sort((a, b) => a - b)
  addLayer(paper, {
    places, seed, part, bend,
    low: () => bottom,
    high: (x) => bottom + reach - Math.abs(x - corner),
    // The flap rises from the card to the slit.
    front: (x, y) => 0.04 + (SLIT.front - 0.04) * Math.min(1, (Math.abs(x - corner) + (y - bottom)) / reach),
    tint: (x, y) => 1 + 0.07 * Math.min(1, (Math.abs(x - corner) + (y - bottom)) / reach) ** 8,
  })
}

interface Layer {
  places: readonly number[]
  seed: number
  part: Part
  low: (x: number) => number
  high: (x: number) => number
  front: (x: number, y: number) => number
  bend: (y: number) => number
  tint?: (x: number, y: number) => number
  /** The words of a strip. */
  print?: { rect: Rect; left: number; bottom: number; width: number; height: number }
  hasBack?: boolean
}

const ROWS = [0, 0.13, 0.28, 0.43, 0.57, 0.72, 0.87, 1]

/** A paper as a grid from its lower edge to its upper edge, or to the torn line. */
function addLayer(paper: PaperBuilder, { places, seed, part, low, high, front, bend, tint = () => 1, print, hasBack = false }: Layer) {
  const cutAt = (x: number) => tearAt(seed, x / TAG.width + 0.5)
  for (const side of hasBack ? [1, -1] as const : [1] as const) {
    const start = paper.count
    for (const x of places) {
      const cut = cutAt(x)
      const [bottom, top] = [part === 'stub' ? Math.max(low(x), Math.min(high(x), cut)) : low(x), part === 'body' ? Math.min(high(x), Math.max(low(x), cut)) : high(x)]
      const isTorn = part !== 'whole' && cut > low(x) && cut < high(x)
      const long = isTorn ? FIBERS.least + FIBERS.more * hash(Math.round(x), seed, 11) ** 2 : 0
      const rows = ROWS.map((share) => ({ y: bottom + (top - bottom) * share, white: false }))
      // The white fibers are at the torn end. The other parts have them as an empty row, so all grids are the same.
      const torn = part === 'stub' ? bottom : top
      const fibers = [{ y: torn, white: isTorn }, { y: torn + (part === 'stub' ? -long : long), white: isTorn }]
      for (const { y, white } of part === 'stub' ? [...fibers.reverse(), ...rows] : [...rows, ...fibers]) {
        const slope = (bend(y + 0.1) - bend(y - 0.1)) / 0.2
        const depth = front(x, y) + bend(y) - (side === 1 ? 0 : TAG.thickness)
        const ink = side === 1 && !white && print ? { rect: print.rect, u: (x - print.left) / print.width, v: (y - print.bottom) / print.height } : null
        paper.push([x, y, depth], [0, -slope * side, side], (white ? FIBERS.tint / paper.tone : tint(x, y)) * (side === 1 ? 1 : EDGE.back), ink)
      }
    }
    const tall = ROWS.length + 2
    for (let column = 0; column + 1 < places.length; column++) {
      for (let row = 0; row + 1 < tall; row++) {
        const a = start + column * tall + row
        const [b, c, d] = [a + tall, a + tall + 1, a + 1]
        for (const [first, second, third] of [[a, b, c], [a, c, d]] as const) paper.triangle(first, side === 1 ? second : third, side === 1 ? third : second)
      }
    }
  }
}

const across = (width: number) => Array.from({ length: STEPS + 1 }, (_, step) => (step / STEPS - 0.5) * width)

function addStrip(paper: PaperBuilder, { width, height }: TagSize, rect: Rect, seed: number, part: Part, bend: (y: number) => number) {
  paper.tone = 1
  addLayer(paper, {
    places: across(width), seed, part, bend,
    low: () => STRIP_BOTTOM,
    high: () => STRIP_BOTTOM + height,
    front: () => STRIP_FRONT,
    print: { rect, left: -width / 2, bottom: STRIP_BOTTOM, width, height },
  })
}

/** The strip at its place in the slits. */
export function buildStrip(strip: TagSize, rect: Rect, blank: Rect, seed: number): BufferGeometry {
  const paper = new PaperBuilder(blank, seed)
  addStrip(paper, strip, rect, seed, 'whole', () => 0)
  return paper.build()
}

/** The strip in front of its slits before it goes in: so far to the right and to the reader, in millimeters. */
export const LOOSE = { x: 8, z: 7 }
/** The right end comes so far out of the slit while the strip is bent. */
const SHORTER = 8

const ease = (from: number, to: number, value: number) => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/**
 * Where a point of the strip is on its way into the slits: the left end goes in first, the strip bends, and then the right end goes in.
 *
 * @param tucked from 0 for a loose flat strip to 1 for a strip in both slits
 * @param share the place on the strip from its left end (0) to its right end (1)
 */
export function tuckedPoint(tucked: number, share: number, width: number): { x: number; z: number } {
  const shift = LOOSE.x * (1 - ease(0.24, 0.46, tucked))
  const toReader = LOOSE.z * (1 - ease(0, 0.24, tucked))
  const bend = ease(0.14, 0.46, tucked) * (1 - ease(0.7, 1, tucked))
  const short = SHORTER * bend
  // A bow of this height makes a paper shorter by `short` between its ends.
  const bow = Math.sqrt((3 * short * width) / 8)
  const lift = 5 * ease(0.1, 0.4, tucked) * (1 - ease(0.52, 0.7, tucked))
  return { x: -width / 2 + shift + share * (width - short), z: STRIP_FRONT + toReader + lift * share ** 2 + bow * 4 * share * (1 - share) }
}

/** Bends the strip of `buildStrip`. */
export function bendStrip(geometry: BufferGeometry, tucked: number, { width }: TagSize) {
  const [position, normal, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
  const step = 0.01
  for (let index = 0; index < position.count; index++) {
    const share = uv.getX(index)
    const { x, z } = tuckedPoint(tucked, share, width)
    const [before, after] = [tuckedPoint(tucked, share - step, width), tuckedPoint(tucked, share + step, width)]
    const [wide, deep] = [after.x - before.x, after.z - before.z]
    const long = Math.hypot(wide, deep) || 1
    position.setX(index, x)
    position.setZ(index, z)
    normal.setXYZ(index, -deep / long, 0, wide / long)
  }
  position.needsUpdate = normal.needsUpdate = true
}

/** The part of a torn strip that stays in the stub. */
export function buildStripRest(strip: TagSize, rect: Rect, blank: Rect, seed: number): BufferGeometry {
  const paper = new PaperBuilder(blank, seed)
  addStrip(paper, strip, rect, seed, 'stub', () => 0)
  addSlit(paper, strip, 1, seed, 'stub', () => 0)
  return paper.build()
}

/** The middle of the large part of a torn tag, below the eyelet. It turns around this point in the air. */
export const BODY_MIDDLE = TAG.eye - (TEAR.left + TEAR.right) / 4 - TAG.height / 2

/**
 * The large part of a torn tag with its part of the strip. `BODY_MIDDLE` is its origin. It is bent like a paper in the air by 1 mm at its upper and lower
 * ends, so the scale of its mesh along Z is the bend in millimeters.
 */
export function buildTornBody(strip: TagSize, rect: Rect, blank: Rect, seed: number): BufferGeometry {
  const paper = new PaperBuilder(blank, seed)
  const reach = TAG.height / 2 - 4
  const bend = (y: number) => ((y - BODY_MIDDLE) / reach) ** 2
  paper.tone = CARD_TONE
  // The layers are a little apart, so none of them comes through another one on a weak bend.
  addLayer(paper, { places: across(TAG.width), seed, part: 'body', bend, low: () => TAG.eye - TAG.height, high: (x) => TAG.eye - Math.max(0, Math.abs(x) - TAG.width / 2 + TAG.cut), front: () => 0, hasBack: true })
  addStrip(paper, strip, rect, seed, 'body', bend)
  for (const side of [-1, 1] as const) addSlit(paper, strip, side, seed, 'body', bend)
  return paper.build().translate(0, -BODY_MIDDLE, 0)
}

/** The outline of `buildTornBody` with its fibers, from the same origin: [x, y]. */
export function tornOutline(seed: number): [number, number][] {
  const [half, low, long] = [TAG.width / 2, TAG.eye - TAG.height - BODY_MIDDLE, FIBERS.least + FIBERS.more]
  const torn = Array.from({ length: STEPS + 1 }, (_, step): [number, number] => [(step / STEPS - 0.5) * TAG.width, tearAt(seed, step / STEPS) + long - BODY_MIDDLE])
  return [[-half, low], [half, low], ...torn]
}

/** The brass rims at the two sides of the hole. */
export function addEyelet(brass: SolidBuilder, x: number, y: number, z: number) {
  const [middle, wire] = [(TAG.eyelet + TAG.hole) / 2, (TAG.eyelet - TAG.hole) / 2]
  for (const depth of [0, -TAG.thickness]) brass.add(new TorusGeometry(middle, wire, 10, 36).scale(1, 1, 0.5), at(x, y, z + depth))
}

/** Collects the points of a paper with the attributes of a sheet, see `buildSheet`. */
class PaperBuilder {
  private readonly own: number
  private readonly seed: number
  private readonly blank: Rect
  private readonly values: Record<'position' | 'normal' | 'uv' | 'tint' | 'spread' | 'pictureRect', number[]> = { position: [], normal: [], uv: [], tint: [], spread: [], pictureRect: [] }
  private readonly indices: number[] = []
  /** The brightness of the paper of the next points. */
  tone = 1

  /** @param blank a part of the picture without words */
  constructor(blank: Rect, seed: number) {
    this.seed = seed
    this.own = (seed * 0.37) % 1
    this.blank = [blank[0] + blank[2] / 2, blank[1] + blank[3] / 2, 0, 0]
  }

  get count(): number {
    return this.values.tint.length
  }

  push([x, y, z]: readonly [number, number, number], [nx, ny, nz]: readonly [number, number, number], tint: number, ink: { rect: Rect; u: number; v: number } | null = null) {
    const { position, normal, uv, tint: tints, spread, pictureRect } = this.values
    const long = Math.hypot(nx, ny, nz) || 1
    position.push(x, y, z)
    normal.push(nx / long, ny / long, nz / long)
    uv.push(ink?.u ?? 0, ink?.v ?? 0)
    tints.push(tint * this.tone)
    spread.push((x + z) / GRAIN_TILE.length + this.own + 1, (y + z) / GRAIN_TILE.width + this.own + 1)
    pictureRect.push(...(ink?.rect ?? this.blank))
  }

  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c)
  }

  /** The cut side of the card between two points of its outline. */
  side(from: Vector2, to: Vector2) {
    const way = to.clone().sub(from).normalize()
    const [nx, ny] = [way.y, -way.x]
    const light = Math.max(0, Math.min(1, 0.5 + (ny * 0.8 - nx * 0.4) * 0.6))
    const start = this.count
    for (const { x, y } of [from, to]) for (const z of [0, -TAG.thickness]) this.push([x, y, z], [nx, ny, 0], EDGE.dark + (EDGE.light - EDGE.dark) * light)
    this.triangle(start, start + 1, start + 3)
    this.triangle(start, start + 3, start + 2)
  }

  /** The white fibers below the torn edge of the stub. The ends have none, because they can show as a white dot beside the tag in front. */
  fibersBelow(from: Vector2, to: Vector2, step: number) {
    const start = this.count
    for (const [{ x, y }, index] of [[from, step], [to, step + 1]] as const) {
      const long = index === 0 || index === STEPS ? 0 : FIBERS.least + FIBERS.more * hash(index, this.seed, 13) ** 2
      this.push([x, y, 0], [0, 0, 1], FIBERS.tint / this.tone)
      this.push([x, y - long, -TAG.thickness / 2], [0, 0, 1], FIBERS.tint / this.tone)
    }
    this.triangle(start, start + 1, start + 3)
    this.triangle(start, start + 3, start + 2)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 1], ['spread', 2], ['pictureRect', 4]] as const) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(this.values[name]), size))
    }
    geometry.setIndex(this.indices)
    return geometry
  }
}
