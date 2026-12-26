import { BoxGeometry, CircleGeometry, CylinderGeometry, Matrix4, PlaneGeometry, Shape, type BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { at } from '../objects/parts.ts'
import { extrude } from '../objects/shapes.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { PAD_MM, PAD_PARTS } from './padPlace.ts'
import { RatingWheel } from './RatingWheel.ts'
import type { StampFoot } from './StampTool.ts'
import { STAMP } from './wheelShape.ts'

const OUTWARD = new Matrix4().makeRotationX(Math.PI / 2)
/** Puts a turned piece on the axis of the stamp. */
const on = (z: number) => new Matrix4().makeTranslation(0, 0, z).multiply(OUTWARD)
/** Points of [radius, height] from the brass ring to the round end: a foot, a thin neck for the fingers, and a pear for the palm. */
const HANDLE = [[0, 0], [2.5, 0], [2.75, 0.5], [2.5, 1.1], [1.75, 2], [1.5, 3.6], [1.7, 6], [2.5, 8.8], [3.7, 11.6], [4.4, 14], [4.35, 15.8], [3.5, 17.3], [1.9, 18], [0, 18.2]] as const
const RING = [[0, 0], [3.1, 0], [3.2, 0.3], [2.9, 0.7], [2.6, 0.9], [2.6, 1.9], [0, 1.9]] as const

/** A stamp of an office: the rubber, a mount, and a turned handle. The one for the ratings has a brass frame with its wheel between the mount and the handle. */
export function buildStamp(foot: StampFoot): Record<'wood' | 'rubber' | 'brass', BufferGeometry> {
  const [wood, rubber, brass] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
  let start = 7.6
  if (foot === 'rating') {
    rubber.add(new CylinderGeometry(3.6, 3.7, STAMP.rubber, 48), on(STAMP.rubber / 2))
    const { radius } = STAMP
    const tall = STAMP.mount - STAMP.rubber
    wood.addTurned(turned([[0, 0], [radius - 0.3, 0], [radius, 0.35], [radius, tall - 0.8], [radius - 0.5, tall - 0.1], [0, tall]], 64, 4), on(STAMP.rubber), 7, 0.6)
    RatingWheel.addHolder(brass)
    start = STAMP.frame
  } else {
    rubber.add(new BoxGeometry(31, 1.6, 9.4), on(0.8))
    wood.block({ x: -17, y: -6, z: 1.6, width: 34, height: 12, depth: 6, bevel: 1, grain: 'x', seed: 11, tint: 0.7 })
  }
  brass.add(turned(RING, 64, 4), on(start))
  wood.addTurned(turned(HANDLE, 64, 5), on(start + STAMP.ring - STAMP.frame), 4, 0.82)
  return { wood: wood.build(), rubber: rubber.build(), brass: brass.build() }
}

/** A rectangle with round corners around the origin. */
function roundRect<T extends Shape>(shape: T, width: number, height: number, radius: number): T {
  const [x, y] = [width / 2 - radius, height / 2 - radius]
  shape.absarc(x, y, radius, 0, Math.PI / 2, false)
  shape.absarc(-x, y, radius, Math.PI / 2, Math.PI, false)
  shape.absarc(-x, -y, radius, Math.PI, Math.PI * 1.5, false)
  shape.absarc(x, -y, radius, Math.PI * 1.5, Math.PI * 2, false)
  return shape
}

/** The fibers of the felt are so many times finer than the ones of a paper. */
const FIBERS = 2.5
const WALL = 1.1
const CORNER = 2.5
const FLOOR = 0.7
/** How high the walls of the tin and of its lid are. */
const TALL = { tin: 3.7, lid: 2.3 }

/** An open ink pad: a tin with a soaked felt, and its lid, which lies open on two hinges. */
export function buildPad(): Record<'tin' | 'felt' | 'ink', BufferGeometry> {
  const { tin: place, size: { width, height }, gap } = PAD_PARTS
  const tin = new SolidBuilder()
  const tray = (y: number, tall: number, inside: number) => {
    tin.plate({ x: place.x - width / 2 + 0.2, y: y - height / 2 + 0.2, z: 0, width: width - 0.4, height: height - 0.4, depth: FLOOR, bevel: 0.1, round: CORNER, tint: inside, corners: 8 })
    const wall = roundRect(new Shape(), width - 0.7, height - 0.7, CORNER - 0.35)
    wall.holes.push(roundRect(new Shape(), width - 2 * WALL + 0.7, height - 2 * WALL + 0.7, CORNER - WALL + 0.35))
    // The edge of the sheet metal is rolled, so it is bright.
    tin.add(extrude(wall, tall, 0.35, 3), at(place.x, y, 0), (_x, _y, z) => (z > tall - 0.4 ? 2.2 : 1))
  }
  const lidY = place.y + height + gap
  tray(place.y, TALL.tin, 0.8)
  tray(lidY, TALL.lid, 1.25)
  // A pressed panel makes the thin lid stiff.
  tin.plate({ x: place.x - width / 2 + 3.4, y: lidY - height / 2 + 3.4, z: FLOOR, width: width - 6.8, height: height - 6.8, depth: 0.45, bevel: 0.4, round: 1.6, tint: 1.3, crown: 0.3, corners: 8 })
  for (const side of [-1, 1]) {
    tin.add(new CylinderGeometry(0.75, 0.75, 3.6, 20), at(place.x + side * 6, place.y + height / 2 + gap / 2, 1.5).multiply(new Matrix4().makeRotationZ(Math.PI / 2)), 1.2)
  }
  const [wide, high] = [width - 2 * WALL - 0.3, height - 2 * WALL - 0.3]
  const cushion = new PlaneGeometry(wide, high, 44, 28)
  const points = cushion.getAttribute('position')
  for (let index = 0; index < points.count; index++) {
    const [x, y] = [points.getX(index), points.getY(index)]
    // Full in the middle, and down to the floor of the tin at the edge.
    const toEdge = Math.min(wide / 2 - Math.abs(x), high / 2 - Math.abs(y))
    const full = 1 - (1 - Math.min(1, toEdge / 1.5)) ** 2
    points.setZ(index, 1.6 + (PAD_MM - 1.6) * full + (hash(index, 3, 9) - 0.5) * 0.05)
  }
  cushion.computeVertexNormals()
  const felt = new SolidBuilder()
  felt.add(cushion, at(place.x, place.y, 0), (x, y) => {
    const wet = Math.max(...SPOTS.map((spot) => 1 - Math.hypot((x - spot.x) / spot.radius, (y - spot.y) / (spot.radius * 0.8)) * 0.75))
    return (0.94 + hash(Math.round(x * 9), Math.round(y * 9), 5) * 0.14) * (1 - 0.45 * Math.max(0, Math.min(1, wet * 1.6)))
  })
  const cushionForm = felt.build()
  // The fibers are as long in both directions, and finer than the ones of a paper.
  const uv = cushionForm.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, (uv.getX(index) * FIBERS * GRAIN_TILE.length) / GRAIN_TILE.width, uv.getY(index) * FIBERS)
  const ink = new SolidBuilder()
  for (const [index, { x, y, radius }] of SPOTS.entries()) {
    const drop = new CircleGeometry(1, 44)
    const [point, normal] = [drop.getAttribute('position'), drop.getAttribute('normal')]
    for (let corner = 0; corner < point.count; corner++) {
      const [px, py] = [point.getX(corner), point.getY(corner)]
      const angle = Math.atan2(py, px)
      const reach = radius * 0.6 * (1 + 0.16 * Math.sin(angle * 2 + index * 2) + 0.09 * Math.sin(angle * 5 + index))
      point.setXY(corner, x + px * reach, y + py * reach * 0.8)
      // The ink stands up a little, so its edge catches the lamp.
      normal.setXYZ(corner, px * 0.5, py * 0.5, Math.sqrt(1 - 0.25 * (px * px + py * py)))
    }
    ink.add(drop, at(place.x, place.y, PAD_MM + 0.04))
  }
  return { tin: tin.build(), felt: cushionForm, ink: ink.build() }
}

/** The places where the ink stands on the felt, from the middle of the tin. */
const SPOTS = [{ x: -4.6, y: 0.9, radius: 3.3 }, { x: 2.2, y: -1.6, radius: 4.1 }, { x: 6.6, y: 2.2, radius: 2 }]
