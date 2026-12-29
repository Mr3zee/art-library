import { BufferAttribute, BufferGeometry, Group, MathUtils, Mesh, PlaneGeometry, Shape, ShapeGeometry, Vector2, type Material, type Object3D } from 'three'
import { hash } from '../../design/noise.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { Materials } from '../materials/materials.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { PAPER_MM, SheetCrop } from '../objects/paperSheet.ts'
import { within, type Point } from '../papers/cutOut.ts'
import { SOLID } from '../solidMarks.ts'
import type { Motor } from '../springs.ts'
import { halfOf, tearLine } from '../papers/tearLine.ts'
import { BentPaper, finePaper } from '../papers/finePaper.ts'
import { tearAfter, tornPoint, type Piece } from '../papers/tearing.ts'
import { fallOf, partOf, type HalfPlace } from './tornFall.ts'

const TILE = { width: 1300, height: 325 }
/** The torn edge: the light fibers of the paper stand out of it, and the sheet in an envelope tears beside its envelope. */
const FIBERS = [{ wide: 1.1, tint: 1.12, z: -0.06, salt: 7 }, { wide: 2.6, tint: 1.02, z: -0.12, salt: 11 }]

/** One sheet of the thing that tears. The outline is in parts of its width and height, clockwise, and it is convex. */
export interface Layer {
  outline: readonly Point[] | null
  tint: number
  z: number
}

const ONE_SHEET: readonly Layer[] = [{ outline: null, tint: 1, z: 0 }]

/** The cut edge of a card. The upper one catches the light, as on the other papers, see `paperSheet.ts`. A torn edge has none, so nobody sees the line before the card tears. */
const EDGE = { width: 0.32, thickness: PAPER_MM.card }
const CUTS = [
  { isOn: ({ y }: Point) => y < 1e-4, out: [0, 1], tint: 1.06 },
  { isOn: ({ y }: Point) => y > 1 - 1e-4, out: [0, -1], tint: 0.72 },
  { isOn: ({ x }: Point) => x < 1e-4, out: [-1, 0], tint: 0.98 },
  { isOn: ({ x }: Point) => x > 1 - 1e-4, out: [1, 0], tint: 0.8 },
] as const

/** A flat piece of card with its middle at the origin. @param outline in parts of the width and the height */
export function cutPaper(outline: readonly Point[], width: number, height: number, tint: number, z = 0): BufferGeometry {
  const place = ({ x, y }: Point) => new Vector2((x - 0.5) * width, (0.5 - y) * height)
  const tinted = (geometry: BufferGeometry, tints: Float32Array) => {
    geometry.setAttribute('tint', new BufferAttribute(tints, 1))
    const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
    for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / TILE.width, position.getY(index) / TILE.height)
    return geometry
  }
  const face = new ShapeGeometry(new Shape(outline.map(place)))
  tinted(face, new Float32Array(face.getAttribute('position').count).fill(tint))
  const edges = outline.flatMap((from, index) => {
    const to = outline[(index + 1) % outline.length] ?? from
    const cut = CUTS.find(({ isOn }) => isOn(from) && isOn(to))
    if (!cut) return []
    const [a, b] = [place(from), place(to)]
    const [inX, inY] = [-cut.out[0] * EDGE.width, -cut.out[1] * EDGE.width]
    const edge = new BufferGeometry()
    // The fine edge in front, and the side of the card behind it.
    const points = [[a.x + inX, a.y + inY, 0.01], [b.x + inX, b.y + inY, 0.01], [b.x, b.y, -0.02], [a.x, a.y, -0.02], [a.x, a.y, -0.02], [b.x, b.y, -0.02], [b.x, b.y, -EDGE.thickness], [a.x, a.y, -EDGE.thickness]]
    const normals = points.map((_, corner) => (corner < 4 ? [0, 0, 1] : [...cut.out, 0]))
    edge.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3))
    edge.setAttribute('normal', new BufferAttribute(new Float32Array(normals.flat()), 3))
    edge.setAttribute('uv', new BufferAttribute(new Float32Array(16), 2))
    edge.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6])
    return [tinted(edge, new Float32Array([1, 1, cut.tint, cut.tint, ...Array.from({ length: 4 }, () => cut.tint * 0.8)].map((share) => share * tint)))]
  })
  const geometry = joinGeometries([face, ...edges])
  for (const part of [face, ...edges]) part.dispose()
  return geometry.translate(0, 0, z)
}

interface TornOptions {
  layers?: readonly Layer[]
  material?: Material
  /** Another sheet is in it, as in an envelope. */
  hasSheet?: boolean
}

/** The fibers along a torn edge. They go under the other half, so they show only when it is away. */
function fibersOf(line: readonly Point[], side: 'left' | 'right', width: number, height: number, { wide, tint, z, salt }: (typeof FIBERS)[number]): BufferGeometry {
  const sign = side === 'left' ? 1 : -1
  const places = line.flatMap(({ x, y }, index) => {
    const [inner, down] = [(x - 0.5) * width, (0.5 - y) * height]
    return [[inner - sign * 0.3, down], [inner + sign * wide * (0.35 + 0.65 * hash(index, salt, side === 'left' ? 1 : 2)), down]] as const
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(places.flatMap(([x, y]) => [x, y, z])), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(places.flatMap(() => [0, 0, 1])), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(places.flatMap(([x, y]) => [x / TILE.width, y / TILE.height])), 2))
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(places.map((_, index) => tint * (index % 2 === 0 ? 0.9 : 1))), 1))
  geometry.setIndex(line.slice(1).flatMap((_, index) => {
    const at = index * 2
    return side === 'left' ? [at, at + 2, at + 1, at + 1, at + 2, at + 3] : [at, at + 1, at + 2, at + 1, at + 3, at + 2]
  }))
  return geometry
}

/** Two hands rip the paper: the left hand pulls to the reader, and the right hand holds against it. In units and radians. */
const HANDS = { left: { opens: 0.1, bow: 17, pull: 24 }, right: { opens: 0.1, bow: 17, pull: 6 } } as const
/** A paper that bends has no longer edge than this. */
const FINE = 8
/** See `BentPaper.update`. The layers are 0.01 units apart, and a triangle is up to 0.1 units beside the bend. */
const LAYERS_APART = 17

/** A card of two halves. They lie side by side as one sheet until the reader tears it. */
export class TornCard3D {
  readonly parts: Object3D[]
  readonly line
  private readonly height: number
  private readonly crops: SheetCrop[] = []
  private readonly halves: Record<'left' | 'right', Group>
  private readonly shade: Mesh
  /** Nobody sees the line of the tear before the hands take the sheet. */
  private readonly fibers: Mesh[] = []
  private time = 0
  private readonly motor: Motor
  private onGone: (() => void) | null = null
  private onHalves: (left: HalfPlace, right: HalfPlace) => void = () => undefined
  private depth = 0
  private readonly width: number
  /** The pieces are free, and they fall. */
  private isFree = false
  /** The forms of a paper that two hands rip. */
  private bent: { side: 'left' | 'right'; paper: BentPaper }[] = []

  constructor(materials: Materials, motor: Motor, width: number, height: number, seed: number, { layers = ONE_SHEET, material = materials.indexCard, hasSheet = false }: TornOptions = {}) {
    this.motor = motor
    this.height = height
    this.width = width
    this.line = tearLine(seed)
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.5), materials.shade)
    const half = (side: 'left' | 'right') => {
      const pieces = layers.flatMap(({ outline, tint, z }) => {
        const piece = outline ? within(halfOf(this.line, side), outline) : halfOf(this.line, side)
        return piece.length < 3 ? [] : [cutPaper(piece, width, height, tint, z)]
      })
      const geometry = joinGeometries(pieces)
      for (const piece of pieces) piece.dispose()
      this.crops.push(new SheetCrop(geometry))
      const mesh = new Mesh(geometry, material)
      mesh.receiveShadow = true
      mesh.userData[SOLID] = true
      const strips = FIBERS.slice(0, hasSheet ? 2 : 1).map((fibers) => fibersOf(this.line, side, width, height, fibers))
      const torn = new Mesh(joinGeometries(strips), material)
      for (const strip of strips) strip.dispose()
      torn.receiveShadow = true
      torn.visible = false
      this.fibers.push(torn)
      const group = new Group()
      group.add(mesh, torn)
      return group
    }
    this.halves = { left: half('left'), right: half('right') }
    this.parts = [this.shade, this.halves.left, this.halves.right]
  }

  /** A thing on the paper falls with its half. */
  attach(side: 'left' | 'right', thing: Object3D) {
    this.halves[side].add(thing)
  }

  /** The card is in its pocket, and only this upper part of it is out, from 0 to 1. */
  peek(share: number) {
    const low = (0.5 - share) * this.height
    for (const crop of this.crops) crop.show(low, Infinity)
    this.shade.scale.y = share
    this.shade.position.y = (this.height * (1 - share)) / 2
  }

  /** @param depth how far a half sinks until nobody sees it, in units of the card */
  tear(depth: number, onHalves: (left: HalfPlace, right: HalfPlace) => void, onGone: () => void) {
    this.depth = depth
    this.onHalves = onHalves
    this.onGone = onGone
    this.shade.visible = false
    this.time = 0
    for (const each of this.fibers) each.visible = true
    this.motor.start(this.step)
  }

  /** Two hands bend the paper and rip it from its upper edge to the lower one. The parameters are the ones of `tear`. */
  rip(depth: number, onHalves: (left: HalfPlace, right: HalfPlace) => void, onGone: () => void) {
    if (!prefersReducedMotion()) {
      for (const side of ['left', 'right'] as const) for (const child of this.halves[side].children) {
        if (!(child instanceof Mesh)) continue
        const mesh = child as Mesh
        const fine = finePaper(mesh.geometry, FINE)
        mesh.geometry.dispose()
        mesh.geometry = fine
        this.bent.push({ side, paper: new BentPaper(fine) })
      }
    }
    this.tear(depth, onHalves, onGone)
  }

  /** The tear on its way through the paper. */
  private bend() {
    const { width, height, line } = this
    // The pieces are flat again, so they keep their form in the air.
    if (this.isFree) return
    const tear = tearAfter(this.time)
    const lineAt = (along: number) => {
      const place = Math.max(0, Math.min(1, along / height)) * (line.length - 1)
      const [from, to] = [line[Math.floor(place)], line[Math.ceil(place)]]
      return (MathUtils.lerp(from?.x ?? 0.5, to?.x ?? 0.5, place % 1) - 0.5) * width
    }
    this.isFree = tear.held === 0
    for (const { side, paper } of this.bent) {
      const sign = side === 'left' ? -1 : 1
      const piece: Piece = { length: height, wide: width / 2, ...HANDS[side] }
      paper.update((x, y) => {
        const middle = lineAt(height / 2 - y)
        const { away, along, near } = tornPoint(piece, tear, sign * (x - middle), height / 2 - y, x)
        return { x: middle + sign * away, y: height / 2 - along, z: near }
      }, 1 + LAYERS_APART * tear.bend)
    }
  }

  private readonly step = (seconds: number): boolean => {
    this.time = prefersReducedMotion() ? Infinity : this.time + seconds
    const isRipped = this.bent.length > 0
    if (isRipped && this.time !== Infinity) this.bend()
    const place = (side: 'left' | 'right'): HalfPlace & { turn?: number } => (this.time === Infinity ? { x: 0, y: this.depth, angle: 0 } : (isRipped ? partOf : fallOf)(side, this.time, this.height))
    const [left, right] = [place('left'), place('right')]
    for (const [group, { x, y, angle, turn = 0 }, sign] of [[this.halves.left, left, 1], [this.halves.right, right, -1]] as const) {
      group.position.set(x, -y, 0)
      // First around its upright line, and then in the plane of the window.
      group.rotation.set(0, sign * turn, -angle, 'ZYX')
    }
    this.onHalves(left, right)
    if (Math.min(left.y, right.y) < this.depth) return true
    const { onGone } = this
    this.onGone = null
    onGone?.()
    return false
  }

  dispose() {
    this.motor.stop(this.step)
    for (const part of this.parts) part.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
  }
}
