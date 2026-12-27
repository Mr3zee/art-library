import { BufferAttribute, BufferGeometry, Group, Mesh, PlaneGeometry, Shape, ShapeGeometry, Vector2, type Material, type Object3D } from 'three'
import { hash } from '../../design/noise.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { smooth } from '../books/pose.ts'
import type { Materials } from '../materials/materials.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { PAPER_MM, SheetCrop } from '../objects/paperSheet.ts'
import { within, type Point } from '../papers/cutOut.ts'
import { SOLID } from '../solids.ts'
import type { Motor } from '../springs.ts'
import { halfOf, tearLine } from '../papers/tearLine.ts'

const TILE = { width: 1300, height: 325 }
/** The hands tear the sheet from its upper edge to the lower one, in seconds, and hold the halves so far apart. The angle is in radians. */
const RIP = { seconds: 0.3, apart: 3.5, angle: 0.055 }
/** Then the halves fall. Air holds a paper: it reaches this speed after about this time, and it swings. In units and seconds. */
const AIR = { speed: 620, takes: 0.42, angle: 0.2, drift: 22 }
/** Each half swings in its own time, so the two never fall in the same way. */
const SWING = { left: { speed: 4.4, start: 0.2 }, right: { speed: 5.3, start: 0.65 } }
/** The torn edge: the light fibers of the paper stand out of it, and the sheet in an envelope tears beside its envelope. */
const FIBERS = [{ wide: 1.1, tint: 1.12, z: -0.06, salt: 7 }, { wide: 2.6, tint: 1.02, z: -0.12, salt: 11 }]

/**
 * The place of a half after the tear.
 *
 * @param height the height of the thing. The upper ends go apart, and a turn of a half never brings its lower end over the other one.
 */
export function fallOf(side: 'left' | 'right', seconds: number, height: number): HalfPlace {
  const sign = side === 'left' ? -1 : 1
  const ripped = smooth(0, RIP.seconds, seconds)
  const falls = Math.max(0, seconds - RIP.seconds)
  const { speed, start } = SWING[side]
  const swing = smooth(0, 0.5, falls) * AIR.angle * (Math.sin(speed * falls + start) - Math.sin(start) * 0.4)
  const angle = sign * RIP.angle * ripped + swing
  return {
    x: sign * ((height / 2) * Math.abs(Math.sin(angle)) + RIP.apart * ripped + AIR.drift * smooth(0, 0.9, falls)),
    y: AIR.speed * (falls - AIR.takes * (1 - Math.exp(-falls / AIR.takes))),
    angle,
  }
}

/** Where a half is, in units of the card. The angle is clockwise. */
export interface HalfPlace {
  x: number
  y: number
  angle: number
}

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

  constructor(materials: Materials, motor: Motor, width: number, height: number, seed: number, { layers = ONE_SHEET, material = materials.indexCard, hasSheet = false }: TornOptions = {}) {
    this.motor = motor
    this.height = height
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

  private readonly step = (seconds: number): boolean => {
    this.time = prefersReducedMotion() ? Infinity : this.time + seconds
    const place = (side: 'left' | 'right'): HalfPlace => (this.time === Infinity ? { x: 0, y: this.depth, angle: 0 } : fallOf(side, this.time, this.height))
    const [left, right] = [place('left'), place('right')]
    for (const [group, { x, y, angle }] of [[this.halves.left, left], [this.halves.right, right]] as const) {
      group.position.set(x, -y, 0)
      group.rotation.z = -angle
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
