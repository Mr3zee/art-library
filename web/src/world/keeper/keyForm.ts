import { Matrix4, Shape, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { at } from '../objects/parts.ts'
import { extrude } from '../objects/shapes.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { nearTurned } from '../objects/nearTurned.ts'

/**
 * The form of the brass key, in millimeters. The key hangs: its axis is Y, the bow is above, and the tip is below. The
 * origin is the middle of its length. The bit looks to the right.
 */
const BOW = { ring: 4.2, wire: 1.3, away: 5.85, angle: 1.98 }
const LENGTH = 60
export const KEY = {
  length: LENGTH,
  /** The largest distance of the metal from the axis, in the plane of the bow and across it. */
  bowHalf: 10.9,
  thickHalf: 2.75,
  /** The upper ring of the bow hangs on the hook: its middle, and the radius of its hole. */
  ring: { y: LENGTH / 2 - BOW.ring - BOW.wire, hole: BOW.ring - BOW.wire },
  /** The three rings of the bow go around this height. `rings` are their angles, `away` is the way to their middles, and `radius` goes to their outer edge. */
  joint: LENGTH / 2 - BOW.ring - BOW.wire - BOW.away,
  bow: { rings: [0, BOW.angle, -BOW.angle], away: BOW.away, radius: BOW.ring + BOW.wire },
} as const

const TIP = -LENGTH / 2
const JOINT = KEY.joint
/** The bit is between two rings of the shaft. */
const BIT = { bottom: TIP + 4.6, height: 11.6, web: 1.6, land: 2.9 }

/** The shaft from the tip to the bow, as [radius, height]. */
const SHAFT = [
  [0, TIP], [0.6, TIP + 0.1], [1.2, TIP + 0.45], [1.62, TIP + 1.05], [1.65, TIP + 1.6], [1.35, TIP + 2.3], [1.35, TIP + 2.6], [2.35, TIP + 3.1], [2.55, TIP + 3.7], [2.35, TIP + 4.3], [2.05, TIP + 4.6],
  [2.05, TIP + 16.4], [2.35, TIP + 16.7], [2.55, TIP + 17.3], [2.35, TIP + 17.9], [2, TIP + 18.3], [1.95, 0], [2.1, 3.6],
  [2.6, 4.1], [2.7, 4.7], [2.4, 5.3], [1.6, 5.7], [1.6, 6], [2.3, 6.4], [2.7, 7.2], [2.7, 7.9], [2.3, 8.7], [1.6, 9.1], [1.6, 9.4], [2.4, 9.8], [2.65, 10.4], [2.4, 11], [1.8, 11.6], [1.6, 13], [1.85, 16], [2, 18.6], [0, 19.4],
] as const
/** The drop of brass between two rings, as [radius, way from the joint]. */
const DROP = [[0, -1.75], [0.75, -1.5], [1.3, -0.8], [1.5, 0], [1.3, 0.8], [0.75, 1.5], [0, 1.75]] as const
/** The turned grooves. Old polish stays in them, so they are darker. */
const GROOVES = [TIP + 2.45, TIP + 4.8, TIP + 16.2, 5.85, 9.25, 12.2]
/** The ridges between them. Hands wear these bright. */
const RIDGES = [TIP + 3.7, TIP + 17.3, 4.7, 7.55, 10.4]
/** @returns 1 on a line, and 0 far from all of them */
const nearTo = (lines: readonly number[], y: number) => Math.max(...lines.map((line) => Math.exp(-(((y - line) / 0.42) ** 2))))

export function buildKey(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(nearTurned(SHAFT, 1.6), at(0, 0, 0), (_, y) => 1 - 0.62 * nearTo(GROOVES, y) + 0.3 * nearTo(RIDGES, y))
  for (const angle of [0, BOW.angle, -BOW.angle]) {
    const [x, y] = [BOW.away * Math.sin(angle), BOW.away * Math.cos(angle)]
    // The polish also stays where the three rings meet.
    brass.add(new TorusGeometry(BOW.ring, BOW.wire, 12, 48), at(x, JOINT + y, 0), (u, v) => 1 - 0.55 * Math.exp(-((Math.hypot(u + x, v + y) / 2.6) ** 4)))
  }
  // Two rings only touch. The smith closed the place between them with a drop of brass, so no wire goes into the other one.
  for (const [one, two] of [[0, BOW.angle], [0, -BOW.angle], [BOW.angle, Math.PI * 2 - BOW.angle]] as const) {
    const [middle, half] = [(one + two) / 2, (two - one) / 2]
    const away = BOW.away * Math.cos(half)
    brass.add(nearTurned(DROP, 2), at(away * Math.sin(middle), JOINT + away * Math.cos(middle), 0).multiply(new Matrix4().makeRotationZ(-middle)), 0.9)
  }
  brass.add(new SphereGeometry(2.6, 20, 10).scale(1, 1, 0.95), at(0, JOINT, 0))
  brass.add(crowned(extrude(bitOutline(0.5), BIT.web, 0.25, 1), 4.4, 0.07), at(0, BIT.bottom, -BIT.web / 2), 0.72)
  // A milled channel goes along the bit, so the parts beside it are thicker. Their edges are worn bright.
  for (const [part, middle, crown] of [[root(), 2, 0.24], [bitOutline(5.3), 7.3, 0.2]] as const) brass.add(crowned(extrude(part, BIT.land, 0.5, 2), middle, crown), at(0, BIT.bottom, -BIT.land / 2), (_x, _y, z) => (z > BIT.land - 0.01 ? 1.3 : 1.45))
  return brass.build()
}

/**
 * A filed face is never flat: the light turns over it, as over the round shaft. A flat one would have one tone, as cut paper.
 *
 * @param middle the X of the highest line of the face. @param crown how much the light turns for one millimeter
 */
function crowned(geometry: BufferGeometry, middle: number, crown: number): BufferGeometry {
  const [position, normal, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
  const turned = new Vector3()
  for (let index = 0; index < position.count; index++) {
    // The scratches of the brass are as large as on the shaft.
    uv.setXY(index, uv.getX(index) / 8, uv.getY(index) / 8)
    const side = normal.getZ(index)
    if (Math.abs(side) < 0.99) continue
    turned.set((position.getX(index) - middle) * crown, (position.getY(index) - BIT.height / 2) * 0.075, side).normalize()
    normal.setXYZ(index, turned.x, turned.y, turned.z)
  }
  // The triangles share their equal points, so fewer bytes go to the graphics card when the desk comes.
  return mergeVertices(geometry)
}

/** The part of the bit at the shaft. */
function root(): Shape {
  return new Shape().moveTo(0.5, 0.5).lineTo(3.1, 0.5).lineTo(3.1, BIT.height - 0.5).lineTo(0.5, BIT.height - 0.5).closePath()
}

/** The bit from a distance to the axis to its outer edge. The wards of the lock pass through its cuts. The bevel adds to each side. */
function bitOutline(from: number): Shape {
  const { height } = BIT
  const [low, high, out] = [0.5, height - 0.5, 9.1]
  const shape = new Shape().moveTo(from, low)
  const cuts = [
    [6.2, low], [6.2, 2], [7.5, 2], [7.5, low], [out, low],
    [out, 3.1], [7.2, 3.1], [7.2, 4.4], [out, 4.4],
    [out, 7.2], [7.2, 7.2], [7.2, 8.5], [out, 8.5], [out, high], [from, high],
  ] as const
  for (const [x, y] of cuts) shape.lineTo(x, y)
  shape.closePath()
  return shape
}
