import { BufferAttribute, Group, Mesh, PlaneGeometry, Shape, ShapeGeometry, Vector2, type BufferGeometry, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { within, type Point } from '../papers/cutOut.ts'
import { Spring, type Motor } from '../springs.ts'
import { halfOf, tearLine } from './tearLine.ts'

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

/** A flat piece of card with its middle at the origin. @param outline in parts of the width and the height */
export function cutPaper(outline: readonly Point[], width: number, height: number, tint: number, z = 0): BufferGeometry {
  const geometry = new ShapeGeometry(new Shape(outline.map(({ x, y }) => new Vector2((x - 0.5) * width, (0.5 - y) * height))))
  const { count } = geometry.getAttribute('position')
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(count).fill(tint), 1))
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < count; index++) uv.setXY(index, uv.getX(index) / TILE.width, uv.getY(index) / TILE.height)
  return geometry.translate(0, 0, z)
}

/** A card of two halves. They lie side by side as one sheet until the reader tears it. */
export class TornCard3D {
  readonly parts: Object3D[]
  readonly line
  private readonly halves: Record<'left' | 'right', Group>
  private readonly shade: Mesh
  private readonly fall = new Spring(0, 0.002, FALL)
  private readonly motor: Motor
  private onGone: (() => void) | null = null
  private onHalves: (left: HalfPlace, right: HalfPlace) => void = () => undefined
  private depth = 0

  constructor(materials: Materials, motor: Motor, width: number, height: number, seed: number, layers = ONE_SHEET) {
    this.motor = motor
    this.line = tearLine(seed)
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.5), materials.shade)
    const half = (side: 'left' | 'right') => {
      const pieces = layers.flatMap(({ outline, tint, z }) => {
        const piece = outline ? within(halfOf(this.line, side), outline) : halfOf(this.line, side)
        return piece.length < 3 ? [] : [cutPaper(piece, width, height, tint, z)]
      })
      const geometry = mergeGeometries(pieces)
      for (const piece of pieces) piece.dispose()
      const mesh = new Mesh(geometry, materials.indexCard)
      mesh.castShadow = mesh.receiveShadow = true
      const group = new Group()
      group.add(mesh)
      return group
    }
    this.halves = { left: half('left'), right: half('right') }
    this.parts = [this.shade, this.halves.left, this.halves.right]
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
