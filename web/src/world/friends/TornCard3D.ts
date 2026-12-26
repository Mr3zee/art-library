import { BufferAttribute, BufferGeometry, Group, Mesh, PlaneGeometry, Shape, ShapeGeometry, Vector2, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { PAPER_MM, SheetCrop } from '../objects/paperSheet.ts'
import { within, type Point } from '../papers/cutOut.ts'
import { SOLID } from '../solids.ts'
import { Spring, type Motor } from '../springs.ts'
import { halfOf, tearLine } from '../papers/tearLine.ts'

const TILE = { width: 1300, height: 325 }
/** The hands pull the halves apart for this part of the motion. Then the halves fall below the window. */
const APART = 0.42
const FALL = { duration: (tokens['motion.turn'] / 1000) * 2.2, bounce: 0 }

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
  const geometry = mergeGeometries([face, ...edges])
  for (const part of [face, ...edges]) part.dispose()
  return geometry.translate(0, 0, z)
}

/** A card of two halves. They lie side by side as one sheet until the reader tears it. */
export class TornCard3D {
  readonly parts: Object3D[]
  readonly line
  private readonly height: number
  private readonly crops: SheetCrop[] = []
  private readonly halves: Record<'left' | 'right', Group>
  private readonly shade: Mesh
  private readonly fall = new Spring(0, 0.002, FALL)
  private readonly motor: Motor
  private onGone: (() => void) | null = null
  private onHalves: (left: HalfPlace, right: HalfPlace) => void = () => undefined
  private depth = 0

  constructor(materials: Materials, motor: Motor, width: number, height: number, seed: number, layers = ONE_SHEET) {
    this.motor = motor
    this.height = height
    this.line = tearLine(seed)
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.5), materials.shade)
    const half = (side: 'left' | 'right') => {
      const pieces = layers.flatMap(({ outline, tint, z }) => {
        const piece = outline ? within(halfOf(this.line, side), outline) : halfOf(this.line, side)
        return piece.length < 3 ? [] : [cutPaper(piece, width, height, tint, z)]
      })
      const geometry = mergeGeometries(pieces)
      for (const piece of pieces) piece.dispose()
      this.crops.push(new SheetCrop(geometry))
      const mesh = new Mesh(geometry, materials.indexCard)
      mesh.receiveShadow = true
      mesh.userData[SOLID] = true
      const group = new Group()
      group.add(mesh)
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
    this.fall.aim(1)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.fall.step(seconds)
    const { value } = this.fall
    const apart = Math.min(1, value / APART)
    const sunk = Math.max(0, (value - APART) / (1 - APART))
    const place = (side: 1 | -1): HalfPlace => ({ x: side * (9 * apart + 14 * sunk), y: this.depth * sunk ** 1.6, angle: side * (0.07 * apart + 0.3 * sunk) })
    const [left, right] = [place(-1), place(1)]
    for (const [group, { x, y, angle }] of [[this.halves.left, left], [this.halves.right, right]] as const) {
      group.position.set(x, -y, 0)
      group.rotation.z = -angle
    }
    this.onHalves(left, right)
    if (isMoving) return true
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
